import { and, asc, eq, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { db, libraryDb, withLibraryWriteTransaction } from "@/db";
import {
    recordings,
    transcriptionJobFinalizations,
    transcriptionJobs,
} from "@/db/schema/library";
import { transcriptions } from "@/db/schema/transcripts";
import { isConnectionNeverEstablished } from "@/lib/platform/network-errors";
import { createUserStorageProvider } from "@/lib/storage/factory";
import type { TranscriptionResult } from "@/lib/transcription/providers/types";
import {
    getVoiceTranscribeResult,
    normalizeVoiceTranscribeJobError,
    pollVoiceTranscribeJob,
    submitVoiceTranscribeJob,
} from "@/lib/transcription/providers/voice-transcribe-provider";
import { probeVstreamPluginStatus } from "@/lib/transcription/providers/vstream-provider";
import { serializePublicTranscriptionJob } from "@/lib/transcription/public-job";
import { hasAnyTranscriptionCredential } from "@/server/modules/api-credentials/default-transcription";
import {
    getConfiguredPrivateTranscriptionBaseUrl,
    getConfiguredTranscriptionEngine,
    getTranscriptionRuntimeSettingsForUser,
    listTranscriptionRuntimeSettingsForUsers,
} from "@/server/modules/settings";
import {
    findVoiceTranscribeCredential,
    getDecryptedVoiceTranscribeApiKey,
    getVoiceTranscribeCredentials,
} from "@/server/modules/voice-transcribe/credentials";
import {
    buildPrivateTranscriptionOptions,
    isDefinitiveProviderFailure,
    normalizeTranscriptionError,
    PRIVATE_TRANSCRIPTION_MODEL,
    persistTranscriptionResult,
    transcribeRecording,
} from "./transcribe-recording";

export type TranscriptionJobStatus =
    | "pending"
    | "submitted"
    | "processing"
    | "succeeded"
    | "failed";

export interface TranscriptionQueueSummary {
    queued: number;
}

export interface TranscriptionWorkerSummary {
    processed: number;
    succeeded: number;
    failed: number;
}

const ACTIVE_TRANSCRIPTION_JOB_STATUSES: TranscriptionJobStatus[] = [
    "pending",
    "submitted",
    "processing",
];
export const TRANSCRIPTION_JOB_POLL_MS = 5000;
const MAX_PRIVATE_JOB_SUBMIT_ATTEMPTS = 3;
const TRANSCRIPTION_JOB_CLAIM_LEASE_MS = 5 * 60 * 1000;
const TRANSCRIPTION_JOB_CLAIM_RENEW_MS = TRANSCRIPTION_JOB_CLAIM_LEASE_MS / 3;
// Upper bound for one provider call; past it the outcome is treated as unknown.
const TRANSCRIPTION_PROVIDER_CALL_MAX_MS = 30 * 60 * 1000;
const MAX_FINALIZATION_APPLY_ATTEMPTS = 5;

type TranscriptionJobRow = typeof transcriptionJobs.$inferSelect;

function nextPrivatePollAt(from = new Date()) {
    return new Date(from.getTime() + TRANSCRIPTION_JOB_POLL_MS);
}

async function resolvePrivateTranscriptionApiKey(
    userId: string,
    baseURL: string,
): Promise<string | null> {
    const credentials = await getVoiceTranscribeCredentials(userId);
    return getDecryptedVoiceTranscribeApiKey(
        findVoiceTranscribeCredential(credentials, baseURL),
    );
}

function mapRemoteStatusToJobStatus(
    status: string,
): Extract<TranscriptionJobStatus, "submitted" | "processing"> {
    switch (status) {
        case "denoising":
        case "transcribing":
        case "identifying":
            return "processing";
        default:
            return "submitted";
    }
}

export function serializeTranscriptionJob(job: TranscriptionJobRow | null) {
    return job ? serializePublicTranscriptionJob(job) : null;
}

export async function getTranscriptionJobForRecording(
    userId: string,
    recordingId: string,
) {
    const [job] = await db
        .select()
        .from(transcriptionJobs)
        .where(
            and(
                eq(transcriptionJobs.userId, userId),
                eq(transcriptionJobs.recordingId, recordingId),
            ),
        )
        .limit(1);

    return job ?? null;
}

export async function getActiveTranscriptionJobsForUser(userId: string) {
    return await db
        .select()
        .from(transcriptionJobs)
        .where(
            and(
                eq(transcriptionJobs.userId, userId),
                inArray(
                    transcriptionJobs.status,
                    ACTIVE_TRANSCRIPTION_JOB_STATUSES,
                ),
            ),
        );
}

export async function hasTranscriptionCapability(userId: string) {
    const [settings, credentials] = await Promise.all([
        getTranscriptionRuntimeSettingsForUser(userId),
        hasAnyTranscriptionCredential(userId),
    ]);

    if (getConfiguredTranscriptionEngine(settings) === "vstream") {
        return probeVstreamPluginStatus(settings?.vstreamModuleSpecifier).ready;
    }

    return Boolean(
        getConfiguredPrivateTranscriptionBaseUrl(settings) || credentials,
    );
}

export async function enqueueTranscriptionJobs(
    userId: string,
    recordingIds: string[],
    options?: { force?: boolean },
): Promise<TranscriptionQueueSummary> {
    const requestedAt = new Date();
    const uniqueRecordingIds = [...new Set(recordingIds)];

    if (uniqueRecordingIds.length === 0) {
        return { queued: 0 };
    }

    return withLibraryWriteTransaction(async (transaction) => {
        let queued = 0;

        for (const recordingId of uniqueRecordingIds) {
            const [existing] = await transaction
                .select()
                .from(transcriptionJobs)
                .where(
                    and(
                        eq(transcriptionJobs.userId, userId),
                        eq(transcriptionJobs.recordingId, recordingId),
                    ),
                )
                .limit(1);

            if (
                existing &&
                (ACTIVE_TRANSCRIPTION_JOB_STATUSES.includes(
                    existing.status as TranscriptionJobStatus,
                ) ||
                    options?.force !== true)
            ) {
                continue;
            }

            const reset = {
                status: "pending" as const,
                force: options?.force ?? false,
                attempts: 0,
                provider: null,
                model: null,
                providerJobId: null,
                remoteStatus: null,
                compressionWarning: null,
                lastError: null,
                requestedAt,
                startedAt: null,
                submittedAt: null,
                lastPolledAt: null,
                completedAt: null,
                nextPollAt: null,
                claimToken: null,
                claimExpiresAt: null,
                claimHeartbeatAt: null,
                submissionKey: null,
                submissionState: null,
                updatedAt: requestedAt,
            };

            if (existing) {
                await transaction
                    .update(transcriptionJobs)
                    .set(reset)
                    .where(eq(transcriptionJobs.id, existing.id));
                await transaction
                    .delete(transcriptionJobFinalizations)
                    .where(
                        eq(transcriptionJobFinalizations.jobId, existing.id),
                    );
            } else {
                // The recording may have been deleted since the caller
                // listed it; that must not fail the rest of the batch.
                const [recording] = await transaction
                    .select({ id: recordings.id })
                    .from(recordings)
                    .where(
                        and(
                            eq(recordings.id, recordingId),
                            eq(recordings.userId, userId),
                        ),
                    )
                    .limit(1);
                if (!recording) {
                    continue;
                }
                await transaction.insert(transcriptionJobs).values({
                    userId,
                    recordingId,
                    ...reset,
                });
            }
            queued += 1;
        }

        return { queued };
    });
}

/**
 * Queues one recording as part of a caller's `libraryDb.batch`. It adds nothing
 * for a deleted recording or one that already has a job, and returns the new
 * job otherwise.
 */
export function buildQueueTranscriptionQuery(
    userId: string,
    recordingId: string,
) {
    const now = Date.now();
    return libraryDb.all<{ id: string }>(sql`
        INSERT INTO transcription_jobs
            (id, user_id, recording_id, requested_at, created_at, updated_at)
        SELECT ${nanoid()}, r.user_id, r.id, ${now}, ${now}, ${now}
        FROM recordings r
        WHERE r.id = ${recordingId} AND r.user_id = ${userId}
        ON CONFLICT (recording_id) DO NOTHING
        RETURNING id
    `);
}

// Worker ownership: a claim is a random token plus a monotonically increasing
// generation. Every write-back is fenced on both, so a worker whose lease was
// taken over can neither overwrite the new owner nor resurrect a finished job.
interface ClaimedTranscriptionJob extends TranscriptionJobRow {
    claim: { token: string; generation: number };
}

const RELEASED_CLAIM = {
    claimToken: null,
    claimExpiresAt: null,
    claimHeartbeatAt: null,
} as const;

const UNCERTAIN_SUBMISSION_ERROR =
    "The transcription provider may have received this job, but its result is unknown. Retry it manually.";

const activeJobControllers = new Set<AbortController>();
const activeJobRuns = new Set<Promise<unknown>>();
let workerStopping = false;

function ownedBy(job: ClaimedTranscriptionJob) {
    return and(
        eq(transcriptionJobs.id, job.id),
        eq(transcriptionJobs.claimToken, job.claim.token),
        eq(transcriptionJobs.claimGeneration, job.claim.generation),
    );
}

async function writeOwnedJob(
    job: ClaimedTranscriptionJob,
    values: Partial<typeof transcriptionJobs.$inferInsert>,
) {
    const rows = await db
        .update(transcriptionJobs)
        .set({ updatedAt: new Date(), ...values })
        .where(ownedBy(job))
        .returning({ id: transcriptionJobs.id });

    if (rows.length === 0) {
        console.warn("[transcription] write-back rejected after claim loss", {
            jobId: job.id,
        });
        return false;
    }
    return true;
}

async function withClaimHeartbeat<T>(
    job: ClaimedTranscriptionJob,
    controller: AbortController,
    task: () => Promise<T>,
): Promise<T> {
    let renewal = Promise.resolve();
    const startedAt = Date.now();
    const renew = async () => {
        if (Date.now() - startedAt > TRANSCRIPTION_PROVIDER_CALL_MAX_MS) {
            controller.abort(
                new Error("Transcription provider call timed out"),
            );
            return;
        }
        const now = new Date();
        const [renewed] = await db
            .update(transcriptionJobs)
            .set({
                claimExpiresAt: new Date(
                    now.getTime() + TRANSCRIPTION_JOB_CLAIM_LEASE_MS,
                ),
                claimHeartbeatAt: now,
            })
            .where(ownedBy(job))
            .returning({ id: transcriptionJobs.id });
        if (!renewed) {
            console.warn("[transcription] claim lease lost", { jobId: job.id });
            controller.abort(new Error("Transcription claim lost"));
        }
    };
    const intervalId = setInterval(() => {
        renewal = renewal.then(renew).catch((error) => {
            console.error("[transcription] claim renewal failed", {
                jobId: job.id,
                error,
            });
        });
    }, TRANSCRIPTION_JOB_CLAIM_RENEW_MS);

    try {
        return await task();
    } finally {
        clearInterval(intervalId);
        await renewal;
    }
}

async function markJobFailed(
    job: ClaimedTranscriptionJob,
    now: Date,
    lastError: string,
    options: { uncertain?: boolean } = {},
): Promise<void> {
    console.error("[transcription] job failed", {
        jobId: job.id,
        lastError,
        uncertain: options.uncertain === true,
    });

    await withLibraryWriteTransaction(async (transaction) => {
        const [owned] = await transaction
            .update(transcriptionJobs)
            .set({
                status: "failed",
                lastError,
                completedAt: now,
                nextPollAt: null,
                updatedAt: now,
                submissionState: options.uncertain ? "uncertain" : null,
                ...RELEASED_CLAIM,
            })
            .where(ownedBy(job))
            .returning({ id: transcriptionJobs.id });
        if (!owned) {
            console.warn(
                "[transcription] write-back rejected after claim loss",
                {
                    jobId: job.id,
                },
            );
            return;
        }
        // A failed job must not keep a stored transcript around.
        await transaction
            .delete(transcriptionJobFinalizations)
            .where(eq(transcriptionJobFinalizations.jobId, job.id));
    });
}

async function releaseOwnedClaim(job: ClaimedTranscriptionJob) {
    await writeOwnedJob(job, RELEASED_CLAIM);
}

async function markSubmissionUncertain(
    job: ClaimedTranscriptionJob,
    now: Date,
) {
    await markJobFailed(job, now, UNCERTAIN_SUBMISSION_ERROR, {
        uncertain: true,
    });
}

function isMissingRemoteVoiceTranscribeJob(error: unknown) {
    if (!(error instanceof Error)) {
        return false;
    }

    return (
        error.message.includes("Voice-transcribe job polling failed (404)") &&
        error.message.includes("Job not found")
    );
}

function isTransientPrivateTranscriptionNetworkError(error: unknown) {
    if (!(error instanceof Error)) {
        return false;
    }

    const cause = (error as Error & { cause?: unknown }).cause;
    const causeRecord =
        cause && typeof cause === "object"
            ? (cause as Record<string, unknown>)
            : {};
    const text = [
        error.name,
        error.message,
        typeof causeRecord.message === "string" ? causeRecord.message : "",
        typeof causeRecord.code === "string" ? causeRecord.code : "",
    ]
        .join(" ")
        .toLowerCase();

    return (
        text.includes("socket connection was closed") ||
        text.includes("client network socket disconnected") ||
        text.includes("econnreset") ||
        text.includes("fetch failed") ||
        text.includes("network") ||
        text.includes("timeout")
    );
}

function wasNeverSent(error: unknown) {
    if (!(error instanceof Error)) {
        return false;
    }
    return (
        isConnectionNeverEstablished(error) ||
        /unable to connect|connection refused/i.test(error.message)
    );
}

async function requeueLostPrivateJob(
    job: ClaimedTranscriptionJob,
    now: Date,
): Promise<void> {
    await writeOwnedJob(job, {
        status: "pending",
        provider: "voice-transcribe",
        model: PRIVATE_TRANSCRIPTION_MODEL,
        providerJobId: null,
        remoteStatus: null,
        startedAt: null,
        submittedAt: null,
        submissionKey: null,
        submissionState: null,
        lastPolledAt: now,
        nextPollAt: null,
        lastError: null,
        updatedAt: now,
        ...RELEASED_CLAIM,
    });
}

async function submitPrivateTranscriptionJob(
    job: ClaimedTranscriptionJob,
    now: Date,
    controller: AbortController,
): Promise<void> {
    const [recording, settings] = await Promise.all([
        db
            .select({
                id: recordings.id,
                filename: recordings.filename,
                storagePath: recordings.storagePath,
            })
            .from(recordings)
            .where(eq(recordings.id, job.recordingId))
            .limit(1)
            .then((rows) => rows[0] ?? null),
        getTranscriptionRuntimeSettingsForUser(job.userId),
    ]);

    if (!recording) {
        await markJobFailed(job, now, "Recording not found");
        return;
    }

    const baseURL = getConfiguredPrivateTranscriptionBaseUrl(settings);
    if (!baseURL) {
        await markJobFailed(
            job,
            now,
            "No private transcription service URL configured",
        );
        return;
    }

    let dispatched = false;
    try {
        const apiKey = await resolvePrivateTranscriptionApiKey(
            job.userId,
            baseURL,
        );
        const storage = await createUserStorageProvider(job.userId);
        const audioBuffer = await storage.downloadFile(recording.storagePath);
        const submissionKey = nanoid();

        // Record the dispatch before the request leaves, so a crash or claim
        // loss while it is in flight fails closed instead of resubmitting.
        if (
            !(await writeOwnedJob(job, {
                provider: "voice-transcribe",
                model: PRIVATE_TRANSCRIPTION_MODEL,
                startedAt: job.startedAt ?? now,
                submissionKey,
                submissionState: "dispatching",
                // Start the request with a full lease so it is not taken
                // over (and marked uncertain) before the first heartbeat.
                claimExpiresAt: new Date(
                    Date.now() + TRANSCRIPTION_JOB_CLAIM_LEASE_MS,
                ),
            }))
        ) {
            return;
        }

        controller.signal.throwIfAborted();
        dispatched = true;
        const submission = await withClaimHeartbeat(job, controller, () =>
            submitVoiceTranscribeJob({
                baseURL,
                audioBuffer,
                filename: recording.filename,
                options: buildPrivateTranscriptionOptions({
                    settings: settings ?? null,
                    model: PRIVATE_TRANSCRIPTION_MODEL,
                }),
                apiKey,
                submissionKey,
                signal: controller.signal,
            }),
        );

        const submittedAt = new Date();
        await writeOwnedJob(job, {
            status: mapRemoteStatusToJobStatus(submission.status),
            providerJobId: submission.jobId,
            remoteStatus: submission.status,
            attempts: job.attempts + 1,
            submittedAt,
            submissionState: null,
            lastPolledAt: null,
            nextPollAt: nextPrivatePollAt(submittedAt),
            lastError: null,
            updatedAt: submittedAt,
            ...RELEASED_CLAIM,
        });
    } catch (error) {
        const failedAt = new Date();
        if (
            dispatched &&
            (controller.signal.aborted ||
                !(isDefinitiveProviderFailure(error) || wasNeverSent(error)))
        ) {
            await markSubmissionUncertain(job, failedAt);
            return;
        }

        if (!dispatched && controller.signal.aborted) {
            await writeOwnedJob(job, {
                submissionKey: null,
                submissionState: null,
                ...RELEASED_CLAIM,
            });
            return;
        }

        if (
            (wasNeverSent(error) ||
                (!dispatched &&
                    isTransientPrivateTranscriptionNetworkError(error))) &&
            job.attempts < MAX_PRIVATE_JOB_SUBMIT_ATTEMPTS
        ) {
            await writeOwnedJob(job, {
                status: "pending",
                attempts: job.attempts + 1,
                submissionKey: null,
                submissionState: null,
                lastPolledAt: failedAt,
                nextPollAt: nextPrivatePollAt(failedAt),
                lastError: normalizeTranscriptionError(error),
                updatedAt: failedAt,
                ...RELEASED_CLAIM,
            });
            return;
        }

        await markJobFailed(job, failedAt, normalizeTranscriptionError(error));
    }
}

async function pollPrivateTranscriptionJob(
    job: ClaimedTranscriptionJob,
    now: Date,
    controller: AbortController,
): Promise<void> {
    const settings = await getTranscriptionRuntimeSettingsForUser(job.userId);
    const baseURL = getConfiguredPrivateTranscriptionBaseUrl(settings);
    if (!baseURL || !job.providerJobId) {
        await markJobFailed(
            job,
            now,
            "Private transcription job is missing its remote job id or base URL",
        );
        return;
    }

    const providerJobId = job.providerJobId;
    try {
        const apiKey = await resolvePrivateTranscriptionApiKey(
            job.userId,
            baseURL,
        );
        const remoteJob = await withClaimHeartbeat(job, controller, () =>
            pollVoiceTranscribeJob({
                baseURL,
                jobId: providerJobId,
                apiKey,
                signal: controller.signal,
            }),
        );

        if (remoteJob.status === "failed") {
            await markJobFailed(
                job,
                now,
                normalizeVoiceTranscribeJobError(remoteJob),
            );
            return;
        }

        if (remoteJob.status !== "completed" || !remoteJob.result) {
            await writeOwnedJob(job, {
                status: mapRemoteStatusToJobStatus(remoteJob.status),
                remoteStatus: remoteJob.status,
                lastPolledAt: now,
                nextPollAt: nextPrivatePollAt(now),
                lastError: null,
                updatedAt: now,
                ...RELEASED_CLAIM,
            });
            return;
        }

        await finalizeTranscriptionJob(job, controller, {
            result: getVoiceTranscribeResult(remoteJob),
            providerName: "voice-transcribe",
            model: PRIVATE_TRANSCRIPTION_MODEL,
        });
    } catch (error) {
        if (controller.signal.aborted) {
            // Polling is a read; hand the job back right away.
            await releaseOwnedClaim(job);
            return;
        }

        if (isMissingRemoteVoiceTranscribeJob(error)) {
            if (job.attempts < MAX_PRIVATE_JOB_SUBMIT_ATTEMPTS) {
                await requeueLostPrivateJob(job, now);
                return;
            }

            await markJobFailed(
                job,
                now,
                `Remote queue lost the transcription job after ${job.attempts} submission attempts`,
            );
            return;
        }

        if (isTransientPrivateTranscriptionNetworkError(error)) {
            await writeOwnedJob(job, {
                remoteStatus: job.remoteStatus,
                lastPolledAt: now,
                completedAt: null,
                nextPollAt: nextPrivatePollAt(now),
                lastError: normalizeTranscriptionError(error),
                updatedAt: now,
                ...RELEASED_CLAIM,
            });
            return;
        }

        await markJobFailed(job, now, normalizeTranscriptionError(error));
    }
}

interface TranscriptionFinalizationPayload {
    result: TranscriptionResult;
    providerName: string;
    model: string;
    applyAttempts: number;
    /** Set once an apply got past the title step, so replays skip it. */
    titleGenerated: boolean;
}

function parseFinalizationPayload(
    row: typeof transcriptionJobFinalizations.$inferSelect,
): TranscriptionFinalizationPayload | null {
    const payload = row.payload as {
        result?: TranscriptionResult;
        applyAttempts?: number;
        titleGenerated?: boolean;
    } | null;
    if (!payload?.result || typeof payload.result.text !== "string") {
        return null;
    }
    return {
        result: payload.result,
        providerName: row.provider,
        model: row.model,
        applyAttempts:
            typeof payload.applyAttempts === "number"
                ? payload.applyAttempts
                : 0,
        titleGenerated: payload.titleGenerated === true,
    };
}

function storedFinalizationPayload(payload: TranscriptionFinalizationPayload) {
    return {
        result: payload.result,
        applyAttempts: payload.applyAttempts,
        titleGenerated: payload.titleGenerated,
    };
}

/**
 * Stores a successful provider result in the outbox under the current claim,
 * then applies it. The outbox makes the shard writes replayable: if this
 * worker dies or loses its claim mid-apply, the next owner replays the same
 * payload instead of calling the provider again.
 */
async function finalizeTranscriptionJob(
    job: ClaimedTranscriptionJob,
    controller: AbortController,
    payload: Omit<
        TranscriptionFinalizationPayload,
        "applyAttempts" | "titleGenerated"
    >,
) {
    const initial: TranscriptionFinalizationPayload = {
        ...payload,
        applyAttempts: 0,
        titleGenerated: false,
    };
    const stored = storedFinalizationPayload(initial);
    const recorded = await withLibraryWriteTransaction(async (transaction) => {
        const [owned] = await transaction
            .update(transcriptionJobs)
            .set({
                status: "processing",
                remoteStatus: "completed",
                submissionState: null,
                updatedAt: new Date(),
            })
            .where(ownedBy(job))
            .returning({ id: transcriptionJobs.id });
        if (!owned) {
            return false;
        }

        await transaction
            .insert(transcriptionJobFinalizations)
            .values({
                jobId: job.id,
                claimGeneration: job.claim.generation,
                provider: payload.providerName,
                model: payload.model,
                payload: stored,
            })
            .onConflictDoUpdate({
                target: transcriptionJobFinalizations.jobId,
                set: {
                    claimGeneration: job.claim.generation,
                    provider: payload.providerName,
                    model: payload.model,
                    payload: stored,
                },
            });
        return true;
    });

    if (!recorded) {
        console.warn("[transcription] finalization rejected after claim loss", {
            jobId: job.id,
        });
        return;
    }

    await applyTranscriptionFinalization(job, controller, initial);
}

async function stillOwnsJob(job: ClaimedTranscriptionJob) {
    const [owned] = await db
        .select({ id: transcriptionJobs.id })
        .from(transcriptionJobs)
        .where(ownedBy(job))
        .limit(1);
    return Boolean(owned);
}

async function applyTranscriptionFinalization(
    job: ClaimedTranscriptionJob,
    controller: AbortController,
    payload: TranscriptionFinalizationPayload,
) {
    if (!(await stillOwnsJob(job))) {
        return;
    }

    // Shard writes are keyed by recording and overwrite in place, so replaying
    // the same payload converges on the same transcript, segments and speakers.
    // Ownership is re-checked before every shard write, and the external title
    // model runs until one apply has got past it.
    try {
        await withClaimHeartbeat(job, controller, () =>
            persistTranscriptionResult({
                userId: job.userId,
                recordingId: job.recordingId,
                result: payload.result,
                providerName: payload.providerName,
                model: payload.model,
                signal: controller.signal,
                isOwned: () => stillOwnsJob(job),
                generateTitle: !payload.titleGenerated,
            }),
        );
    } catch (error) {
        if (controller.signal.aborted) {
            await releaseOwnedClaim(job);
            return;
        }
        if (!(await stillOwnsJob(job))) {
            // Another owner has the job now; leave the outbox to it.
            return;
        }

        const failedAt = new Date();
        const applyAttempts = payload.applyAttempts + 1;
        if (applyAttempts >= MAX_FINALIZATION_APPLY_ATTEMPTS) {
            await markJobFailed(
                job,
                failedAt,
                normalizeTranscriptionError(error),
            );
            return;
        }

        // Keep the stored result and release the claim; a later tick replays
        // it without contacting the provider again.
        await withLibraryWriteTransaction(async (transaction) => {
            const [owned] = await transaction
                .update(transcriptionJobs)
                .set({
                    lastError: normalizeTranscriptionError(error),
                    // Back off between replays so a briefly busy shard does
                    // not exhaust the attempts within seconds.
                    nextPollAt: new Date(
                        failedAt.getTime() +
                            TRANSCRIPTION_JOB_POLL_MS * 2 ** applyAttempts,
                    ),
                    updatedAt: failedAt,
                    ...RELEASED_CLAIM,
                })
                .where(ownedBy(job))
                .returning({ id: transcriptionJobs.id });
            if (!owned) {
                return;
            }
            await transaction
                .update(transcriptionJobFinalizations)
                .set({
                    payload: storedFinalizationPayload({
                        ...payload,
                        applyAttempts,
                    }),
                })
                .where(eq(transcriptionJobFinalizations.jobId, job.id));
        });
        return;
    }

    if (controller.signal.aborted) {
        await releaseOwnedClaim(job);
        return;
    }

    // The title step has run; a replay after this point must not repeat it.
    if (!payload.titleGenerated) {
        await withLibraryWriteTransaction(async (transaction) => {
            const [owned] = await transaction
                .select({ id: transcriptionJobs.id })
                .from(transcriptionJobs)
                .where(ownedBy(job))
                .limit(1);
            if (!owned) {
                return;
            }
            await transaction
                .update(transcriptionJobFinalizations)
                .set({
                    payload: storedFinalizationPayload({
                        ...payload,
                        titleGenerated: true,
                    }),
                })
                .where(eq(transcriptionJobFinalizations.jobId, job.id));
        });
    }

    const [savedTranscription] = await db
        .select({
            provider: transcriptions.provider,
            model: transcriptions.model,
            providerJobId: transcriptions.providerJobId,
        })
        .from(transcriptions)
        .where(eq(transcriptions.recordingId, job.recordingId))
        .limit(1);

    const completedAt = new Date();
    await withLibraryWriteTransaction(async (transaction) => {
        const [owned] = await transaction
            .update(transcriptionJobs)
            .set({
                status: "succeeded",
                provider: savedTranscription?.provider ?? payload.providerName,
                model: savedTranscription?.model ?? payload.model,
                providerJobId:
                    savedTranscription?.providerJobId ??
                    payload.result.providerJobId ??
                    job.providerJobId,
                remoteStatus: "completed",
                compressionWarning: payload.result.compressionWarning ?? null,
                submissionState: null,
                lastPolledAt: completedAt,
                completedAt,
                nextPollAt: null,
                lastError: null,
                updatedAt: completedAt,
                ...RELEASED_CLAIM,
            })
            .where(ownedBy(job))
            .returning({ id: transcriptionJobs.id });
        if (!owned) {
            return;
        }

        await transaction
            .delete(transcriptionJobFinalizations)
            .where(eq(transcriptionJobFinalizations.jobId, job.id));
    });
}

async function executeFallbackTranscriptionJob(
    job: ClaimedTranscriptionJob,
    now: Date,
    controller: AbortController,
): Promise<void> {
    if (
        !(await writeOwnedJob(job, {
            status: "processing",
            provider: job.provider ?? "default",
            model: job.model ?? null,
            remoteStatus: "processing",
            attempts: job.attempts + 1,
            startedAt: job.startedAt ?? now,
            submittedAt: job.submittedAt ?? now,
            submissionKey: nanoid(),
            submissionState: "dispatching",
            lastPolledAt: now,
            lastError: null,
            updatedAt: now,
        }))
    ) {
        return;
    }

    const outcome = await withClaimHeartbeat(job, controller, () =>
        transcribeRecording(job.userId, job.recordingId, {
            force: job.force,
            signal: controller.signal,
        }),
    );

    if (outcome.kind === "skipped") {
        const completedAt = new Date();
        await writeOwnedJob(job, {
            status: "succeeded",
            remoteStatus: "completed",
            submissionState: null,
            lastPolledAt: completedAt,
            completedAt,
            nextPollAt: null,
            lastError: null,
            updatedAt: completedAt,
            ...RELEASED_CLAIM,
        });
        return;
    }

    if (outcome.kind === "failed") {
        if (outcome.uncertain) {
            await markSubmissionUncertain(job, new Date());
            return;
        }
        await markJobFailed(job, new Date(), outcome.error);
        return;
    }

    await finalizeTranscriptionJob(job, controller, {
        result: outcome.result,
        providerName: outcome.providerName,
        model: outcome.model,
    });
}

async function processTranscriptionJob(
    job: ClaimedTranscriptionJob,
    now: Date,
    controller: AbortController,
): Promise<boolean> {
    const [pendingFinalization] = await db
        .select()
        .from(transcriptionJobFinalizations)
        .where(eq(transcriptionJobFinalizations.jobId, job.id))
        .limit(1);
    if (pendingFinalization) {
        const payload = parseFinalizationPayload(pendingFinalization);
        if (!payload) {
            await markJobFailed(
                job,
                now,
                "Stored transcription result is invalid",
            );
            return true;
        }
        await applyTranscriptionFinalization(job, controller, payload);
        return true;
    }

    // A previous owner stopped while a provider request was in flight. The
    // provider may already be working on it, so never resubmit automatically.
    if (
        job.submissionState === "dispatching" ||
        job.submissionState === "uncertain"
    ) {
        await markSubmissionUncertain(job, now);
        return true;
    }

    if (job.status === "pending") {
        const settings = await getTranscriptionRuntimeSettingsForUser(
            job.userId,
        );

        if (
            getConfiguredTranscriptionEngine(settings) !== "vstream" &&
            getConfiguredPrivateTranscriptionBaseUrl(settings)
        ) {
            await submitPrivateTranscriptionJob(job, now, controller);
        } else {
            await executeFallbackTranscriptionJob(job, now, controller);
        }

        return true;
    }

    if (job.provider === "voice-transcribe" && job.providerJobId) {
        await pollPrivateTranscriptionJob(job, now, controller);
        return true;
    }

    // A non-pending job without a remote id and without a recorded dispatch
    // has no safe continuation; fail closed rather than run it again.
    await markSubmissionUncertain(job, now);
    return true;
}

async function processTranscriptionJobSafely(
    job: ClaimedTranscriptionJob,
    now: Date,
) {
    if (workerStopping) {
        // Claimed just before the shutdown: hand it back untouched, so the
        // next worker starts it instead of finding an unknown outcome.
        await releaseOwnedClaim(job);
        return false;
    }

    const controller = new AbortController();
    activeJobControllers.add(controller);
    const run = (async () => {
        try {
            return await processTranscriptionJob(job, now, controller);
        } catch (error) {
            if (!controller.signal.aborted) {
                await markJobFailed(
                    job,
                    new Date(),
                    normalizeTranscriptionError(error),
                );
            }
            return true;
        }
    })();
    activeJobRuns.add(run);

    try {
        return await run;
    } finally {
        activeJobRuns.delete(run);
        activeJobControllers.delete(controller);
    }
}

/**
 * Aborts in-flight provider requests (for example on worker shutdown) and
 * waits briefly for the runs to record their outcome before the process exits.
 */
export async function abortActiveTranscriptionJobs(timeoutMs = 5000) {
    for (const controller of activeJobControllers) {
        controller.abort(new Error("Transcription worker stopping"));
    }
    await Promise.race([
        Promise.allSettled([...activeJobRuns]),
        new Promise((resolve) => setTimeout(resolve, timeoutMs)),
    ]);
}

/**
 * Final stop before the process exits: aborts the active jobs, and any job
 * claimed from now on is released without being started.
 */
export async function stopTranscriptionJobs(timeoutMs: number) {
    workerStopping = true;
    await abortActiveTranscriptionJobs(timeoutMs);
}

async function selectPendingJobsForProcessing(
    pendingJobs: TranscriptionJobRow[],
    limit: number,
) {
    if (pendingJobs.length === 0 || limit === 0) {
        return [];
    }

    const userIds = [...new Set(pendingJobs.map((job) => job.userId))];
    const [settingsRows, activeRemoteJobs] = await Promise.all([
        listTranscriptionRuntimeSettingsForUsers(userIds),
        db
            .select({
                userId: transcriptionJobs.userId,
            })
            .from(transcriptionJobs)
            .where(
                and(
                    inArray(transcriptionJobs.userId, userIds),
                    eq(transcriptionJobs.provider, "voice-transcribe"),
                    inArray(transcriptionJobs.status, [
                        "submitted",
                        "processing",
                    ]),
                ),
            ),
    ]);

    const settingsByUser = new Map(
        settingsRows.map((row) => [row.userId, row]),
    );
    const activeRemoteCounts = new Map<string, number>();
    for (const job of activeRemoteJobs) {
        activeRemoteCounts.set(
            job.userId,
            (activeRemoteCounts.get(job.userId) ?? 0) + 1,
        );
    }

    const selected: TranscriptionJobRow[] = [];
    for (const job of pendingJobs) {
        if (selected.length >= limit) {
            break;
        }

        const settings = settingsByUser.get(job.userId) ?? null;
        if (
            getConfiguredTranscriptionEngine(settings) === "vstream" ||
            !getConfiguredPrivateTranscriptionBaseUrl(settings)
        ) {
            selected.push(job);
            continue;
        }

        const maxInflightJobs =
            settings?.privateTranscriptionMaxInflightJobs ?? 1;
        if (maxInflightJobs === 0) {
            selected.push(job);
            continue;
        }

        const currentActive = activeRemoteCounts.get(job.userId) ?? 0;
        if (currentActive >= maxInflightJobs) {
            continue;
        }

        selected.push(job);
        activeRemoteCounts.set(job.userId, currentActive + 1);
    }

    return selected;
}

function claimIsFree(now: Date) {
    return or(
        isNull(transcriptionJobs.claimExpiresAt),
        lte(transcriptionJobs.claimExpiresAt, now),
    );
}

/** A sync that is replacing the file, or was cut off, marks it this way. */
function hasIntactAudio() {
    return sql`NOT EXISTS (
        SELECT 1 FROM recordings audio
        WHERE audio.id = ${transcriptionJobs.recordingId}
            AND audio.source_import_state LIKE 'audio:%'
    )`;
}

function pollIsDue(now: Date) {
    return or(
        isNull(transcriptionJobs.nextPollAt),
        lte(transcriptionJobs.nextPollAt, now),
    );
}

async function claimTranscriptionJob(
    job: TranscriptionJobRow,
    now: Date,
): Promise<ClaimedTranscriptionJob | null> {
    const token = nanoid();
    const [claimed] = await db
        .update(transcriptionJobs)
        .set({
            claimToken: token,
            claimGeneration: sql`${transcriptionJobs.claimGeneration} + 1`,
            claimExpiresAt: new Date(
                now.getTime() + TRANSCRIPTION_JOB_CLAIM_LEASE_MS,
            ),
            claimHeartbeatAt: now,
            updatedAt: now,
        })
        .where(
            and(
                eq(transcriptionJobs.id, job.id),
                inArray(
                    transcriptionJobs.status,
                    ACTIVE_TRANSCRIPTION_JOB_STATUSES,
                ),
                claimIsFree(now),
                pollIsDue(now),
            ),
        )
        .returning();

    if (!claimed) {
        return null;
    }

    const row = { ...job, ...claimed };
    return {
        ...row,
        claim: {
            token,
            generation: row.claimGeneration ?? 0,
        },
    };
}

export async function processDueTranscriptionJobs(
    limit = 5,
): Promise<TranscriptionWorkerSummary> {
    const now = new Date();
    const dueRemoteJobs = await db
        .select()
        .from(transcriptionJobs)
        .where(
            and(
                inArray(transcriptionJobs.status, ["submitted", "processing"]),
                pollIsDue(now),
                claimIsFree(now),
            ),
        )
        .orderBy(asc(transcriptionJobs.requestedAt))
        .limit(limit);

    const remainingSlots = Math.max(0, limit - dueRemoteJobs.length);
    const pendingCandidates =
        remainingSlots > 0
            ? await db
                  .select()
                  .from(transcriptionJobs)
                  .where(
                      and(
                          eq(transcriptionJobs.status, "pending"),
                          pollIsDue(now),
                          claimIsFree(now),
                          hasIntactAudio(),
                      ),
                  )
                  .orderBy(asc(transcriptionJobs.requestedAt))
                  .limit(Math.max(remainingSlots * 4, remainingSlots))
            : [];

    const pendingJobs = await selectPendingJobsForProcessing(
        pendingCandidates,
        remainingSlots,
    );
    const dueJobs = [...dueRemoteJobs, ...pendingJobs];
    const claimedJobs = (
        await Promise.all(dueJobs.map((job) => claimTranscriptionJob(job, now)))
    ).filter((job): job is ClaimedTranscriptionJob => Boolean(job));

    const summary: TranscriptionWorkerSummary = {
        processed: 0,
        succeeded: 0,
        failed: 0,
    };

    const settled = await Promise.all(
        claimedJobs.map(async (job) => ({
            jobId: job.id,
            processed: await processTranscriptionJobSafely(job, now),
        })),
    );

    const processedIds = settled
        .filter((result) => result.processed)
        .map((result) => result.jobId);

    summary.processed = processedIds.length;

    if (processedIds.length > 0) {
        const latestStatuses = await db
            .select({
                id: transcriptionJobs.id,
                status: transcriptionJobs.status,
            })
            .from(transcriptionJobs)
            .where(inArray(transcriptionJobs.id, processedIds));

        for (const latest of latestStatuses) {
            if (latest.status === "succeeded") {
                summary.succeeded += 1;
            } else if (latest.status === "failed") {
                summary.failed += 1;
            }
        }
    }

    return summary;
}
