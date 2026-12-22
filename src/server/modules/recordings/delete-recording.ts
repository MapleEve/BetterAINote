import { createHash } from "node:crypto";
import { and, asc, eq, isNull, lte } from "drizzle-orm";
import {
    db,
    withLibraryWriteTransaction,
    withShardWriteTransaction,
} from "@/db";
import {
    TRANSCRIPT_RECORDING_TABLES,
    VOICEPRINT_RECORDING_TABLES,
} from "@/db/deleted-recordings";
import {
    recordingDeletions,
    recordings,
    recordingTagAssignments,
    transcriptionJobFinalizations,
    transcriptionJobs,
} from "@/db/schema/library";
import { createUserStorageProvider } from "@/lib/storage/factory";
import { StoragePathError } from "@/lib/storage/types";
import { purgeRecordingFromSearch } from "@/server/modules/search/index-writer";
import { runWithSqliteBusyRetry } from "@/server/modules/search/indexer";
import { purgeRecordingWordsArtifacts } from "@/server/modules/transcription/word-artifacts";
import { findOwnedRecording } from "./ownership";

export type RecordingDeleteErrorCode =
    | "not-found"
    | "source-owns-original"
    | "storage-path-rejected"
    | "storage-unavailable"
    | "recording-changed"
    | "cleanup-pending";

const DELETE_ERRORS: Record<
    RecordingDeleteErrorCode,
    { status: number; message: string }
> = {
    "not-found": { status: 404, message: "Recording not found" },
    "source-owns-original": {
        status: 409,
        message:
            "Only recordings that no longer exist at their source can be deleted",
    },
    "storage-path-rejected": {
        status: 409,
        message: "The audio file is outside your storage folder",
    },
    "storage-unavailable": {
        status: 503,
        message: "The audio file cannot be deleted right now",
    },
    "recording-changed": {
        status: 409,
        message: "The recording changed. Please try again",
    },
    "cleanup-pending": {
        status: 503,
        message:
            "The recording was removed, but some local files are not cleaned up yet",
    },
};

export class RecordingDeleteError extends Error {
    readonly status: number;

    constructor(readonly code: RecordingDeleteErrorCode) {
        super(DELETE_ERRORS[code].message);
        this.name = "RecordingDeleteError";
        this.status = DELETE_ERRORS[code].status;
    }
}

type RecordingDeletion = typeof recordingDeletions.$inferSelect;

// The request itself cleans up; the worker only takes over if it did not.
const FIRST_WORKER_ATTEMPT_MS = 30 * 1000;
// A sync that read the recording before it was deleted can still drop its
// download on disk afterwards, so the cleanup runs once more later.
const FINAL_SWEEP_DELAY_MS = 60 * 60 * 1000;
const RETRY_BASE_MS = 30 * 1000;
const RETRY_MAX_MS = 60 * 60 * 1000;

/** Some volumes treat keys that differ only in case or accents as one file. */
function canonicalStorageKey(storageKey: string) {
    return storageKey.normalize("NFC").toLowerCase();
}

export function hashStorageKey(storageKey: string) {
    return createHash("sha256")
        .update(canonicalStorageKey(storageKey))
        .digest("hex");
}

/**
 * Whether any of the user's recordings still points at this file. Keys that
 * differ only in case or accents count when the volume resolves them to the
 * same file; on other volumes they are separate files.
 */
export async function isStorageKeyInUse(userId: string, storageKey: string) {
    const rows = await db
        .select({ storagePath: recordings.storagePath })
        .from(recordings)
        .where(eq(recordings.userId, userId));
    const key = canonicalStorageKey(storageKey);
    const storage = await createUserStorageProvider(userId);
    for (const { storagePath } of rows) {
        if (
            storagePath === storageKey ||
            (canonicalStorageKey(storagePath) === key &&
                (await storage.isSameFile(storagePath, storageKey)))
        ) {
            return true;
        }
    }
    return false;
}

function purgeContentShard(
    shard: "transcripts" | "voiceprints",
    tables: readonly string[],
    recordingId: string,
) {
    return withShardWriteTransaction(shard, async (client) => {
        await client.execute({
            sql: "INSERT OR IGNORE INTO deleted_recordings (recording_id) VALUES (?)",
            args: [recordingId],
        });
        for (const table of tables) {
            await client.execute({
                sql: `DELETE FROM ${table} WHERE recording_id = ?`,
                args: [recordingId],
            });
        }
    });
}

async function deleteAudioFile(deletion: RecordingDeletion) {
    if (!deletion.storagePath.trim()) {
        return;
    }
    if (await isStorageKeyInUse(deletion.userId, deletion.storagePath)) {
        return;
    }
    const storage = await createUserStorageProvider(deletion.userId);
    await storage.deleteOwnedFile(deletion.userId, deletion.storagePath);
}

/** Every step is idempotent, so an interrupted cleanup just starts over. */
export const RECORDING_CLEANUP_STEPS: Array<{
    name: string;
    run: (deletion: RecordingDeletion) => Promise<void>;
}> = [
    {
        name: "search",
        run: ({ userId, recordingId }) =>
            purgeRecordingFromSearch(userId, recordingId),
    },
    {
        name: "transcripts",
        run: ({ recordingId }) =>
            purgeContentShard(
                "transcripts",
                TRANSCRIPT_RECORDING_TABLES,
                recordingId,
            ),
    },
    {
        name: "voiceprints",
        run: ({ recordingId }) =>
            purgeContentShard(
                "voiceprints",
                VOICEPRINT_RECORDING_TABLES,
                recordingId,
            ),
    },
    {
        name: "words",
        run: ({ recordingId }) => purgeRecordingWordsArtifacts(recordingId),
    },
    { name: "audio", run: deleteAudioFile },
];

async function runCleanup(deletion: RecordingDeletion) {
    const failedSteps: string[] = [];
    for (const step of RECORDING_CLEANUP_STEPS) {
        try {
            await runWithSqliteBusyRetry(() => step.run(deletion));
        } catch (error) {
            failedSteps.push(step.name);
            // Error messages can contain file paths, which contain titles.
            console.error("[recordings] deletion cleanup step failed", {
                recordingId: deletion.recordingId,
                step: step.name,
                error:
                    (error as NodeJS.ErrnoException | null)?.code ??
                    (error instanceof Error ? error.name : "unknown"),
            });
        }
    }

    const now = new Date();
    const row = eq(recordingDeletions.recordingId, deletion.recordingId);
    if (failedSteps.length > 0) {
        const attempts = deletion.attempts + 1;
        await runWithSqliteBusyRetry(async () => {
            await db
                .update(recordingDeletions)
                .set({
                    attempts,
                    lastError: failedSteps.join(","),
                    nextAttemptAt: new Date(
                        now.getTime() +
                            Math.min(
                                RETRY_BASE_MS * 2 ** Math.min(attempts - 1, 10),
                                RETRY_MAX_MS,
                            ),
                    ),
                })
                // A parallel run may have finished the cleanup meanwhile.
                .where(
                    deletion.completedAt
                        ? row
                        : and(row, isNull(recordingDeletions.completedAt)),
                );
        });
        return false;
    }

    await runWithSqliteBusyRetry(async () => {
        if (deletion.completedAt) {
            await db
                .update(recordingDeletions)
                .set({ storagePath: "", lastError: null, nextAttemptAt: null })
                .where(row);
            return;
        }
        await db
            .update(recordingDeletions)
            .set({
                completedAt: now,
                lastError: null,
                nextAttemptAt: new Date(now.getTime() + FINAL_SWEEP_DELAY_MS),
            })
            .where(and(row, isNull(recordingDeletions.completedAt)));
    });
    return true;
}

async function findDeletion(userId: string, recordingId: string) {
    const [deletion] = await db
        .select()
        .from(recordingDeletions)
        .where(
            and(
                eq(recordingDeletions.recordingId, recordingId),
                eq(recordingDeletions.userId, userId),
            ),
        )
        .limit(1);
    return deletion ?? null;
}

function assertLocalCopyDeletable(recording: {
    sourceProvider: string;
    upstreamDeleted: boolean;
}) {
    if (recording.sourceProvider && !recording.upstreamDeleted) {
        throw new RecordingDeleteError("source-owns-original");
    }
}

async function assertAudioDeletable(userId: string, storagePath: string) {
    if (!storagePath.trim()) {
        return;
    }
    try {
        const storage = await createUserStorageProvider(userId);
        await storage.assertOwnedFileDeletable(userId, storagePath);
    } catch (error) {
        throw new RecordingDeleteError(
            error instanceof StoragePathError
                ? "storage-path-rejected"
                : "storage-unavailable",
        );
    }
}

/**
 * Removes the recording from the library and records the remaining cleanup in
 * one transaction. From here on the recording is gone for every reader, and a
 * worker still transcribing it has lost its job.
 */
async function commitDeletion(
    userId: string,
    recordingId: string,
    checkedStoragePath: string,
) {
    await withLibraryWriteTransaction(async (transaction) => {
        const [recording] = await transaction
            .select({
                sourceProvider: recordings.sourceProvider,
                upstreamDeleted: recordings.upstreamDeleted,
                storagePath: recordings.storagePath,
            })
            .from(recordings)
            .where(
                and(
                    eq(recordings.id, recordingId),
                    eq(recordings.userId, userId),
                ),
            )
            .limit(1);
        if (!recording) {
            // A parallel request committed first; its cleanup is shared.
            return;
        }
        assertLocalCopyDeletable(recording);
        if (recording.storagePath !== checkedStoragePath) {
            throw new RecordingDeleteError("recording-changed");
        }

        const now = new Date();
        await transaction.insert(recordingDeletions).values({
            recordingId,
            userId,
            storagePath: recording.storagePath,
            storageKeyHash: recording.storagePath.trim()
                ? hashStorageKey(recording.storagePath)
                : null,
            createdAt: now,
            nextAttemptAt: new Date(now.getTime() + FIRST_WORKER_ATTEMPT_MS),
        });
        const jobs = await transaction
            .delete(transcriptionJobs)
            .where(eq(transcriptionJobs.recordingId, recordingId))
            .returning({ id: transcriptionJobs.id });
        for (const job of jobs) {
            await transaction
                .delete(transcriptionJobFinalizations)
                .where(eq(transcriptionJobFinalizations.jobId, job.id));
        }
        await transaction
            .delete(recordingTagAssignments)
            .where(eq(recordingTagAssignments.recordingId, recordingId));
        await transaction
            .delete(recordings)
            .where(eq(recordings.id, recordingId));
    });
}

/**
 * Deletes the local copy of a recording. It never contacts the source.
 *
 * Failures before the library commit leave the recording untouched. After it,
 * an unfinished cleanup is reported as `cleanup-pending`; repeating the
 * request or the background worker picks it up again.
 */
export async function deleteRecordingForUser(
    userId: string,
    recordingId: string,
) {
    const recording = await findOwnedRecording(userId, recordingId, {
        sourceProvider: recordings.sourceProvider,
        upstreamDeleted: recordings.upstreamDeleted,
        storagePath: recordings.storagePath,
    });

    if (recording) {
        assertLocalCopyDeletable(recording);
        await assertAudioDeletable(userId, recording.storagePath);
        await runWithSqliteBusyRetry(() =>
            commitDeletion(userId, recordingId, recording.storagePath),
        );
    }

    let removed = Boolean(recording);
    try {
        const deletion = await runWithSqliteBusyRetry(() =>
            findDeletion(userId, recordingId),
        );
        if (!deletion) {
            throw new RecordingDeleteError("not-found");
        }
        removed = true;
        if (!deletion.completedAt && !(await runCleanup(deletion))) {
            throw new RecordingDeleteError("cleanup-pending");
        }
        return { success: true };
    } catch (error) {
        // The recording is already gone, so any trouble from here on is an
        // unfinished cleanup and not a failed deletion.
        if (removed && !(error instanceof RecordingDeleteError)) {
            console.error("[recordings] deletion cleanup interrupted", {
                recordingId,
                error: error instanceof Error ? error.name : "unknown",
            });
            throw new RecordingDeleteError("cleanup-pending");
        }
        throw error;
    }
}

/** Finishes deletions that were interrupted or failed part-way. */
export async function processDueRecordingDeletions(limit = 20) {
    const due = await db
        .select()
        .from(recordingDeletions)
        .where(lte(recordingDeletions.nextAttemptAt, new Date()))
        .orderBy(asc(recordingDeletions.nextAttemptAt))
        .limit(limit);

    let finished = 0;
    for (const deletion of due) {
        if (await runCleanup(deletion)) {
            finished += 1;
        }
    }
    return { processed: due.length, finished };
}
