import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { db } from "@/db";
import {
    recordings,
    recordingTagAssignments,
    recordingTags,
} from "@/db/schema/library";
import { searchDocuments } from "@/db/schema/search";
import { transcriptSegments } from "@/db/schema/transcripts";
import { recordingSpeakers } from "@/db/schema/voiceprints";
import {
    isRecordingTagColor,
    isRecordingTagIcon,
    type RecordingTagColor,
    type RecordingTagIcon,
} from "@/lib/recording-tags";
import {
    loadTranscriptSpeakerMaps,
    loadUnlinkedSpeakerNames,
    resolveTranscriptSpeakerName,
} from "./recording-speakers";
import type { SearchResult } from "./search-repository";

/** Current facts shown on a result row; the index holds only searched text. */
export type SearchResultDetails = {
    /** The recording a result belongs to. */
    recording?: { title: string; durationMs: number; startTime: string };
    /** Recordings that carry the tag or in which the speaker appears. */
    recordingCount?: number;
    /** Different sources among those recordings. */
    sourceCount?: number;
    /** Transcript segments spoken by the speaker. */
    segmentCount?: number;
    tagColor?: RecordingTagColor;
    tagIcon?: RecordingTagIcon;
};

function entityIds(
    results: SearchResult[],
    entityType: SearchResult["entityType"],
) {
    return results
        .filter((result) => result.entityType === entityType)
        .map((result) => result.entityId);
}

async function loadRecordings(userId: string, ids: string[]) {
    if (ids.length === 0) return new Map<string, never>();
    const rows = await db
        .select({
            id: recordings.id,
            title: recordings.filename,
            durationMs: recordings.duration,
            startTime: recordings.startTime,
        })
        .from(recordings)
        .where(and(eq(recordings.userId, userId), inArray(recordings.id, ids)));
    return new Map(
        rows.map(({ id, startTime, ...row }) => [
            id,
            { ...row, startTime: startTime.toISOString() },
        ]),
    );
}

async function loadTagDetails(userId: string, tagIds: string[]) {
    if (tagIds.length === 0) return new Map<string, never>();
    const [tags, uses] = await Promise.all([
        db
            .select({
                id: recordingTags.id,
                color: recordingTags.color,
                icon: recordingTags.icon,
            })
            .from(recordingTags)
            .where(
                and(
                    eq(recordingTags.userId, userId),
                    inArray(recordingTags.id, tagIds),
                ),
            ),
        db
            .select({
                tagId: recordingTagAssignments.tagId,
                source: recordings.sourceProvider,
            })
            .from(recordingTagAssignments)
            .innerJoin(
                recordings,
                eq(recordings.id, recordingTagAssignments.recordingId),
            )
            .where(
                and(
                    eq(recordingTagAssignments.userId, userId),
                    inArray(recordingTagAssignments.tagId, tagIds),
                ),
            ),
    ]);

    return new Map(
        tags.map(({ id, color, icon }) => {
            const sources = uses
                .filter((use) => use.tagId === id)
                .map((use) => use.source);
            return [
                id,
                {
                    recordingCount: sources.length,
                    sourceCount: new Set(sources).size,
                    // Same fallbacks as the recording list.
                    tagColor: isRecordingTagColor(color) ? color : "purple",
                    tagIcon: isRecordingTagIcon(icon) ? icon : "tag",
                } satisfies SearchResultDetails,
            ];
        }),
    );
}

async function loadProfileDetails(userId: string, profileIds: string[]) {
    if (profileIds.length === 0) return new Map<string, never>();
    const appearances = await db
        .select({
            profileId: recordingSpeakers.matchedProfileId,
            recordingId: recordingSpeakers.recordingId,
            segments: recordingSpeakers.segmentCount,
        })
        .from(recordingSpeakers)
        .where(
            and(
                eq(recordingSpeakers.userId, userId),
                inArray(recordingSpeakers.matchedProfileId, profileIds),
            ),
        );
    // A recording being deleted can still have speaker rows.
    const existing = await loadRecordings(userId, [
        ...new Set(appearances.map((row) => row.recordingId)),
    ]);

    return new Map(
        profileIds.map((profileId) => {
            const rows = appearances.filter(
                (row) =>
                    row.profileId === profileId &&
                    existing.has(row.recordingId),
            );
            return [
                profileId,
                {
                    recordingCount: new Set(rows.map((row) => row.recordingId))
                        .size,
                    segmentCount: rows.reduce(
                        (total, row) => total + row.segments,
                        0,
                    ),
                } satisfies SearchResultDetails,
            ];
        }),
    );
}

async function loadTranscriptSpeakers(userId: string, results: SearchResult[]) {
    const segmentIds = entityIds(results, "transcript");
    if (segmentIds.length === 0) return new Map<string, string | null>();
    const segments = await db
        .select({
            id: transcriptSegments.id,
            recordingId: transcriptSegments.recordingId,
            transcriptOrigin: transcriptSegments.transcriptOrigin,
            rawSpeakerLabel: transcriptSegments.rawSpeakerLabel,
        })
        .from(transcriptSegments)
        .where(
            and(
                eq(transcriptSegments.userId, userId),
                inArray(transcriptSegments.id, segmentIds),
            ),
        );
    const speakerMaps = await loadTranscriptSpeakerMaps(userId, [
        ...new Set(segments.map((segment) => segment.recordingId)),
    ]);
    return new Map(
        segments.map((segment) => [
            segment.id,
            resolveTranscriptSpeakerName(
                segment,
                speakerMaps.get(segment.recordingId),
            ),
        ]),
    );
}

/** Where each name without a profile is heard, by name. */
async function loadBoundSpeakerDetails(userId: string, names: string[]) {
    const detailsByName = new Map<
        string,
        { recordingCount: number; segmentCount: number }
    >();
    if (names.length === 0) return detailsByName;

    const documents = await db
        .select({ recordingId: searchDocuments.recordingId })
        .from(searchDocuments)
        .where(
            and(
                eq(searchDocuments.userId, userId),
                eq(searchDocuments.entityType, "speaker"),
                isNotNull(searchDocuments.recordingId),
                inArray(searchDocuments.title, names),
            ),
        );
    const recordingIds = [
        ...new Set(documents.flatMap((document) => document.recordingId ?? [])),
    ];
    const [existing, namesByRecordingId] = await Promise.all([
        loadRecordings(userId, recordingIds),
        loadUnlinkedSpeakerNames(userId, recordingIds),
    ]);

    for (const recordingId of existing.keys()) {
        const segmentsByName = namesByRecordingId.get(recordingId);
        for (const name of names) {
            const segments = segmentsByName?.get(name);
            if (segments === undefined) continue;
            const details = detailsByName.get(name) ?? {
                recordingCount: 0,
                segmentCount: 0,
            };
            details.recordingCount += 1;
            details.segmentCount += segments;
            detailsByName.set(name, details);
        }
    }
    return detailsByName;
}

export async function withResultDetails(
    userId: string,
    results: SearchResult[],
): Promise<Array<SearchResult & SearchResultDetails>> {
    const boundNames = results.flatMap((result) =>
        result.entityType === "speaker" && result.recordingId && result.title
            ? [result.title]
            : [],
    );
    const [recordingById, tagById, profileById, speakers, boundByName] =
        await Promise.all([
            loadRecordings(userId, [
                ...new Set(
                    results.flatMap((result) => result.recordingId ?? []),
                ),
            ]),
            loadTagDetails(userId, entityIds(results, "tag")),
            loadProfileDetails(
                userId,
                entityIds(
                    results.filter((result) => !result.recordingId),
                    "speaker",
                ),
            ),
            loadTranscriptSpeakers(userId, results),
            loadBoundSpeakerDetails(userId, boundNames),
        ]);

    return results.map((result) => {
        const recording = result.recordingId
            ? recordingById.get(result.recordingId)
            : undefined;
        if (result.entityType === "tag") {
            return { ...result, ...tagById.get(result.entityId) };
        }
        if (result.entityType === "transcript") {
            return {
                ...result,
                recording,
                speaker: speakers.get(result.entityId) ?? null,
            };
        }
        if (result.entityType === "speaker") {
            // The indexed text also holds search terms; the title is the name.
            const speaker = { ...result, speaker: result.title };
            if (!result.recordingId) {
                return { ...speaker, ...profileById.get(result.entityId) };
            }
            const bound = boundByName.get(result.title ?? "");
            const recordingCount = bound?.recordingCount ?? 0;
            // Heard in several recordings, the name narrows the list instead
            // of opening one of them.
            return recordingCount > 1
                ? {
                      ...speaker,
                      recordingId: null,
                      recordingCount,
                      segmentCount: bound?.segmentCount,
                  }
                : {
                      ...speaker,
                      recording,
                      segmentCount: bound?.segmentCount,
                  };
        }
        return { ...result, recording };
    });
}
