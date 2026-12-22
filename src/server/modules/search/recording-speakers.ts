import { and, count, eq, inArray, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { recordings } from "@/db/schema/library";
import { transcriptions, transcriptSegments } from "@/db/schema/transcripts";
import { recordingSpeakers, speakerProfiles } from "@/db/schema/voiceprints";
import { mergeSpeakerMaps } from "@/lib/transcription/voice-transcribe-metadata";
import { buildRecordingSpeakerSearchDocument } from "@/server/modules/recordings/search-read-model";
import {
    deleteRecordingSpeakerDocuments,
    upsertSearchDocument,
} from "./index-writer";

type SpeakerMap = Record<string, string> | null;

// Placeholders a provider writes when it does not know who is speaking.
const PLACEHOLDER_SPEAKER =
    /^(?:(?:speaker|spk|说话人|发言人|讲话人)[\s_-]*(?:\d+|[a-z])?|unknown(?: speaker)?|未知说话人|\d+)$/iu;

/** The names the local transcript shows, per recording. */
export async function loadTranscriptSpeakerMaps(
    userId: string,
    recordingIds?: string[],
) {
    const scope = and(
        eq(transcriptions.userId, userId),
        recordingIds
            ? inArray(transcriptions.recordingId, recordingIds)
            : undefined,
    );
    const rows = await db
        .select({
            recordingId: transcriptions.recordingId,
            speakerMap: transcriptions.speakerMap,
        })
        .from(transcriptions)
        .where(scope);
    const maps = new Map<string, SpeakerMap>(
        rows.map((row) => [row.recordingId, row.speakerMap]),
    );

    // Payloads are large: read one at a time, and only those holding a name.
    const named = await db
        .select({ recordingId: transcriptions.recordingId })
        .from(transcriptions)
        .where(
            and(
                scope,
                sql`${transcriptions.speakerMap} IS NULL`,
                or(
                    sql`instr(${transcriptions.providerPayload}, '"matchedName":"') > 0`,
                    sql`instr(${transcriptions.providerPayload}, '"speakerName":"') > 0`,
                ),
            ),
        );
    for (const { recordingId } of named) {
        const [row] = await db
            .select({ providerPayload: transcriptions.providerPayload })
            .from(transcriptions)
            .where(eq(transcriptions.recordingId, recordingId))
            .limit(1);
        maps.set(recordingId, mergeSpeakerMaps(null, row?.providerPayload));
    }

    return maps;
}

/** Labels of the source's own transcript are never renamed locally. */
export function resolveTranscriptSpeakerName(
    segment: { rawSpeakerLabel: string | null; transcriptOrigin: string },
    speakerMap: SpeakerMap | undefined,
) {
    const label = segment.rawSpeakerLabel?.trim();
    if (!label) return null;
    if (segment.transcriptOrigin !== "local") return label;
    return speakerMap?.[label]?.trim() || label;
}

/**
 * Segment counts by speaker name for each recording, leaving out placeholders
 * and speakers linked to a profile, which have a search entry of their own.
 */
export async function loadUnlinkedSpeakerNames(
    userId: string,
    recordingIds?: string[],
) {
    const [segments, speakerMaps, links] = await Promise.all([
        db
            .select({
                recordingId: transcriptSegments.recordingId,
                transcriptOrigin: transcriptSegments.transcriptOrigin,
                rawSpeakerLabel: transcriptSegments.rawSpeakerLabel,
                segments: count(),
            })
            .from(transcriptSegments)
            .where(
                and(
                    eq(transcriptSegments.userId, userId),
                    recordingIds
                        ? inArray(transcriptSegments.recordingId, recordingIds)
                        : undefined,
                ),
            )
            .groupBy(
                transcriptSegments.recordingId,
                transcriptSegments.transcriptOrigin,
                transcriptSegments.rawSpeakerLabel,
            ),
        loadTranscriptSpeakerMaps(userId, recordingIds),
        db
            .select({
                recordingId: recordingSpeakers.recordingId,
                rawLabel: recordingSpeakers.rawLabel,
                displayName: speakerProfiles.displayName,
            })
            .from(recordingSpeakers)
            .innerJoin(
                speakerProfiles,
                eq(speakerProfiles.id, recordingSpeakers.matchedProfileId),
            )
            .where(
                and(
                    eq(recordingSpeakers.userId, userId),
                    recordingIds
                        ? inArray(recordingSpeakers.recordingId, recordingIds)
                        : undefined,
                ),
            ),
    ]);

    const linkedLabels = new Set(
        links.map((link) => JSON.stringify([link.recordingId, link.rawLabel])),
    );
    const linkedNames = new Set(
        links.map((link) =>
            JSON.stringify([link.recordingId, link.displayName.trim()]),
        ),
    );
    const localCounts = new Map<string, Map<string, number>>();
    const sourceCounts = new Map<string, Map<string, number>>();

    for (const row of segments) {
        const local = row.transcriptOrigin === "local";
        const name = resolveTranscriptSpeakerName(
            row,
            speakerMaps.get(row.recordingId),
        );
        if (!name || PLACEHOLDER_SPEAKER.test(name)) continue;
        if (linkedNames.has(JSON.stringify([row.recordingId, name]))) continue;
        if (
            local &&
            linkedLabels.has(
                JSON.stringify([row.recordingId, row.rawSpeakerLabel?.trim()]),
            )
        ) {
            continue;
        }

        const counts = local ? localCounts : sourceCounts;
        const names = counts.get(row.recordingId) ?? new Map<string, number>();
        names.set(name, (names.get(name) ?? 0) + row.segments);
        counts.set(row.recordingId, names);
    }

    // Both transcripts describe the same talk, so their counts never add up.
    for (const [recordingId, names] of localCounts) {
        sourceCounts.set(
            recordingId,
            new Map([...(sourceCounts.get(recordingId) ?? []), ...names]),
        );
    }
    return sourceCounts;
}

/**
 * Rewrites the speaker entries bound to one recording, or to all recordings of
 * the user. They exist for names in a transcript that have no speaker profile.
 */
export async function indexRecordingSpeakers(params: {
    userId: string;
    recordingId?: string;
}) {
    await deleteRecordingSpeakerDocuments(params);
    const [recordingRows, namesByRecordingId] = await Promise.all([
        db
            .select({ id: recordings.id, startTime: recordings.startTime })
            .from(recordings)
            .where(
                and(
                    eq(recordings.userId, params.userId),
                    params.recordingId
                        ? eq(recordings.id, params.recordingId)
                        : undefined,
                ),
            ),
        loadUnlinkedSpeakerNames(
            params.userId,
            params.recordingId ? [params.recordingId] : undefined,
        ),
    ]);

    for (const recording of recordingRows) {
        for (const name of namesByRecordingId.get(recording.id)?.keys() ?? []) {
            await upsertSearchDocument(
                buildRecordingSpeakerSearchDocument({
                    userId: params.userId,
                    recordingId: recording.id,
                    startTime: recording.startTime,
                    name,
                }),
            );
        }
    }
}
