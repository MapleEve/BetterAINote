import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { db, libraryDb } from "@/db";
import { recordings } from "@/db/schema/library";
import {
    sourceArtifactSegments,
    sourceArtifacts,
    transcriptions,
    transcriptSegments,
} from "@/db/schema/transcripts";
import {
    enqueueSearchIndexJob,
    runWithSqliteBusyRetry,
} from "@/server/modules/search/indexer";
import {
    buildSourceArtifactSegmentRows,
    buildTranscriptSegmentRowsFromSourceArtifact,
} from "@/server/modules/search/segmenter";
import { buildQueueTranscriptionQuery } from "@/server/modules/transcription/jobs";

// One recording is stored across several databases, so its import can stop
// half-way when the app quits. `recordings.source_import_state` tells the next
// sync what is left:
//
//   null            imported before this was tracked, never checked
//   audio:<id>      the stored audio file was being replaced
//   pending:<id>    the row is there, its source data may not be
//   partial:<id>    everything the source returned was stored, but one of its
//                   requests failed, so there may be more
//   complete        everything was stored
//
// The id belongs to one attempt. Only that attempt may move the state on, so a
// parallel sync cannot declare another one's unfinished writes complete.

export const IMPORT_COMPLETE = "complete";

type SourceArtifactRow = typeof sourceArtifacts.$inferInsert;
type StoredSourceArtifact = typeof sourceArtifacts.$inferSelect;

type UnfinishedImport = "audio" | "pending" | "partial";

export const newImportState = (step: UnfinishedImport) => `${step}:${nanoid()}`;

export const isImportState = (
    state: string | null | undefined,
    step: UnfinishedImport,
) => Boolean(state?.startsWith(`${step}:`));

function isInState(recordingId: string, state: string | null) {
    return and(
        eq(recordings.id, recordingId),
        state === null
            ? isNull(recordings.sourceImportState)
            : eq(recordings.sourceImportState, state),
    );
}

/** Marks a file that is about to be overwritten: it may end up truncated. */
export async function markAudioReplacement(recordingId: string) {
    await runWithSqliteBusyRetry(async () => {
        await db
            .update(recordings)
            .set({ sourceImportState: newImportState("audio") })
            .where(eq(recordings.id, recordingId));
    });
}

/** Leaves the mark of a sync that is replacing the audio file in place. */
export function keepAudioReplacement(state: string | null) {
    return sql<string | null>`CASE
        WHEN ${recordings.sourceImportState} LIKE 'audio:%'
        THEN ${recordings.sourceImportState}
        ELSE ${state}
    END`;
}

/** Ends this attempt. Without a full answer the next sync asks again. */
export async function finishImport(
    recordingId: string,
    state: string,
    options: { incomplete: boolean },
) {
    await runWithSqliteBusyRetry(async () => {
        await db
            .update(recordings)
            .set({
                sourceImportState: options.incomplete
                    ? newImportState("partial")
                    : IMPORT_COMPLETE,
            })
            .where(isInState(recordingId, state));
    });
}

/**
 * Writes the recording row and its transcription job in one transaction. The
 * job is only added if the row exists and has none yet.
 */
export async function writeRecordingWithJob<T extends { id: string }>(
    write: PromiseLike<T[]>,
    job: { userId: string; recordingId: string } | null,
) {
    type BatchQuery = Parameters<typeof libraryDb.batch>[0][number];
    const queries = [
        write,
        ...(job
            ? [buildQueueTranscriptionQuery(job.userId, job.recordingId)]
            : []),
    ] as unknown as [BatchQuery, ...BatchQuery[]];
    const [rows, queued] = (await runWithSqliteBusyRetry(() =>
        libraryDb.batch(queries),
    )) as unknown as [T[], unknown[] | undefined];

    return { row: rows[0], queued: (queued?.length ?? 0) > 0 };
}

/**
 * Takes over an unfinished import. Returns null when the recording is gone or
 * another process moved it on in the meantime.
 */
export async function claimImport(
    recordingId: string,
    state: string | null,
    job: { userId: string; recordingId: string } | null,
) {
    const pending = newImportState("pending");
    const { row, queued } = await writeRecordingWithJob(
        db
            .update(recordings)
            .set({ sourceImportState: pending })
            .where(isInState(recordingId, state))
            .returning({ id: recordings.id }),
        job,
    );
    return row ? { state: pending, queued } : null;
}

function isSameArtifact(stored: StoredSourceArtifact, row: SourceArtifactRow) {
    return (
        (stored.textContent ?? null) === (row.textContent ?? null) &&
        (stored.markdownContent ?? null) === (row.markdownContent ?? null) &&
        JSON.stringify(stored.payload ?? null) ===
            JSON.stringify(row.payload ?? null)
    );
}

function readStoredArtifacts(recordingId: string, provider: string) {
    return db
        .select()
        .from(sourceArtifacts)
        .where(
            and(
                eq(sourceArtifacts.recordingId, recordingId),
                eq(sourceArtifacts.provider, provider),
            ),
        );
}

/** Compares the segments of a stored transcript with the ones it should have. */
async function checkSegments(artifact: StoredSourceArtifact) {
    const source = { ...artifact, sourceArtifactId: artifact.id };
    const [segments, transcript] = await Promise.all([
        db
            .select({ hash: sourceArtifactSegments.contentHash })
            .from(sourceArtifactSegments)
            .where(eq(sourceArtifactSegments.sourceArtifactId, artifact.id))
            .orderBy(asc(sourceArtifactSegments.localId)),
        db
            .select({ hash: transcriptSegments.contentHash })
            .from(transcriptSegments)
            .where(
                and(
                    eq(transcriptSegments.sourceArtifactId, artifact.id),
                    eq(transcriptSegments.transcriptOrigin, "source"),
                ),
            )
            .orderBy(asc(transcriptSegments.localId)),
    ]);
    const pairs = [
        [segments, buildSourceArtifactSegmentRows(source)],
        [transcript, buildTranscriptSegmentRowsFromSourceArtifact(source)],
    ] as const;

    return {
        missing: pairs.some(
            ([stored, expected]) => expected.length > 0 && stored.length === 0,
        ),
        outdated: pairs.some(
            ([stored, expected]) =>
                stored.length !== expected.length ||
                expected.some(
                    (row, index) => row.contentHash !== stored[index].hash,
                ),
        ),
    };
}

/**
 * Picks what an unfinished import still has to store.
 *
 * After a known interruption (`pending`) everything is written again, because
 * a transcript can be up to date while its search entry is not. Otherwise only
 * differences count. An incomplete answer never replaces stored details, which
 * it may contain with gaps.
 */
export async function findUnstoredArtifacts(params: {
    recordingId: string;
    provider: string;
    state: string | null;
    rows: SourceArtifactRow[];
    incomplete: boolean;
}) {
    const stored = await readStoredArtifacts(
        params.recordingId,
        params.provider,
    );
    const storedByType = new Map(
        stored.map((artifact) => [artifact.artifactType, artifact]),
    );
    const transcript = storedByType.get("official-transcript");
    const segments = transcript ? await checkSegments(transcript) : null;
    const rewriteAll =
        isImportState(params.state, "pending") ||
        (isImportState(params.state, "partial") && !params.incomplete);

    const rows = params.rows.filter((row) => {
        const artifact = storedByType.get(row.artifactType);
        if (!artifact) return true;
        if (params.incomplete && row.artifactType === "official-detail") {
            return false;
        }
        return rewriteAll || !isSameArtifact(artifact, row);
    });
    const rewritesTranscript = rows.some(
        (row) => row.artifactType === "official-transcript",
    );

    return {
        rows,
        /** Details often contain links that differ in every answer. */
        hasNews: rows.some(
            (row) =>
                row.artifactType !== "official-detail" ||
                !storedByType.has(row.artifactType),
        ),
        /** A stored transcript whose segments and index entry are redone. */
        transcript:
            transcript &&
            !rewritesTranscript &&
            (rewriteAll || segments?.outdated)
                ? transcript
                : null,
        hasTranscript: Boolean(transcript),
        /** Only an interruption leaves a transcript without its segments. */
        provesInterruption: segments?.missing === true,
    };
}

/**
 * The index entries of recordings from before import tracking may be outdated
 * without a trace, so they are all written again, once per user.
 */
export async function queueIndexCheck(userId: string) {
    await enqueueSearchIndexJob({
        userId,
        entityType: "recording",
        entityId: userId,
        action: "rebuild",
        idempotencyKey: `import-check:${userId}`,
    });
}

export async function hasLocalTranscription(recordingId: string) {
    const [transcription] = await db
        .select({ id: transcriptions.id })
        .from(transcriptions)
        .where(eq(transcriptions.recordingId, recordingId))
        .limit(1);
    return Boolean(transcription);
}
