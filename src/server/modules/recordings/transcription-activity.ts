import { and, asc, desc, eq, gte, inArray, or } from "drizzle-orm";
import { db } from "@/db";
import { recordings, transcriptionJobs } from "@/db/schema/library";
import { canRecordingUsePrivateTranscribe } from "@/lib/data-sources/catalog";
import type {
    PublicTranscriptionJob,
    TranscriptionActivityEntry,
} from "@/lib/transcription/job-state";
import { serializeTranscriptionJob } from "@/server/modules/transcription/jobs";

/**
 * The transcription runs of all of a user's recordings that can be worth a
 * notice: running ones, failed ones, and those completed since `completedSince`.
 * Recordings the list hides (trashed at their source) are left out, as they
 * cannot be opened. No row limit: a cut would silently drop notices.
 */
export async function listTranscriptionActivityForUser(
    userId: string,
    { completedSince }: { completedSince?: Date | null } = {},
): Promise<TranscriptionActivityEntry[]> {
    const rows = await db
        .select({
            job: transcriptionJobs,
            title: recordings.filename,
            storagePath: recordings.storagePath,
            sourceProvider: recordings.sourceProvider,
        })
        .from(transcriptionJobs)
        .innerJoin(
            recordings,
            and(
                eq(recordings.id, transcriptionJobs.recordingId),
                eq(recordings.userId, transcriptionJobs.userId),
            ),
        )
        .where(
            and(
                eq(transcriptionJobs.userId, userId),
                eq(recordings.upstreamTrashed, false),
                or(
                    inArray(transcriptionJobs.status, [
                        "pending",
                        "submitted",
                        "processing",
                        "failed",
                    ]),
                    completedSince
                        ? and(
                              eq(transcriptionJobs.status, "succeeded"),
                              gte(
                                  transcriptionJobs.completedAt,
                                  completedSince,
                              ),
                          )
                        : undefined,
                ),
            ),
        )
        .orderBy(
            desc(transcriptionJobs.requestedAt),
            asc(transcriptionJobs.recordingId),
        );

    return rows.map(({ job, sourceProvider, storagePath, title }) => ({
        recordingId: job.recordingId,
        title,
        // The same test a transcription request has to pass.
        canRetranscribe: canRecordingUsePrivateTranscribe({
            sourceProvider,
            hasAudio: Boolean(storagePath?.trim()),
        }),
        job: serializeTranscriptionJob(job) as PublicTranscriptionJob,
    }));
}
