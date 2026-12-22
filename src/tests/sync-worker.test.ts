import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    getUserSyncSchedules: vi.fn(),
    syncDueUsers: vi.fn(),
    processDueTranscriptionJobs: vi.fn(),
    processPendingSearchIndexJobs: vi.fn(),
    upsertSyncWorkerStateForUsers: vi.fn(),
}));

vi.mock("@/server/modules/sync/sync-recordings", () => ({
    clearInterruptedSyncs: vi.fn(),
    getUserSyncSchedules: mocks.getUserSyncSchedules,
    hasSyncResultProgress: vi.fn(() => false),
    isUserDueForSync: vi.fn(() => true),
    syncDueUsers: mocks.syncDueUsers,
}));

vi.mock("@/server/modules/transcription/jobs", () => ({
    processDueTranscriptionJobs: mocks.processDueTranscriptionJobs,
    TRANSCRIPTION_JOB_POLL_MS: 5000,
}));

vi.mock("@/server/modules/recordings/delete-recording", () => ({
    processDueRecordingDeletions: vi.fn(async () => ({
        processed: 0,
        finished: 0,
    })),
}));

vi.mock("@/server/modules/search", () => ({
    processPendingSearchIndexJobs: mocks.processPendingSearchIndexJobs,
}));

vi.mock("@/server/modules/sync/worker-state", () => ({
    upsertSyncWorkerStateForUsers: mocks.upsertSyncWorkerStateForUsers,
}));

import { syncWorker } from "@/server/modules/sync/worker";

describe("sync worker", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.getUserSyncSchedules.mockResolvedValue([
            {
                userId: "user-1",
                lastSync: null,
                syncInterval: 300000,
                autoSyncEnabled: true,
                manualTriggerRequestedAt: null,
                isRunning: true,
            },
        ]);
        mocks.syncDueUsers.mockResolvedValue({
            checkedUsers: 0,
            syncedUsers: 0,
            skippedUsers: 0,
            errors: [],
            results: [],
        });
        mocks.processDueTranscriptionJobs.mockResolvedValue({
            processed: 0,
            succeeded: 0,
            failed: 0,
        });
        mocks.processPendingSearchIndexJobs.mockResolvedValue({
            processed: 0,
            succeeded: 0,
            failed: 0,
        });
        mocks.upsertSyncWorkerStateForUsers.mockResolvedValue(undefined);
    });

    it("does not process search jobs while an external provider sync is running", async () => {
        await syncWorker.trigger();

        expect(mocks.syncDueUsers).toHaveBeenCalledWith(expect.any(Date), []);
        expect(mocks.processDueTranscriptionJobs).not.toHaveBeenCalled();
        expect(mocks.processPendingSearchIndexJobs).not.toHaveBeenCalled();
    });

    describe("heartbeat", () => {
        const beatsFor = () =>
            mocks.upsertSyncWorkerStateForUsers.mock.calls.filter(
                ([, patch]) =>
                    Object.keys(patch).length === 1 && patch.lastHeartbeatAt,
            );

        beforeEach(() => {
            vi.useFakeTimers();
            mocks.getUserSyncSchedules.mockResolvedValue([
                {
                    userId: "user-1",
                    lastSync: null,
                    syncInterval: 300000,
                    autoSyncEnabled: true,
                    manualTriggerRequestedAt: null,
                    isRunning: false,
                },
            ]);
        });

        afterEach(() => {
            vi.useRealTimers();
        });

        it("stays fresh during a long sync and stops with it", async () => {
            let finishSync: (value: unknown) => void = () => {};
            mocks.syncDueUsers.mockReturnValue(
                new Promise((resolve) => {
                    finishSync = resolve;
                }),
            );

            const run = syncWorker.trigger();
            await vi.advanceTimersByTimeAsync(5 * 60_000);

            const beats = beatsFor();
            expect(beats.length).toBeGreaterThan(0);
            expect(beats.every(([userIds]) => userIds[0] === "user-1")).toBe(
                true,
            );
            const latest = beats.at(-1)?.[1].lastHeartbeatAt as Date;
            // Status and healthcheck report an outage after 60s at the earliest.
            expect(Date.now() - latest.getTime()).toBeLessThan(30_000);

            finishSync({
                checkedUsers: 1,
                syncedUsers: 0,
                skippedUsers: 1,
                errors: [],
                results: [],
            });
            await run;
            expect(
                mocks.upsertSyncWorkerStateForUsers,
            ).toHaveBeenLastCalledWith(
                ["user-1"],
                expect.objectContaining({ isRunning: false }),
            );

            const total = beatsFor().length;
            await vi.advanceTimersByTimeAsync(5 * 60_000);
            expect(beatsFor()).toHaveLength(total);
        });

        it("stops when the sync fails", async () => {
            const consoleError = vi
                .spyOn(console, "error")
                .mockImplementation(() => {});
            mocks.syncDueUsers.mockRejectedValue(new Error("sync failed"));

            await syncWorker.trigger();
            await vi.advanceTimersByTimeAsync(5 * 60_000);

            expect(beatsFor()).toHaveLength(0);
            consoleError.mockRestore();
        });

        it("does not fail the sync when a heartbeat write fails", async () => {
            const consoleError = vi
                .spyOn(console, "error")
                .mockImplementation(() => {});
            mocks.upsertSyncWorkerStateForUsers.mockImplementation(
                async (_userIds, patch) => {
                    if (Object.keys(patch).length === 1) {
                        throw new Error("database is locked");
                    }
                },
            );
            mocks.syncDueUsers.mockImplementation(async () => {
                await new Promise((resolve) => setTimeout(resolve, 40_000));
                return {
                    checkedUsers: 1,
                    syncedUsers: 1,
                    skippedUsers: 0,
                    errors: [],
                    results: [],
                };
            });

            const run = syncWorker.trigger();
            await vi.advanceTimersByTimeAsync(40_000);
            await run;

            expect(beatsFor()).toHaveLength(2);
            expect(syncWorker.status().lastError).toBeNull();
            consoleError.mockRestore();
        });
    });

    describe("drain", () => {
        const finishedSync = {
            checkedUsers: 1,
            syncedUsers: 1,
            skippedUsers: 0,
            errors: [],
            results: [],
        };

        beforeEach(() => vi.useFakeTimers());
        afterEach(() => vi.useRealTimers());

        it("waits for the sync in progress and starts nothing new", async () => {
            mocks.syncDueUsers.mockImplementation(async () => {
                await new Promise((resolve) => setTimeout(resolve, 3_000));
                return finishedSync;
            });
            syncWorker.start();
            await vi.advanceTimersByTimeAsync(0);
            // Queued behind the running sync; must not start after it.
            void syncWorker.trigger();

            const drained = syncWorker.drain(8_000);
            await vi.advanceTimersByTimeAsync(3_000);

            await expect(drained).resolves.toBe(true);
            expect(syncWorker.status().polling).toBe(false);
            await vi.advanceTimersByTimeAsync(10 * 60_000);
            await syncWorker.trigger();
            expect(mocks.syncDueUsers).toHaveBeenCalledTimes(1);
        });

        it("gives up at the time limit", async () => {
            let finish = () => {};
            mocks.syncDueUsers.mockImplementation(async () => {
                await new Promise<void>((resolve) => {
                    finish = resolve;
                });
                return finishedSync;
            });
            syncWorker.start();
            await vi.advanceTimersByTimeAsync(0);

            const drained = syncWorker.drain(8_000);
            await vi.advanceTimersByTimeAsync(8_000);
            await expect(drained).resolves.toBe(false);

            finish();
            await vi.advanceTimersByTimeAsync(0);
        });
    });

    it("runs transcription jobs on a separate worker tick", async () => {
        vi.useFakeTimers();

        try {
            syncWorker.start();
            await vi.waitFor(() => {
                expect(mocks.processDueTranscriptionJobs).toHaveBeenCalled();
            });
        } finally {
            syncWorker.stop();
            vi.useRealTimers();
        }
    });
});
