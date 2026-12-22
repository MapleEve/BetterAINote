import {
    and,
    eq,
    inArray,
    isNull,
    lt,
    ne,
    notInArray,
    or,
    sql,
} from "drizzle-orm";
import { nanoid } from "nanoid";
import { db } from "@/db";
import { isDeletedRecordingWriteError } from "@/db/deleted-recordings";
import {
    sourceConnections,
    syncWorkerState,
    userSettings,
} from "@/db/schema/core";
import { recordingDeletions, recordings } from "@/db/schema/library";
import { sourceArtifacts } from "@/db/schema/transcripts";
import {
    canRecordingUsePrivateTranscribe,
    createSourceProviderClient,
    getEnabledSourceConnectionsForUser,
    isSourceProvider,
    type ResolvedSourceConnection,
    type SourceArtifacts,
    type SourceRecordingData,
    sourceConnectionSupportsWorkerSync,
} from "@/lib/data-sources";
import { sourceProviderSupportsCapability } from "@/lib/data-sources/catalog";
import { summarizeSourceError } from "@/lib/data-sources/error-log";
import {
    isSourcePermissionDenied,
    isSourceSignInRejected,
} from "@/lib/data-sources/providers/upstream-error";
import { PUBLIC_DATA_SOURCE_IMPORT_ERROR } from "@/lib/data-sources/public-errors";
import {
    buildSourceAudioArchivePlan,
    downloadSourceAudioBuffer,
} from "@/lib/data-sources/utils";
import { DEFAULT_TRANSCRIPTION_SETTINGS } from "@/lib/settings/defaults";
import { createUserStorageProvider } from "@/lib/storage/factory";
import {
    resolveUniqueRecordingArchiveKey,
    uploadArchivedRecordingAudio,
} from "@/lib/storage/recording-archive";
import { DATA_SOURCE_SYNC_PUBLIC_REASON } from "@/server/modules/data-sources/data-source-sync-public-errors";
import {
    hashStorageKey,
    isStorageKeyInUse,
} from "@/server/modules/recordings/delete-recording";
import { replaceSourceArtifactSegmentsForArtifact } from "@/server/modules/search/indexer";
import {
    claimImport,
    findUnstoredArtifacts,
    finishImport,
    hasLocalTranscription,
    IMPORT_COMPLETE,
    isImportState,
    keepAudioReplacement,
    markAudioReplacement,
    newImportState,
    queueIndexCheck,
    writeRecordingWithJob,
} from "./import-state";
import { isPersistedSyncWorkerRunning } from "./worker-state";

const SYNC_CONFIG = {
    BATCH_CONCURRENCY: 5,
} as const;

export interface SyncResult {
    newRecordings: number;
    updatedRecordings: number;
    removedRecordings: number;
    errors: string[];
    pendingTranscriptionIds: string[];
}

export function hasSyncResultProgress(result: SyncResult) {
    return (
        result.newRecordings > 0 ||
        result.updatedRecordings > 0 ||
        result.removedRecordings > 0 ||
        result.pendingTranscriptionIds.length > 0
    );
}

interface SyncContext {
    userId: string;
    autoTranscribe: boolean;
    /** Null while the user never changed any setting. */
    settingsUpdatedAt: Date | null;
}

export interface SyncSchedule {
    userId: string;
    lastSync: Date | null;
    syncInterval: number;
    autoSyncEnabled: boolean;
    manualTriggerRequestedAt: Date | null;
    isRunning: boolean;
}

export interface SyncUsersResult {
    checkedUsers: number;
    syncedUsers: number;
    skippedUsers: number;
    errors: string[];
    results: Array<{
        userId: string;
        result: SyncResult;
    }>;
}

async function isAudioStorageKeyTaken(
    storageKey: string,
    provider: string,
    sourceRecordingId: string,
) {
    const [existing] = await db
        .select({ id: recordings.id })
        .from(recordings)
        .where(
            and(
                eq(recordings.storagePath, storageKey),
                or(
                    ne(recordings.sourceProvider, provider),
                    ne(recordings.sourceRecordingId, sourceRecordingId),
                ),
            ),
        )
        .limit(1);
    if (existing) {
        return true;
    }

    // Never reuse the path of a deleted recording: its cleanup may still run
    // and would remove the new file.
    const [deleted] = await db
        .select({ recordingId: recordingDeletions.recordingId })
        .from(recordingDeletions)
        .where(
            eq(recordingDeletions.storageKeyHash, hashStorageKey(storageKey)),
        )
        .limit(1);
    return Boolean(deleted);
}

/** Drops audio downloaded for a recording that was deleted meanwhile. */
async function discardUnusedAudio(
    storage: Awaited<ReturnType<typeof createUserStorageProvider>>,
    userId: string,
    storageKey: string,
) {
    if (!(await isStorageKeyInUse(userId, storageKey))) {
        await storage.deleteOwnedFile(userId, storageKey);
    }
}

function buildArtifactRows(
    recordingId: string,
    userId: string,
    provider: string,
    artifacts: SourceArtifacts | null | undefined,
) {
    if (!artifacts) {
        return [];
    }

    const rows: Array<typeof sourceArtifacts.$inferInsert> = [];

    if (
        artifacts.transcriptText?.trim() ||
        (artifacts.transcriptSegments?.length ?? 0) > 0
    ) {
        rows.push({
            recordingId,
            userId,
            provider,
            artifactType: "official-transcript",
            textContent: artifacts.transcriptText ?? null,
            payload: artifacts.transcriptSegments
                ? { segments: artifacts.transcriptSegments }
                : null,
            updatedAt: new Date(),
        });
    }

    if (artifacts.summaryMarkdown?.trim()) {
        rows.push({
            recordingId,
            userId,
            provider,
            artifactType: "official-summary",
            markdownContent: artifacts.summaryMarkdown,
            updatedAt: new Date(),
        });
    }

    if (artifacts.detailPayload) {
        rows.push({
            recordingId,
            userId,
            provider,
            artifactType: "official-detail",
            payload: artifacts.detailPayload,
            updatedAt: new Date(),
        });
    }

    return rows;
}

function hasUsableSourceArtifacts(
    artifacts: SourceArtifacts | null | undefined,
) {
    return Boolean(
        artifacts?.transcriptText?.trim() ||
            (artifacts?.transcriptSegments?.length ?? 0) > 0 ||
            artifacts?.summaryMarkdown?.trim() ||
            artifacts?.detailPayload,
    );
}

async function writeTranscriptSegments(
    artifact: typeof sourceArtifacts.$inferSelect,
) {
    await replaceSourceArtifactSegmentsForArtifact({
        sourceArtifactId: artifact.id,
        recordingId: artifact.recordingId,
        userId: artifact.userId,
        provider: artifact.provider,
        artifactType: artifact.artifactType,
        textContent: artifact.textContent,
        markdownContent: artifact.markdownContent,
        payload: artifact.payload,
    });
}

async function writeSourceArtifacts(
    rows: Array<typeof sourceArtifacts.$inferInsert>,
) {
    for (const row of rows) {
        await db
            .insert(sourceArtifacts)
            .values(row)
            .onConflictDoUpdate({
                target: [
                    sourceArtifacts.recordingId,
                    sourceArtifacts.provider,
                    sourceArtifacts.artifactType,
                ],
                set: {
                    title: row.title ?? null,
                    textContent: row.textContent ?? null,
                    markdownContent: row.markdownContent ?? null,
                    payload: row.payload ?? null,
                    updatedAt: new Date(),
                },
            });

        if (row.artifactType !== "official-transcript") {
            continue;
        }

        const [artifact] = await db
            .select()
            .from(sourceArtifacts)
            .where(
                and(
                    eq(sourceArtifacts.recordingId, row.recordingId),
                    eq(sourceArtifacts.provider, row.provider),
                    eq(sourceArtifacts.artifactType, "official-transcript"),
                ),
            )
            .limit(1);

        if (artifact) {
            await writeTranscriptSegments(artifact);
        }
    }
}

async function resolveDownloadedAudio(
    sourceRecording: SourceRecordingData,
    context: SyncContext,
    existingRecording: typeof recordings.$inferSelect | null,
    storage: Awaited<ReturnType<typeof createUserStorageProvider>>,
) {
    if (!sourceRecording.audioDownload?.url) {
        return {
            storagePath: existingRecording?.storagePath ?? "",
            downloadedAt: existingRecording?.downloadedAt ?? null,
            filesize:
                sourceRecording.filesize ?? existingRecording?.filesize ?? 0,
            isNew: false,
        };
    }

    const archivePlan = buildSourceAudioArchivePlan(sourceRecording);
    if (!archivePlan) {
        return {
            storagePath: existingRecording?.storagePath ?? "",
            downloadedAt: existingRecording?.downloadedAt ?? null,
            filesize:
                sourceRecording.filesize ?? existingRecording?.filesize ?? 0,
            isNew: false,
        };
    }

    const storageKey = await resolveUniqueRecordingArchiveKey({
        userId: context.userId,
        provider: sourceRecording.sourceProvider,
        archiveBaseName: archivePlan.archiveBaseName,
        fileExtension: archivePlan.fileExtension,
        sourceRecordingId: sourceRecording.sourceRecordingId,
        isStorageKeyTaken: (candidateKey) =>
            isAudioStorageKeyTaken(
                candidateKey,
                sourceRecording.sourceProvider,
                sourceRecording.sourceRecordingId,
            ),
    });

    let audioBuffer: Buffer;
    try {
        audioBuffer = await downloadSourceAudioBuffer(
            sourceRecording.sourceProvider,
            archivePlan,
        );
    } catch (error) {
        if (!hasUsableSourceArtifacts(sourceRecording.artifacts)) {
            throw error;
        }

        console.warn(
            "Source audio unavailable; importing source artifacts only",
            {
                provider: sourceRecording.sourceProvider,
                error: summarizeSourceError(error),
            },
        );
        return {
            storagePath: existingRecording?.storagePath ?? "",
            downloadedAt: existingRecording?.downloadedAt ?? null,
            filesize:
                sourceRecording.filesize ?? existingRecording?.filesize ?? 0,
            isNew: false,
        };
    }

    if (existingRecording?.storagePath === storageKey) {
        await markAudioReplacement(existingRecording.id);
    }
    await uploadArchivedRecordingAudio({
        storage,
        storageKey,
        audioBuffer,
        contentType: archivePlan.contentType,
        archiveLabel: `source audio for "${sourceRecording.filename}"`,
    });

    return {
        storagePath: storageKey,
        downloadedAt: new Date(),
        filesize: sourceRecording.filesize ?? audioBuffer.length,
        isNew: true,
    };
}

function getComparableDateTime(value: Date | string | number | null) {
    if (value instanceof Date) {
        return value.getTime();
    }

    if (value === null) {
        return Number.NaN;
    }

    return new Date(value).getTime();
}

function sourceRecordingTimingMatchesExisting(
    existingRecording: typeof recordings.$inferSelect,
    sourceRecording: SourceRecordingData,
) {
    return (
        existingRecording.duration === sourceRecording.durationMs &&
        getComparableDateTime(existingRecording.startTime) ===
            sourceRecording.startTime.getTime() &&
        getComparableDateTime(existingRecording.endTime) ===
            sourceRecording.endTime.getTime()
    );
}

function sourceRecordingNeedsAudioBackfill(
    existingRecording: typeof recordings.$inferSelect,
    sourceRecording: SourceRecordingData,
) {
    return (
        existingRecording.storagePath.trim().length === 0 &&
        Boolean(sourceRecording.audioDownload?.url)
    );
}

interface ProcessedRecording {
    status: "new" | "updated" | "skipped" | "error";
    recordingId?: string;
    error?: string;
    shouldQueueTranscription?: boolean;
}

/**
 * Stores what an interrupted import left out. The recording itself did not
 * change, so its row and its audio stay as they are.
 *
 * Recordings from before imports were tracked get the same check once. They may
 * also have lost their transcription job, but so does it look when automatic
 * transcription was off at the time. They are only queued with proof, because
 * a transcription can cost money and sends the audio to a provider.
 */
async function resumeImport(
    recording: typeof recordings.$inferSelect,
    sourceRecording: SourceRecordingData,
    context: SyncContext,
): Promise<ProcessedRecording> {
    const { sourceProvider, artifacts } = sourceRecording;
    const state = recording.sourceImportState ?? null;
    const rows = buildArtifactRows(
        recording.id,
        context.userId,
        sourceProvider,
        artifacts,
    );
    const incomplete = artifacts?.incomplete === true;
    const unstored = await findUnstoredArtifacts({
        recordingId: recording.id,
        provider: sourceProvider,
        state,
        rows,
        incomplete,
    });
    const hasUnstored =
        unstored.rows.length > 0 || unstored.transcript !== null;
    if (isImportState(state, "partial") && incomplete && !hasUnstored) {
        return { status: "skipped" };
    }

    const autoTranscribeWasOn =
        !context.settingsUpdatedAt ||
        context.settingsUpdatedAt <= recording.createdAt;
    const lostTranscription =
        state === null &&
        context.autoTranscribe &&
        (unstored.provesInterruption || autoTranscribeWasOn) &&
        canRecordingUsePrivateTranscribe({
            sourceProvider,
            hasAudio: recording.storagePath.trim().length > 0,
        }) &&
        !(await hasLocalTranscription(recording.id));

    if (state === null && unstored.hasTranscript) {
        await queueIndexCheck(context.userId);
    }
    const claim = await claimImport(
        recording.id,
        state,
        lostTranscription
            ? { userId: context.userId, recordingId: recording.id }
            : null,
    );
    if (!claim) return { status: "skipped" };

    await writeSourceArtifacts(unstored.rows);
    if (unstored.transcript) {
        await writeTranscriptSegments(unstored.transcript);
    }
    await finishImport(recording.id, claim.state, { incomplete });

    return {
        status:
            unstored.hasNews || unstored.transcript || claim.queued
                ? "updated"
                : "skipped",
        recordingId: recording.id,
        shouldQueueTranscription: claim.queued,
    };
}

/**
 * For a recording whose damaged audio still cannot be downloaded. It stays
 * marked, so only changes are written, or every sync would redo the index.
 */
async function storeChangedArtifacts(
    recording: typeof recordings.$inferSelect,
    { artifacts, sourceProvider }: SourceRecordingData,
    context: SyncContext,
): Promise<ProcessedRecording> {
    const unstored = await findUnstoredArtifacts({
        recordingId: recording.id,
        provider: sourceProvider,
        state: null,
        rows: buildArtifactRows(
            recording.id,
            context.userId,
            sourceProvider,
            artifacts,
        ),
        incomplete: artifacts?.incomplete === true,
    });
    await writeSourceArtifacts(unstored.rows);
    if (unstored.transcript) {
        await writeTranscriptSegments(unstored.transcript);
    }
    return { status: unstored.hasNews ? "updated" : "skipped" };
}

async function processSourceRecording(
    sourceRecording: SourceRecordingData,
    context: SyncContext,
    storage: Awaited<ReturnType<typeof createUserStorageProvider>>,
    options?: { force?: boolean },
): Promise<ProcessedRecording> {
    try {
        const [existingRecording] = await db
            .select()
            .from(recordings)
            .where(
                and(
                    eq(recordings.userId, context.userId),
                    eq(
                        recordings.sourceProvider,
                        sourceRecording.sourceProvider,
                    ),
                    eq(
                        recordings.sourceRecordingId,
                        sourceRecording.sourceRecordingId,
                    ),
                ),
            )
            .limit(1);

        const previousState = existingRecording?.sourceImportState ?? null;
        const isUnchanged =
            !options?.force &&
            existingRecording !== undefined &&
            Boolean(sourceRecording.version) &&
            existingRecording.sourceVersion === sourceRecording.version &&
            sourceRecordingTimingMatchesExisting(
                existingRecording,
                sourceRecording,
            ) &&
            !sourceRecordingNeedsAudioBackfill(
                existingRecording,
                sourceRecording,
            ) &&
            !sourceRecording.upstreamDeleted;
        if (isUnchanged && previousState === IMPORT_COMPLETE) {
            return { status: "skipped" };
        }
        if (isUnchanged && !isImportState(previousState, "audio")) {
            return await resumeImport(
                existingRecording,
                sourceRecording,
                context,
            );
        }

        const downloaded = await resolveDownloadedAudio(
            sourceRecording,
            context,
            existingRecording ?? null,
            storage,
        );
        const hasAudio = downloaded.storagePath.trim().length > 0;
        const now = new Date();
        // Only a new download repairs a file that was cut off.
        const isAudioBroken =
            isImportState(previousState, "audio") && !downloaded.isNew;
        if (isUnchanged && isAudioBroken) {
            return await storeChangedArtifacts(
                existingRecording,
                sourceRecording,
                context,
            );
        }
        // A manual re-pull does not count as the check that recordings from
        // before import tracking still need.
        const isUncheckedRepull = Boolean(
            options?.force && existingRecording && previousState === null,
        );
        const importState = isUncheckedRepull
            ? null
            : newImportState("pending");

        const recordValues = {
            userId: context.userId,
            sourceProvider: sourceRecording.sourceProvider,
            sourceRecordingId: sourceRecording.sourceRecordingId,
            sourceVersion: sourceRecording.version ?? null,
            sourceMetadata: sourceRecording.metadata ?? null,
            providerDeviceId: sourceRecording.providerDeviceId ?? "",
            filename: sourceRecording.filename,
            duration: sourceRecording.durationMs,
            startTime: sourceRecording.startTime,
            endTime: sourceRecording.endTime,
            filesize: downloaded.filesize ?? 0,
            fileMd5: sourceRecording.md5 ?? "",
            storageType: "local",
            storagePath: downloaded.storagePath,
            downloadedAt: downloaded.downloadedAt,
            upstreamTrashed: sourceRecording.upstreamTrashed ?? false,
            upstreamDeleted: sourceRecording.upstreamDeleted ?? false,
            sourceImportState: importState,
            updatedAt: now,
        } satisfies Partial<typeof recordings.$inferInsert>;

        const shouldQueueTranscription =
            context.autoTranscribe &&
            !isAudioBroken &&
            canRecordingUsePrivateTranscribe({
                sourceProvider: sourceRecording.sourceProvider,
                hasAudio,
            });
        const jobFor = (id: string) =>
            shouldQueueTranscription
                ? { userId: context.userId, recordingId: id }
                : null;
        let recordingId: string;
        let status: "new" | "updated";

        if (existingRecording) {
            const { row: updated } = await writeRecordingWithJob(
                db
                    .update(recordings)
                    .set({
                        ...recordValues,
                        // Another sync may be replacing the file right now.
                        ...(downloaded.isNew
                            ? {}
                            : {
                                  sourceImportState:
                                      keepAudioReplacement(importState),
                              }),
                    })
                    .where(eq(recordings.id, existingRecording.id))
                    .returning({ id: recordings.id }),
                jobFor(existingRecording.id),
            );
            if (!updated) {
                // Deleted locally while this sync was running.
                if (hasAudio) {
                    await discardUnusedAudio(
                        storage,
                        context.userId,
                        downloaded.storagePath,
                    );
                }
                return { status: "skipped" };
            }
            recordingId = existingRecording.id;
            status = "updated";
        } else {
            const id = nanoid();
            const { row: inserted } = await writeRecordingWithJob(
                db
                    .insert(recordings)
                    .values({
                        ...recordValues,
                        id,
                        createdAt: now,
                    })
                    .returning({ id: recordings.id }),
                jobFor(id),
            );
            recordingId = inserted.id;
            status = "new";
        }

        const artifactRows = buildArtifactRows(
            recordingId,
            context.userId,
            sourceRecording.sourceProvider,
            sourceRecording.artifacts,
        );
        await writeSourceArtifacts(artifactRows);

        if (importState) {
            // A normal import takes the answer as it is. One that makes up for
            // an earlier one has to get everything.
            const hasGaps =
                existingRecording !== undefined &&
                previousState !== IMPORT_COMPLETE &&
                sourceRecording.artifacts?.incomplete === true;
            await finishImport(recordingId, importState, {
                incomplete: hasGaps,
            });
        }

        return { status, recordingId, shouldQueueTranscription };
    } catch (error) {
        if (isDeletedRecordingWriteError(error)) {
            return { status: "skipped" };
        }
        console.error("Failed to sync source recording:", {
            provider: sourceRecording.sourceProvider,
            error: summarizeSourceError(error),
        });
        return {
            status: "error",
            error: PUBLIC_DATA_SOURCE_IMPORT_ERROR,
        };
    }
}

async function processSourceBatch(
    recordingsBatch: SourceRecordingData[],
    context: SyncContext,
    storage: Awaited<ReturnType<typeof createUserStorageProvider>>,
) {
    const results = await Promise.allSettled(
        recordingsBatch.map((recording) =>
            processSourceRecording(recording, context, storage),
        ),
    );

    let newCount = 0;
    let updatedCount = 0;
    const errors: string[] = [];
    const pendingTranscriptionIds: string[] = [];

    for (const result of results) {
        if (result.status === "rejected") {
            console.error(
                "Source sync batch item failed:",
                summarizeSourceError(result.reason),
            );
            errors.push(PUBLIC_DATA_SOURCE_IMPORT_ERROR);
            continue;
        }

        if (result.value.status === "new") {
            newCount += 1;
        } else if (result.value.status === "updated") {
            updatedCount += 1;
        } else if (result.value.status === "error" && result.value.error) {
            errors.push(result.value.error);
        }

        if (result.value.recordingId && result.value.shouldQueueTranscription) {
            pendingTranscriptionIds.push(result.value.recordingId);
        }
    }

    return {
        newCount,
        updatedCount,
        errors,
        pendingTranscriptionIds,
    };
}

async function cleanupUpstreamDeletedRecordings(
    userId: string,
    provider: ResolvedSourceConnection["provider"],
    seenIds: Set<string>,
) {
    if (seenIds.size === 0) {
        return 0;
    }

    const seenArray = Array.from(seenIds);
    const now = new Date();
    const flagged = await db
        .update(recordings)
        .set({
            upstreamDeleted: true,
            updatedAt: now,
        })
        .where(
            and(
                eq(recordings.userId, userId),
                eq(recordings.sourceProvider, provider),
                eq(recordings.upstreamTrashed, false),
                eq(recordings.upstreamDeleted, false),
                notInArray(recordings.sourceRecordingId, seenArray),
            ),
        )
        .returning({ id: recordings.id });

    await db
        .update(recordings)
        .set({
            upstreamDeleted: false,
            updatedAt: now,
        })
        .where(
            and(
                eq(recordings.userId, userId),
                eq(recordings.sourceProvider, provider),
                eq(recordings.upstreamDeleted, true),
                inArray(recordings.sourceRecordingId, seenArray),
            ),
        );

    return flagged.length;
}

/**
 * Records a finished read. Like a failed one, it only applies to the connection
 * the sync started from: a new account must not inherit this read.
 */
async function updateConnectionLastSync(
    userId: string,
    provider: ResolvedSourceConnection["provider"],
    startedAt: Date,
) {
    const syncedAt = new Date();
    await db
        .update(sourceConnections)
        .set({
            lastSync: syncedAt,
            syncStatus: "idle",
            lastSyncError: null,
            lastSyncFinishedAt: syncedAt,
            // A completed read proves the sign-in works again.
            config: sql`json_remove(${sourceConnections.config}, '$.connectionStatus')`,
            updatedAt: syncedAt,
        })
        .where(
            and(
                eq(sourceConnections.userId, userId),
                eq(sourceConnections.provider, provider),
                eq(sourceConnections.updatedAt, startedAt),
            ),
        );
    await stopShowingAsSyncing(userId, provider, startedAt);
}

async function markConnectionSyncStarted(
    userId: string,
    provider: ResolvedSourceConnection["provider"],
    startedAt: Date,
) {
    await db
        .update(sourceConnections)
        .set({
            syncStatus: "syncing",
            lastSyncStartedAt: startedAt,
            lastSyncError: null,
            updatedAt: startedAt,
        })
        .where(
            and(
                eq(sourceConnections.userId, userId),
                eq(sourceConnections.provider, provider),
                eq(sourceConnections.enabled, true),
            ),
        );
}

/**
 * Records a failed read. Both writes only apply to the connection this sync
 * started from: a source that was disconnected or saved again in the meantime
 * keeps its new state and merely stops showing as syncing.
 */
async function markConnectionSyncError(
    userId: string,
    provider: ResolvedSourceConnection["provider"],
    startedAt: Date,
    error: unknown,
) {
    const finishedAt = new Date();
    const isConnection = and(
        eq(sourceConnections.userId, userId),
        eq(sourceConnections.provider, provider),
    );

    await db
        .update(sourceConnections)
        .set({
            syncStatus: "error",
            lastSyncFinishedAt: finishedAt,
            lastSyncError: isSourcePermissionDenied(error)
                ? DATA_SOURCE_SYNC_PUBLIC_REASON.PERMISSION_DENIED
                : PUBLIC_DATA_SOURCE_IMPORT_ERROR,
            updatedAt: finishedAt,
            ...(isSourceSignInRejected(error)
                ? {
                      config: sql`json_set(coalesce(${sourceConnections.config}, '{}'), '$.connectionStatus', 'expired')`,
                  }
                : {}),
        })
        .where(and(isConnection, eq(sourceConnections.updatedAt, startedAt)));
    await stopShowingAsSyncing(userId, provider, startedAt);
}

/**
 * Clears this run's syncing mark; a mark set by a newer run is left alone.
 * Failing here must not fail a finished sync: the worker clears leftovers.
 */
async function stopShowingAsSyncing(
    userId: string,
    provider: ResolvedSourceConnection["provider"],
    startedAt: Date,
) {
    try {
        await db
            .update(sourceConnections)
            .set({ syncStatus: "idle" })
            .where(
                and(
                    eq(sourceConnections.userId, userId),
                    eq(sourceConnections.provider, provider),
                    eq(sourceConnections.syncStatus, "syncing"),
                    eq(sourceConnections.lastSyncStartedAt, startedAt),
                ),
            );
    } catch (error) {
        console.error("Failed to clear a source syncing mark:", {
            provider,
            error: summarizeSourceError(error),
        });
    }
}

/**
 * Clears syncing marks whose process is gone, for example after the app quit
 * mid-sync. Users with a live sync are skipped, and so is any sync that started
 * after `before`, when the list of live syncs was read.
 */
export async function clearInterruptedSyncs(
    runningUserIds: string[],
    before: Date,
) {
    await db
        .update(sourceConnections)
        .set({ syncStatus: "idle" })
        .where(
            and(
                eq(sourceConnections.syncStatus, "syncing"),
                or(
                    isNull(sourceConnections.lastSyncStartedAt),
                    lt(sourceConnections.lastSyncStartedAt, before),
                ),
                runningUserIds.length > 0
                    ? notInArray(sourceConnections.userId, runningUserIds)
                    : undefined,
            ),
        );
}

async function getSyncableConnection(
    userId: string,
    provider: ResolvedSourceConnection["provider"],
) {
    return (await getEnabledSourceConnectionsForUser(userId)).find(
        (candidate) =>
            candidate.provider === provider &&
            sourceConnectionSupportsWorkerSync(candidate),
    );
}

async function syncProviderRecordings(
    provider: ResolvedSourceConnection["provider"],
    context: SyncContext,
    storage: Awaited<ReturnType<typeof createUserStorageProvider>>,
    startedAt: Date,
): Promise<SyncResult | null> {
    // Earlier sources can take minutes, so this one may have changed since.
    if (!(await getSyncableConnection(context.userId, provider))) return null;

    await markConnectionSyncStarted(context.userId, provider, startedAt);

    // Read the sign-in only after marking: a change from here on moves
    // `updatedAt`, which keeps this run from judging the new sign-in.
    const connection = await getSyncableConnection(context.userId, provider);
    if (!connection) {
        await stopShowingAsSyncing(context.userId, provider, startedAt);
        return null;
    }

    const client = createSourceProviderClient(connection);
    const sourceRecordings = await client.listRecordings();
    sourceRecordings.sort(
        (left, right) => right.startTime.getTime() - left.startTime.getTime(),
    );

    const result: SyncResult = {
        newRecordings: 0,
        updatedRecordings: 0,
        removedRecordings: 0,
        errors: [],
        pendingTranscriptionIds: [],
    };
    const seenIds = new Set<string>();

    for (let index = 0; index < sourceRecordings.length; index += 1) {
        seenIds.add(sourceRecordings[index].sourceRecordingId);
    }

    for (
        let index = 0;
        index < sourceRecordings.length;
        index += SYNC_CONFIG.BATCH_CONCURRENCY
    ) {
        const batch = sourceRecordings.slice(
            index,
            index + SYNC_CONFIG.BATCH_CONCURRENCY,
        );
        const batchResult = await processSourceBatch(batch, context, storage);
        result.newRecordings += batchResult.newCount;
        result.updatedRecordings += batchResult.updatedCount;
        result.errors.push(...batchResult.errors);
        result.pendingTranscriptionIds.push(
            ...batchResult.pendingTranscriptionIds,
        );
    }

    result.removedRecordings = await cleanupUpstreamDeletedRecordings(
        context.userId,
        connection.provider,
        seenIds,
    );

    await updateConnectionLastSync(
        context.userId,
        connection.provider,
        startedAt,
    );
    return result;
}

export async function syncRecordingsForUser(
    userId: string,
): Promise<SyncResult> {
    const result: SyncResult = {
        newRecordings: 0,
        updatedRecordings: 0,
        removedRecordings: 0,
        errors: [],
        pendingTranscriptionIds: [],
    };

    try {
        const [settings, sourceConnectionList, storage] = await Promise.all([
            db
                .select()
                .from(userSettings)
                .where(eq(userSettings.userId, userId))
                .limit(1)
                .then((rows) => rows[0] ?? null),
            getEnabledSourceConnectionsForUser(userId),
            createUserStorageProvider(userId),
        ]);

        if (sourceConnectionList.length === 0) {
            result.errors.push("No data source connection found");
            return result;
        }
        const workerSyncConnections = sourceConnectionList.filter(
            sourceConnectionSupportsWorkerSync,
        );

        if (workerSyncConnections.length === 0) {
            result.errors.push("No sync-capable data source found");
            return result;
        }

        const context: SyncContext = {
            userId,
            autoTranscribe:
                settings?.autoTranscribe ??
                DEFAULT_TRANSCRIPTION_SETTINGS.autoTranscribe,
            settingsUpdatedAt: settings?.updatedAt ?? null,
        };

        for (const connection of workerSyncConnections) {
            const startedAt = new Date();
            try {
                const providerResult = await syncProviderRecordings(
                    connection.provider,
                    context,
                    storage,
                    startedAt,
                );
                if (!providerResult) continue;
                result.newRecordings += providerResult.newRecordings;
                result.updatedRecordings += providerResult.updatedRecordings;
                result.removedRecordings += providerResult.removedRecordings;
                result.errors.push(...providerResult.errors);
                result.pendingTranscriptionIds.push(
                    ...providerResult.pendingTranscriptionIds,
                );
            } catch (error) {
                console.error("Source provider sync failed:", {
                    provider: connection.provider,
                    error: summarizeSourceError(error),
                });
                try {
                    await markConnectionSyncError(
                        context.userId,
                        connection.provider,
                        startedAt,
                        error,
                    );
                } catch (statusError) {
                    console.error(
                        "Failed to persist source provider sync status:",
                        {
                            provider: connection.provider,
                            error: summarizeSourceError(statusError),
                        },
                    );
                }
                result.errors.push(PUBLIC_DATA_SOURCE_IMPORT_ERROR);
            }
        }

        result.pendingTranscriptionIds = [
            ...new Set(result.pendingTranscriptionIds),
        ];
        return result;
    } catch (error) {
        console.error("Data source sync failed:", summarizeSourceError(error));
        result.errors.push(PUBLIC_DATA_SOURCE_IMPORT_ERROR);
        return result;
    }
}

export function isUserDueForSync(schedule: SyncSchedule, now: Date): boolean {
    if (schedule.isRunning) {
        return false;
    }

    if (schedule.manualTriggerRequestedAt) {
        return true;
    }

    if (!schedule.autoSyncEnabled) {
        return false;
    }

    if (!schedule.lastSync) {
        return true;
    }

    return now.getTime() - schedule.lastSync.getTime() >= schedule.syncInterval;
}

export async function getUserSyncSchedules(): Promise<SyncSchedule[]> {
    const enabledConnections = await db
        .select({
            userId: sourceConnections.userId,
            provider: sourceConnections.provider,
            authMode: sourceConnections.authMode,
            lastSync: sourceConnections.lastSync,
        })
        .from(sourceConnections)
        .where(eq(sourceConnections.enabled, true));

    const scheduleSeed = new Map<string, { lastSync: Date | null }>();
    for (const connection of enabledConnections) {
        const provider = connection.provider;
        if (!isSourceProvider(provider)) {
            continue;
        }

        if (
            !sourceConnectionSupportsWorkerSync({
                provider,
                authMode: connection.authMode,
            })
        ) {
            continue;
        }

        const current = scheduleSeed.get(connection.userId);
        if (!current) {
            scheduleSeed.set(connection.userId, {
                lastSync: connection.lastSync,
            });
            continue;
        }

        if (!current.lastSync || !connection.lastSync) {
            current.lastSync = null;
            continue;
        }

        if (connection.lastSync.getTime() < current.lastSync.getTime()) {
            current.lastSync = connection.lastSync;
        }
    }

    if (scheduleSeed.size === 0) {
        return [];
    }

    const userIds = Array.from(scheduleSeed.keys());
    const [settings, workerStates] = await Promise.all([
        db
            .select({
                userId: userSettings.userId,
                syncInterval: userSettings.syncInterval,
                autoSyncEnabled: userSettings.autoSyncEnabled,
            })
            .from(userSettings)
            .where(inArray(userSettings.userId, userIds)),
        db
            .select({
                userId: syncWorkerState.userId,
                isRunning: syncWorkerState.isRunning,
                lastHeartbeatAt: syncWorkerState.lastHeartbeatAt,
                lastStartedAt: syncWorkerState.lastStartedAt,
                lastFinishedAt: syncWorkerState.lastFinishedAt,
                manualTriggerRequestedAt:
                    syncWorkerState.manualTriggerRequestedAt,
            })
            .from(syncWorkerState)
            .where(inArray(syncWorkerState.userId, userIds)),
    ]);

    const settingsByUser = new Map(
        settings.map((setting) => [setting.userId, setting]),
    );
    const workerStatesByUser = new Map(
        workerStates.map((state) => [state.userId, state]),
    );

    return userIds.map((userId) => ({
        userId,
        lastSync: scheduleSeed.get(userId)?.lastSync ?? null,
        syncInterval: settingsByUser.get(userId)?.syncInterval ?? 300000,
        autoSyncEnabled: settingsByUser.get(userId)?.autoSyncEnabled ?? true,
        isRunning: isPersistedSyncWorkerRunning(workerStatesByUser.get(userId)),
        manualTriggerRequestedAt:
            workerStatesByUser.get(userId)?.manualTriggerRequestedAt ?? null,
    }));
}

export async function syncDueUsers(
    now = new Date(),
    schedules?: SyncSchedule[],
): Promise<SyncUsersResult> {
    const allSchedules = schedules ?? (await getUserSyncSchedules());
    const dueUsers = allSchedules.filter((schedule) =>
        isUserDueForSync(schedule, now),
    );

    const results: SyncUsersResult = {
        checkedUsers: allSchedules.length,
        syncedUsers: 0,
        skippedUsers: allSchedules.length - dueUsers.length,
        errors: [],
        results: [],
    };

    for (const schedule of dueUsers) {
        const syncResult = await syncRecordingsForUser(schedule.userId);
        results.results.push({
            userId: schedule.userId,
            result: syncResult,
        });

        if (syncResult.errors.length > 0) {
            results.errors.push(
                ...syncResult.errors.map(
                    (error) => `[${schedule.userId}] ${error}`,
                ),
            );
        }

        results.syncedUsers += 1;
    }

    return results;
}

export type SourceRepullFailureReason =
    | "recording-not-found"
    | "source-repull-unavailable"
    | "source-connection-unavailable"
    | "source-recording-not-found"
    | "source-repull-failed";

export class SourceRepullError extends Error {
    constructor(public readonly reason: SourceRepullFailureReason) {
        super(reason);
        this.name = "SourceRepullError";
    }
}

export async function repullSourceRecordingForUser(
    userId: string,
    recordingId: string,
) {
    const [recording] = await db
        .select({
            id: recordings.id,
            sourceProvider: recordings.sourceProvider,
            sourceRecordingId: recordings.sourceRecordingId,
        })
        .from(recordings)
        .where(
            and(eq(recordings.id, recordingId), eq(recordings.userId, userId)),
        )
        .limit(1);

    if (!recording) {
        throw new SourceRepullError("recording-not-found");
    }

    if (
        !isSourceProvider(recording.sourceProvider) ||
        !sourceProviderSupportsCapability(
            recording.sourceProvider,
            "workerSync",
        ) ||
        !recording.sourceRecordingId.trim()
    ) {
        throw new SourceRepullError("source-repull-unavailable");
    }

    const connection = (await getEnabledSourceConnectionsForUser(userId)).find(
        (candidate) =>
            candidate.provider === recording.sourceProvider &&
            sourceConnectionSupportsWorkerSync(candidate),
    );

    if (!connection) {
        throw new SourceRepullError("source-connection-unavailable");
    }

    let sourceRecordingsList: SourceRecordingData[];
    try {
        sourceRecordingsList =
            await createSourceProviderClient(connection).listRecordings();
    } catch (error) {
        console.error("Source repull listing failed:", {
            provider: connection.provider,
            error: summarizeSourceError(error),
        });
        throw new SourceRepullError("source-repull-failed");
    }

    const sourceRecording = sourceRecordingsList.find(
        (candidate) =>
            candidate.sourceRecordingId === recording.sourceRecordingId,
    );

    if (!sourceRecording) {
        throw new SourceRepullError("source-recording-not-found");
    }

    const result = await processSourceRecording(
        sourceRecording,
        { userId, autoTranscribe: false, settingsUpdatedAt: null },
        await createUserStorageProvider(userId),
        { force: true },
    );

    if (result.status === "error" || result.recordingId !== recording.id) {
        throw new SourceRepullError("source-repull-failed");
    }

    return { recordingId: recording.id };
}
