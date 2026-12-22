import { summarizeSourceError } from "@/lib/data-sources/error-log";
import { env } from "@/lib/env";
import { getDataSourceSyncPublicReason } from "@/server/modules/data-sources/data-source-sync-public-errors";
import { processDueRecordingDeletions } from "@/server/modules/recordings/delete-recording";
import { processPendingSearchIndexJobs } from "@/server/modules/search";
import {
    processDueTranscriptionJobs,
    TRANSCRIPTION_JOB_POLL_MS,
} from "@/server/modules/transcription/jobs";
import { withSyncWorkerHeartbeat } from "./heartbeat";
import {
    clearInterruptedSyncs,
    getUserSyncSchedules,
    hasSyncResultProgress,
    isUserDueForSync,
    type SyncUsersResult,
    syncDueUsers,
} from "./sync-recordings";
import { upsertSyncWorkerStateForUsers } from "./worker-state";

export interface SyncWorkerStatus {
    lastRunAt: number | null;
    nextRunAt: number | null;
    polling: boolean;
    lastError: string | null;
    lastSummary: SyncUsersResult | null;
}

class SyncWorker {
    private interval: NodeJS.Timeout | null = null;
    private transcriptionInterval: NodeJS.Timeout | null = null;
    private inFlight = false;
    private transcriptionInFlight = false;
    private deletionInFlight = false;
    private queuedTrigger = false;
    private stopping = false;
    private readonly activeRuns = new Set<Promise<void>>();
    private readonly tickMs = Math.max(env.SYNC_WORKER_TICK_MS, 10000);
    private readonly transcriptionTickMs = TRANSCRIPTION_JOB_POLL_MS;
    private readonly startedAt = new Date();

    private lastRunAt: number | null = null;
    private nextRunAt: number | null = null;
    private lastError: string | null = null;
    private lastSummary: SyncUsersResult | null = null;

    start(): void {
        if (this.interval || this.transcriptionInterval) return;
        this.stopping = false;

        const runAndSchedule = (): void => {
            void this.track(this.runOnce()).finally(() => {
                this.nextRunAt = Date.now() + this.tickMs;
            });
        };

        const runTranscription = (): void => {
            void this.track(this.runTranscriptionOnce());
            // Separate from transcription, which can block for a long time.
            void this.track(this.runDeletionsOnce());
        };

        runAndSchedule();
        runTranscription();
        this.interval = setInterval(runAndSchedule, this.tickMs);
        this.transcriptionInterval = setInterval(
            runTranscription,
            this.transcriptionTickMs,
        );
        console.info(
            `[worker] sync worker started (tick=${this.tickMs}ms, transcriptionTick=${this.transcriptionTickMs}ms)`,
        );
    }

    stop(): void {
        if (this.interval) {
            clearInterval(this.interval);
            this.interval = null;
        }
        if (this.transcriptionInterval) {
            clearInterval(this.transcriptionInterval);
            this.transcriptionInterval = null;
        }
        console.info("[worker] sync worker stopped");
    }

    /**
     * Stops taking new work and waits for the runs in progress. Resolves to
     * false when they outlast the timeout.
     */
    async drain(timeoutMs: number): Promise<boolean> {
        this.stopping = true;
        this.stop();

        let timer: NodeJS.Timeout | undefined;
        const timedOut = new Promise<false>((resolve) => {
            timer = setTimeout(() => resolve(false), timeoutMs);
        });
        const finished = Promise.allSettled([...this.activeRuns]).then(
            () => true as const,
        );
        try {
            return await Promise.race([finished, timedOut]);
        } finally {
            clearTimeout(timer);
        }
    }

    async trigger(): Promise<void> {
        if (this.stopping) return;
        if (this.inFlight) {
            this.queuedTrigger = true;
            return;
        }

        await this.track(this.runOnce());
    }

    private track(run: Promise<void>): Promise<void> {
        this.activeRuns.add(run);
        return run.finally(() => this.activeRuns.delete(run));
    }

    status(): SyncWorkerStatus {
        return {
            lastRunAt: this.lastRunAt,
            nextRunAt: this.nextRunAt,
            polling: this.inFlight,
            lastError: this.lastError,
            lastSummary: this.lastSummary,
        };
    }

    private async runOnce(): Promise<void> {
        if (this.inFlight) return;

        this.inFlight = true;
        let allUserIds: string[] = [];
        try {
            const startedAt = new Date();
            const schedules = await getUserSyncSchedules();
            const externalSyncRunning = schedules.some(
                (schedule) => schedule.isRunning,
            );
            const runnableSchedules = schedules.filter(
                (schedule) => !schedule.isRunning,
            );
            const dueUserIds = runnableSchedules
                .filter((schedule) => isUserDueForSync(schedule, startedAt))
                .map((schedule) => schedule.userId);

            allUserIds = runnableSchedules.map((schedule) => schedule.userId);
            await clearInterruptedSyncs(
                schedules
                    .filter((schedule) => schedule.isRunning)
                    .map((schedule) => schedule.userId),
                startedAt,
            );

            await upsertSyncWorkerStateForUsers(allUserIds, {
                lastHeartbeatAt: startedAt,
                nextRunAt: null,
                isRunning: true,
            });

            await upsertSyncWorkerStateForUsers(dueUserIds, {
                lastStartedAt: startedAt,
                manualTriggerRequestedAt: null,
            });

            const { summary, searchSummary } = await withSyncWorkerHeartbeat(
                allUserIds,
                async () => ({
                    summary: await syncDueUsers(startedAt, runnableSchedules),
                    searchSummary: externalSyncRunning
                        ? { processed: 0, succeeded: 0, failed: 0 }
                        : await processPendingSearchIndexJobs({
                              workerStartedAt: this.startedAt,
                          }),
                }),
            );
            const blockingErrors = summary.results.flatMap(
                ({ result, userId }) =>
                    hasSyncResultProgress(result)
                        ? []
                        : result.errors.map((error) => `[${userId}] ${error}`),
            );

            this.lastSummary = summary;
            this.lastError = blockingErrors[0] ?? null;
            const finishedAt = new Date();
            const nextRunAt = new Date(finishedAt.getTime() + this.tickMs);

            await upsertSyncWorkerStateForUsers(allUserIds, {
                lastHeartbeatAt: finishedAt,
                nextRunAt,
                isRunning: false,
            });

            await Promise.all(
                summary.results.map(({ userId, result }) =>
                    upsertSyncWorkerStateForUsers([userId], {
                        lastHeartbeatAt: finishedAt,
                        lastFinishedAt: finishedAt,
                        nextRunAt,
                        manualTriggerRequestedAt: null,
                        isRunning: false,
                        lastError: hasSyncResultProgress(result)
                            ? null
                            : (result.errors[0] ?? null),
                        lastSummary: {
                            newRecordings: result.newRecordings,
                            updatedRecordings: result.updatedRecordings,
                            removedRecordings: result.removedRecordings,
                            errorCount: result.errors.length,
                        },
                    }),
                ),
            );

            console.info(
                `[worker] sync cycle done checked=${summary.checkedUsers} synced=${summary.syncedUsers} skipped=${summary.skippedUsers} errors=${summary.errors.length} searchJobs=${searchSummary.processed}/${searchSummary.succeeded}/${searchSummary.failed}`,
            );
        } catch (error) {
            this.lastError = getDataSourceSyncPublicReason(error);
            console.error(
                "[worker] sync cycle failed:",
                summarizeSourceError(error),
            );

            const finishedAt = new Date();
            const nextRunAt = new Date(finishedAt.getTime() + this.tickMs);
            await upsertSyncWorkerStateForUsers(allUserIds, {
                lastHeartbeatAt: finishedAt,
                lastFinishedAt: finishedAt,
                nextRunAt,
                isRunning: false,
                lastError: this.lastError,
            });
        } finally {
            this.lastRunAt = Date.now();
            this.nextRunAt = this.lastRunAt + this.tickMs;
            this.inFlight = false;

            if (this.queuedTrigger && !this.stopping) {
                this.queuedTrigger = false;
                void this.track(this.runOnce());
            }
        }
    }

    private async runDeletionsOnce(): Promise<void> {
        if (this.deletionInFlight) return;

        this.deletionInFlight = true;
        try {
            const summary = await processDueRecordingDeletions();
            if (summary.processed > 0) {
                console.info(
                    `[worker] deletion cleanup done finished=${summary.finished}/${summary.processed}`,
                );
            }
        } catch (error) {
            console.error("[worker] deletion cleanup failed:", error);
        } finally {
            this.deletionInFlight = false;
        }
    }

    private async runTranscriptionOnce(): Promise<void> {
        if (this.transcriptionInFlight) return;

        this.transcriptionInFlight = true;
        try {
            const summary = await processDueTranscriptionJobs();
            if (summary.processed > 0 || summary.failed > 0) {
                console.info(
                    `[worker] transcription cycle done jobs=${summary.processed}/${summary.succeeded}/${summary.failed}`,
                );
            }
        } catch (error) {
            console.error("[worker] transcription cycle failed:", error);
        } finally {
            this.transcriptionInFlight = false;
        }
    }
}

export const syncWorker = new SyncWorker();
