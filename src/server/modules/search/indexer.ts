import { and, eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { db, libraryDb, searchDb, transcriptsDb, voiceprintsDb } from "@/db";
import { searchIndexJobs, searchTombstones } from "@/db/schema/search";
import {
    sourceArtifactSegments,
    transcriptSegments,
} from "@/db/schema/transcripts";
import {
    buildSearchIndexingProgressQuery,
    buildSearchIndexJobBatchId,
} from "./queries";
import {
    buildSourceArtifactSegmentRows,
    buildTranscriptSegmentRows,
    buildTranscriptSegmentRowsFromSourceArtifact,
} from "./segmenter";

type SearchEntityType = "recording" | "transcript" | "speaker" | "tag";
type SearchIndexAction = "upsert" | "delete" | "rebuild";
export type SearchIndexingProgress = {
    active: boolean;
    pendingJobs: number;
    indexingJobs: number;
    completedJobs: number;
    totalJobs: number;
};
const SQLITE_BUSY_RETRIES = 5;
const SQLITE_BUSY_RETRY_DELAY_MS = 50;

function isSqliteBusyError(error: unknown, seen = new Set<unknown>()): boolean {
    if (!error || typeof error !== "object") {
        return false;
    }
    if (seen.has(error)) {
        return false;
    }
    seen.add(error);

    const record = error as Record<string, unknown>;
    const message = typeof record.message === "string" ? record.message : "";

    return (
        record.code === "SQLITE_BUSY" ||
        message.includes("SQLITE_BUSY") ||
        isSqliteBusyError(record.cause, seen)
    );
}

async function waitForRetry(attempt: number) {
    await new Promise((resolve) =>
        setTimeout(resolve, SQLITE_BUSY_RETRY_DELAY_MS * attempt),
    );
}

export async function runWithSqliteBusyRetry<T>(operation: () => Promise<T>) {
    let attempt = 0;

    while (true) {
        try {
            return await operation();
        } catch (error) {
            attempt += 1;
            if (!isSqliteBusyError(error) || attempt > SQLITE_BUSY_RETRIES) {
                throw error;
            }
            await waitForRetry(attempt);
        }
    }
}

/**
 * Retries a search read through brief locks. libsql leaves a statement that
 * failed with SQLITE_BUSY open, and the next read on that connection then keeps
 * its lock, which stops the worker from writing. A busy read therefore always
 * drops its connections.
 */
export async function runSearchReadWithBusyRetry<T>(
    operation: () => Promise<T>,
) {
    return runWithSqliteBusyRetry(async () => {
        try {
            return await operation();
        } catch (error) {
            if (isSqliteBusyError(error)) {
                await searchDb.$client.reconnect();
                await libraryDb.$client.reconnect();
                await transcriptsDb.$client.reconnect();
                await voiceprintsDb.$client.reconnect();
            }
            throw error;
        }
    });
}

export async function enqueueSearchIndexJob(params: {
    userId: string;
    entityType: SearchEntityType;
    entityId: string;
    action?: SearchIndexAction;
    idempotencyKey?: string;
}) {
    await runWithSqliteBusyRetry(async () => {
        const insert = db.insert(searchIndexJobs).values({
            userId: params.userId,
            entityType: params.entityType,
            entityId: params.entityId,
            idempotencyKey: params.idempotencyKey,
            batchId: buildSearchIndexJobBatchId(params.userId, nanoid()),
            action: params.action ?? "upsert",
            status: "pending",
            scheduledAt: new Date(),
            updatedAt: new Date(),
        });

        if (params.idempotencyKey) {
            await insert.onConflictDoNothing({
                target: searchIndexJobs.idempotencyKey,
            });
            return;
        }

        await insert;
    });
}

export async function enqueueSearchDeleteJob(params: {
    userId: string;
    entityType: SearchEntityType;
    entityId: string;
    idempotencyKey?: string;
}) {
    await db
        .insert(searchTombstones)
        .values({
            userId: params.userId,
            entityType: params.entityType,
            entityId: params.entityId,
            deletedAt: new Date(),
        })
        .onConflictDoUpdate({
            target: [
                searchTombstones.userId,
                searchTombstones.entityType,
                searchTombstones.entityId,
            ],
            set: {
                deletedAt: new Date(),
            },
        });

    await enqueueSearchIndexJob({
        ...params,
        action: "delete",
    });
}

export async function getSearchIndexingProgress(params: {
    userId: string;
}): Promise<SearchIndexingProgress> {
    const [row] = (await searchDb.all(
        buildSearchIndexingProgressQuery(params.userId),
    )) as Array<{
        pendingJobs: number;
        indexingJobs: number;
        finishedJobs: number;
    }>;
    const pendingJobs = Number(row?.pendingJobs ?? 0);
    const indexingJobs = Number(row?.indexingJobs ?? 0);
    // Jobs that failed for good are finished too, so progress still reaches
    // the total.
    const completedJobs = Number(row?.finishedJobs ?? 0);
    const activeJobs = pendingJobs + indexingJobs;

    return {
        active: activeJobs > 0,
        pendingJobs,
        indexingJobs,
        completedJobs,
        totalJobs: activeJobs + completedJobs,
    };
}

export async function replaceTranscriptSegmentsForTranscription(params: {
    userId: string;
    recordingId: string;
    transcriptionId: string;
    transcriptOrigin: "local";
    text: string;
    providerPayload?: unknown;
}) {
    const rows = buildTranscriptSegmentRows(params);

    await db
        .delete(transcriptSegments)
        .where(eq(transcriptSegments.transcriptionId, params.transcriptionId));

    if (rows.length > 0) {
        await db.insert(transcriptSegments).values(rows);
    }

    await enqueueSearchIndexJob({
        userId: params.userId,
        entityType: "transcript",
        entityId: params.transcriptionId,
    });
}

export async function replaceSourceArtifactSegmentsForArtifact(params: {
    sourceArtifactId: string;
    recordingId: string;
    userId: string;
    provider: string;
    artifactType: string;
    textContent?: string | null;
    markdownContent?: string | null;
    payload?: Record<string, unknown> | null;
}) {
    const artifactRows = buildSourceArtifactSegmentRows(params);
    const transcriptRows =
        params.artifactType === "official-transcript"
            ? buildTranscriptSegmentRowsFromSourceArtifact(params)
            : [];

    // One transaction, so a process that is killed here cannot leave the
    // recording without its old and its new segments.
    await transcriptsDb.batch([
        db
            .delete(sourceArtifactSegments)
            .where(
                eq(
                    sourceArtifactSegments.sourceArtifactId,
                    params.sourceArtifactId,
                ),
            ),
        db
            .delete(transcriptSegments)
            .where(
                and(
                    eq(
                        transcriptSegments.sourceArtifactId,
                        params.sourceArtifactId,
                    ),
                    eq(transcriptSegments.transcriptOrigin, "source"),
                ),
            ),
        ...(artifactRows.length > 0
            ? [db.insert(sourceArtifactSegments).values(artifactRows)]
            : []),
        ...(transcriptRows.length > 0
            ? [db.insert(transcriptSegments).values(transcriptRows)]
            : []),
    ] as unknown as Parameters<typeof transcriptsDb.batch>[0]);

    await enqueueSearchIndexJob({
        userId: params.userId,
        entityType:
            params.artifactType === "official-transcript"
                ? "transcript"
                : "recording",
        entityId: params.sourceArtifactId,
    });
}
