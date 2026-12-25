import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react", async (importActual) => ({
    ...(await importActual<typeof import("react")>()),
    ...(await import("./helpers/hook-store")).hooks.react,
}));

import {
    ACTIVITY_DISMISSALS_STORAGE_KEY,
    MAX_PERSISTED_ACTIVITY_DISMISSALS,
    parsePersistedActivityDismissals,
    readPersistedActivityDismissals,
    serializePersistedActivityDismissals,
    writePersistedActivityDismissals,
} from "@/features/dashboard/activity-dismissals";
import {
    type ActivityItem,
    type ActivitySyncResult,
    type ActivityWorkerStatus,
    buildActivityItems,
    sourceSyncFailedActivityId,
    WORKER_UNAVAILABLE_ACTIVITY_ID,
} from "@/features/dashboard/components/activity-items";
import { useActivityDismissals } from "@/features/dashboard/use-activity-dismissals";
import { useActivityNotices } from "@/features/dashboard/use-activity-notices";
import type { PublicTranscriptionJob } from "@/lib/transcription/job-state";
import { hooks } from "./helpers/hook-store";

const RUN_1 = "2026-05-01T10:00:00.000Z";
const RUN_2 = "2026-05-01T11:00:00.000Z";
const SYNC_1 = "2026-05-01T10:05:00.000Z";
const SYNC_2 = "2026-05-01T10:35:00.000Z";

function createMemoryStorage() {
    const store = new Map<string, string>();
    return {
        store,
        storage: {
            getItem: (key: string) => store.get(key) ?? null,
            setItem: (key: string, value: string) => {
                store.set(key, value);
            },
            removeItem: (key: string) => {
                store.delete(key);
            },
        },
    };
}

function makeJob(
    status: PublicTranscriptionJob["status"],
    requestedAt = RUN_1,
    completedAt = RUN_1,
): PublicTranscriptionJob {
    return {
        status,
        remoteStatus: null,
        requestedAt,
        completedAt,
    };
}

function makeWorkerStatus(
    overrides: Partial<ActivityWorkerStatus> = {},
): ActivityWorkerStatus {
    return {
        healthy: true,
        isRunning: false,
        lastFinishedAt: new Date(SYNC_1),
        lastHeartbeatAt: new Date(SYNC_1),
        lastStartedAt: new Date(SYNC_1),
        lastSummary: {
            errorCount: 1,
            newRecordings: 0,
            removedRecordings: 0,
            updatedRecordings: 0,
        },
        manualTriggerRequestedAt: null,
        ...overrides,
    };
}

const t = (key: string) => key;

describe("activity dismissals persistence helpers", () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it("handles SSR without window and gracefully ignores storage exceptions", () => {
        vi.stubGlobal("window", undefined);
        expect(readPersistedActivityDismissals().size).toBe(0);
        expect(() =>
            writePersistedActivityDismissals(new Map([["a", RUN_1]])),
        ).not.toThrow();

        const brokenStorage = {
            getItem: () => {
                throw new Error("SecurityError");
            },
            setItem: () => {
                throw new Error("QuotaExceededError");
            },
            removeItem: () => {
                throw new Error("SecurityError");
            },
        };
        vi.stubGlobal("window", { localStorage: brokenStorage });
        expect(readPersistedActivityDismissals().size).toBe(0);
        expect(() =>
            writePersistedActivityDismissals(new Map([["a", RUN_1]])),
        ).not.toThrow();
        expect(() => writePersistedActivityDismissals(new Map())).not.toThrow();
    });

    it("ignores corrupt JSON, non-object payloads, and malformed entries", () => {
        for (const raw of [
            null,
            "",
            "{bad json",
            "null",
            "42",
            '"text"',
            '["a","b"]',
            "true",
        ]) {
            expect(parsePersistedActivityDismissals(raw).size).toBe(0);
        }

        const parsed = parsePersistedActivityDismissals(
            JSON.stringify({
                "": "ignored-empty-key",
                "   ": "ignored-blank-key",
                "valid-with-fp": RUN_1,
                "valid-null": null,
                "bad-number": 123,
                "bad-object": { a: 1 },
                "bad-array": ["x"],
                "bad-bool": true,
            }),
        );
        expect([...parsed.entries()]).toEqual([
            ["valid-with-fp", RUN_1],
            ["valid-null", undefined],
        ]);
    });

    it("enforces MAX_PERSISTED_ACTIVITY_DISMISSALS by keeping the newest entries", () => {
        const total = MAX_PERSISTED_ACTIVITY_DISMISSALS + 40;
        const entries = new Map<string, string | undefined>();
        for (let index = 0; index < total; index += 1) {
            entries.set(`transcription-failed-rec-${index}`, RUN_1);
        }

        const serialized = serializePersistedActivityDismissals(entries);
        const restored = parsePersistedActivityDismissals(serialized);

        expect(restored.size).toBe(MAX_PERSISTED_ACTIVITY_DISMISSALS);
        expect(restored.has("transcription-failed-rec-0")).toBe(false);
        expect(restored.has("transcription-failed-rec-39")).toBe(false);
        expect(restored.has("transcription-failed-rec-40")).toBe(true);
        expect(restored.has(`transcription-failed-rec-${total - 1}`)).toBe(
            true,
        );
    });

    it("serializes prototype-like keys without mutating Object.prototype", () => {
        const serialized = serializePersistedActivityDismissals(
            new Map([
                ["__proto__", RUN_1],
                ["constructor", SYNC_1],
            ]),
        );
        expect(serialized).toContain('"__proto__"');
        expect(serialized).toContain('"constructor"');
        expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    });
});

describe("useActivityDismissals persistence and re-notification", () => {
    let mem: ReturnType<typeof createMemoryStorage>;

    beforeEach(() => {
        hooks.reset();
        mem = createMemoryStorage();
        vi.stubGlobal("window", {
            clearInterval: () => undefined,
            localStorage: mem.storage,
            setInterval: () => 0,
        });
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it("persists dismissed transcription, sync, and worker notices across restart", () => {
        let jobs = new Map<string, PublicTranscriptionJob>([
            ["rec-1", makeJob("failed", RUN_1)],
        ]);
        let workerStatus = makeWorkerStatus({
            healthy: false,
            lastFinishedAt: new Date(SYNC_1),
            lastHeartbeatAt: new Date(SYNC_1),
        });
        let failedSources = [
            {
                finishedAt: SYNC_1,
                name: "Plaud",
                permissionDenied: false,
                provider: "plaud",
            },
        ];

        const buildItems = () =>
            buildActivityItems({
                failedSources,
                isAutoSyncing: false,
                lastSyncResult: null,
                liveJobs: jobs,
                recordingNameById: new Map([["rec-1", "Weekly sync"]]),
                resolvedRecordingIds: new Set(),
                t,
                workerStatus,
            });

        const renderHook = () => {
            const items = buildItems();
            return hooks.render(() =>
                useActivityDismissals({
                    isSyncing: false,
                    items,
                    jobs,
                    workerHealthy: workerStatus.healthy,
                }),
            );
        };

        // Initial mount + hydrate
        renderHook();
        const initialItems = buildItems();
        for (const item of initialItems) {
            renderHook().dismissActivityItem(item);
        }
        // Flush persistence effect
        renderHook();

        expect(mem.store.has(ACTIVITY_DISMISSALS_STORAGE_KEY)).toBe(true);
        const visibleBeforeRestart = buildItems().filter(
            (item) => !renderHook().dismissedActivityIds.has(item.id),
        );
        expect(visibleBeforeRestart).toEqual([]);

        // Simulate client restart / full remount with the same localStorage
        hooks.reset();
        renderHook();
        renderHook();

        const visibleAfterRestart = buildItems().filter(
            (item) => !renderHook().dismissedActivityIds.has(item.id),
        );
        expect(visibleAfterRestart).toEqual([]);

        // Keep references used so biome is happy
        jobs = new Map(jobs);
        workerStatus = { ...workerStatus };
        failedSources = [...failedSources];
    });

    it("re-notifies when the same recording fails again in a new transcription run", () => {
        let jobs = new Map<string, PublicTranscriptionJob>([
            ["rec-1", makeJob("failed", RUN_1, RUN_1)],
        ]);

        const buildItems = () =>
            buildActivityItems({
                failedSources: [],
                isAutoSyncing: false,
                lastSyncResult: null,
                liveJobs: jobs,
                recordingNameById: new Map([["rec-1", "Weekly sync"]]),
                resolvedRecordingIds: new Set(),
                t,
                workerStatus: null,
            });

        const renderHook = () => {
            const items = buildItems();
            return hooks.render(() =>
                useActivityDismissals({
                    isSyncing: false,
                    items,
                    jobs,
                    workerHealthy: true,
                }),
            );
        };

        renderHook();
        const failedItem = buildItems()[0] as ActivityItem;
        expect(failedItem.id).toBe("transcription-failed-rec-1");
        renderHook().dismissActivityItem(failedItem);
        renderHook();

        // Restart with same failed run -> stays dismissed
        hooks.reset();
        renderHook();
        renderHook();
        expect(
            renderHook().dismissedActivityIds.has("transcription-failed-rec-1"),
        ).toBe(true);

        // Same recording fails again in a newer run -> re-notifies and clears storage
        jobs = new Map<string, PublicTranscriptionJob>([
            ["rec-1", makeJob("failed", RUN_2, RUN_2)],
        ]);
        renderHook();
        renderHook();

        expect(
            renderHook().dismissedActivityIds.has("transcription-failed-rec-1"),
        ).toBe(false);
        const persisted = parsePersistedActivityDismissals(
            mem.store.get(ACTIVITY_DISMISSALS_STORAGE_KEY) ?? null,
        );
        expect(persisted.has("transcription-failed-rec-1")).toBe(false);
    });

    it("re-notifies on a new source sync failure or new sync summary round", () => {
        let workerStatus = makeWorkerStatus({
            healthy: true,
            lastFinishedAt: new Date(SYNC_1),
            lastSummary: {
                errorCount: 1,
                newRecordings: 0,
                removedRecordings: 0,
                updatedRecordings: 0,
            },
        });
        let failedSources = [
            {
                finishedAt: SYNC_1,
                name: "Plaud",
                permissionDenied: false,
                provider: "plaud",
            },
        ];
        let lastSyncResult: ActivitySyncResult | null = {
            error: "Network error",
            finishedAt: new Date(SYNC_1),
            success: false,
        };

        const buildItems = () =>
            buildActivityItems({
                failedSources,
                isAutoSyncing: false,
                lastSyncResult,
                liveJobs: new Map(),
                recordingNameById: new Map(),
                resolvedRecordingIds: new Set(),
                t,
                workerStatus,
            });

        const renderHook = () => {
            const items = buildItems();
            return hooks.render(() =>
                useActivityDismissals({
                    isSyncing: false,
                    items,
                    jobs: new Map(),
                    workerHealthy: workerStatus.healthy,
                }),
            );
        };

        renderHook();
        for (const item of buildItems()) {
            renderHook().dismissActivityItem(item);
        }
        renderHook();

        // Restart with same sync round -> still dismissed
        hooks.reset();
        renderHook();
        renderHook();
        expect(
            renderHook().dismissedActivityIds.has(
                sourceSyncFailedActivityId("plaud"),
            ),
        ).toBe(true);
        expect(renderHook().dismissedActivityIds.has("source-sync-error")).toBe(
            true,
        );

        // Next sync round fails again at SYNC_2 -> re-notifies both!
        workerStatus = makeWorkerStatus({
            healthy: true,
            lastFinishedAt: new Date(SYNC_2),
            lastSummary: {
                errorCount: 1,
                newRecordings: 0,
                removedRecordings: 0,
                updatedRecordings: 0,
            },
        });
        failedSources = [
            {
                finishedAt: SYNC_2,
                name: "Plaud",
                permissionDenied: false,
                provider: "plaud",
            },
        ];
        lastSyncResult = {
            error: "Network error",
            finishedAt: new Date(SYNC_2),
            success: false,
        };
        renderHook();
        renderHook();

        expect(
            renderHook().dismissedActivityIds.has(
                sourceSyncFailedActivityId("plaud"),
            ),
        ).toBe(false);
        expect(renderHook().dismissedActivityIds.has("source-sync-error")).toBe(
            false,
        );
    });

    it("keeps worker-down dismissed across restart until worker recovers or has a newer outage", () => {
        let workerStatus = makeWorkerStatus({
            healthy: false,
            lastHeartbeatAt: new Date(SYNC_1),
            lastSummary: null,
        });

        const buildItems = () =>
            buildActivityItems({
                failedSources: [],
                isAutoSyncing: false,
                lastSyncResult: null,
                liveJobs: new Map(),
                recordingNameById: new Map(),
                resolvedRecordingIds: new Set(),
                t,
                workerStatus,
            });

        const renderHook = () => {
            const items = buildItems();
            return hooks.render(() =>
                useActivityDismissals({
                    isSyncing: false,
                    items,
                    jobs: new Map(),
                    workerHealthy: workerStatus.healthy,
                }),
            );
        };

        renderHook();
        const workerDown = buildItems().find(
            (item) => item.id === WORKER_UNAVAILABLE_ACTIVITY_ID,
        );
        expect(workerDown).toBeDefined();
        renderHook().dismissActivityItem(workerDown as ActivityItem);
        renderHook();

        // Restart while still down -> stays dismissed
        hooks.reset();
        renderHook();
        renderHook();
        expect(
            renderHook().dismissedActivityIds.has(
                WORKER_UNAVAILABLE_ACTIVITY_ID,
            ),
        ).toBe(true);

        // Worker recovers -> dismissal expires
        workerStatus = makeWorkerStatus({
            healthy: true,
            lastHeartbeatAt: new Date(SYNC_2),
            lastSummary: null,
        });
        renderHook();
        renderHook();
        expect(
            renderHook().dismissedActivityIds.has(
                WORKER_UNAVAILABLE_ACTIVITY_ID,
            ),
        ).toBe(false);

        // Worker goes down again -> re-notifies
        workerStatus = makeWorkerStatus({
            healthy: false,
            lastHeartbeatAt: new Date(SYNC_2),
            lastSummary: null,
        });
        renderHook();
        expect(
            renderHook().dismissedActivityIds.has(
                WORKER_UNAVAILABLE_ACTIVITY_ID,
            ),
        ).toBe(false);
    });

    it("keeps sync summary dismissed across cold-start null->SYNC_1 and re-notifies on SYNC_2", () => {
        let workerStatus: ActivityWorkerStatus | null = makeWorkerStatus({
            healthy: true,
            lastFinishedAt: new Date(SYNC_1),
            lastSummary: {
                errorCount: 0,
                newRecordings: 2,
                removedRecordings: 0,
                updatedRecordings: 0,
            },
        });

        const buildItems = () =>
            buildActivityItems({
                failedSources: [],
                isAutoSyncing: false,
                lastSyncResult: null,
                liveJobs: new Map(),
                recordingNameById: new Map(),
                resolvedRecordingIds: new Set(),
                t,
                workerStatus,
            });

        const renderHook = () => {
            const items = buildItems();
            return hooks.render(() =>
                useActivityDismissals({
                    isSyncing: false,
                    items,
                    jobs: new Map(),
                    workerHealthy: workerStatus?.healthy === true,
                }),
            );
        };

        renderHook();
        const summary = buildItems().find(
            (item) => item.id === "source-sync-summary",
        );
        expect(summary).toBeDefined();
        renderHook().dismissActivityItem(summary as ActivityItem);
        renderHook();

        // Simulate cold start: workerStatus is null first, then loads SYNC_1
        hooks.reset();
        workerStatus = null;
        renderHook();
        renderHook();

        workerStatus = makeWorkerStatus({
            healthy: true,
            lastFinishedAt: new Date(SYNC_1),
            lastSummary: {
                errorCount: 0,
                newRecordings: 2,
                removedRecordings: 0,
                updatedRecordings: 0,
            },
        });
        renderHook();
        renderHook();
        expect(
            renderHook().dismissedActivityIds.has("source-sync-summary"),
        ).toBe(true);

        // Newer sync round finishes at SYNC_2 -> re-notifies!
        workerStatus = makeWorkerStatus({
            healthy: true,
            lastFinishedAt: new Date(SYNC_2),
            lastSummary: {
                errorCount: 0,
                newRecordings: 1,
                removedRecordings: 0,
                updatedRecordings: 0,
            },
        });
        renderHook();
        renderHook();
        expect(
            renderHook().dismissedActivityIds.has("source-sync-summary"),
        ).toBe(false);
    });

    it("expires worker-unavailable after an offline recovery followed by a newer outage", () => {
        let workerStatus = makeWorkerStatus({
            healthy: false,
            lastHeartbeatAt: new Date(SYNC_1),
            lastSummary: null,
        });

        const buildItems = () =>
            buildActivityItems({
                failedSources: [],
                isAutoSyncing: false,
                lastSyncResult: null,
                liveJobs: new Map(),
                recordingNameById: new Map(),
                resolvedRecordingIds: new Set(),
                t,
                workerStatus,
            });

        const renderHook = () => {
            const items = buildItems();
            return hooks.render(() =>
                useActivityDismissals({
                    isSyncing: false,
                    items,
                    jobs: new Map(),
                    workerHealthy: false,
                }),
            );
        };

        renderHook();
        const workerDown = buildItems().find(
            (item) => item.id === WORKER_UNAVAILABLE_ACTIVITY_ID,
        );
        renderHook().dismissActivityItem(workerDown as ActivityItem);
        renderHook();

        // App restarts during a later outage with a newer stale heartbeat SYNC_2
        hooks.reset();
        workerStatus = makeWorkerStatus({
            healthy: false,
            lastHeartbeatAt: new Date(SYNC_2),
            lastSummary: null,
        });
        renderHook();
        renderHook();
        expect(
            renderHook().dismissedActivityIds.has(
                WORKER_UNAVAILABLE_ACTIVITY_ID,
            ),
        ).toBe(false);
    });

    it("persists dismissed transcription-resolved and source-sync-success notices and re-notifies on a newer run or sync", () => {
        let jobs = new Map<string, PublicTranscriptionJob>([
            ["rec-done", makeJob("succeeded", RUN_1, RUN_1)],
        ]);
        let lastSyncResult: ActivitySyncResult | null = {
            finishedAt: new Date(SYNC_1),
            newRecordings: 3,
            success: true,
        };

        const buildItems = () =>
            buildActivityItems({
                failedSources: [],
                isAutoSyncing: false,
                lastSyncResult,
                liveJobs: jobs,
                recordingNameById: new Map([["rec-done", "Finished note"]]),
                resolvedRecordingIds: new Set(["rec-done"]),
                t,
                workerStatus: null,
            });

        const renderHook = () => {
            const items = buildItems();
            return hooks.render(() =>
                useActivityDismissals({
                    isSyncing: false,
                    items,
                    jobs,
                    workerHealthy: true,
                }),
            );
        };

        renderHook();
        const initial = buildItems();
        expect(initial.map((item) => item.id)).toEqual([
            "source-sync-success",
            "transcription-resolved-rec-done",
        ]);
        for (const item of initial) {
            renderHook().dismissActivityItem(item);
        }
        renderHook();

        // Restart with the same succeeded run and sync result -> both stay dismissed
        hooks.reset();
        renderHook();
        renderHook();
        expect(
            renderHook().dismissedActivityIds.has(
                "transcription-resolved-rec-done",
            ),
        ).toBe(true);
        expect(
            renderHook().dismissedActivityIds.has("source-sync-success"),
        ).toBe(true);

        // Newer transcription run and newer sync success -> both re-notify
        jobs = new Map<string, PublicTranscriptionJob>([
            ["rec-done", makeJob("succeeded", RUN_2, RUN_2)],
        ]);
        lastSyncResult = {
            finishedAt: new Date(SYNC_2),
            newRecordings: 1,
            success: true,
        };
        renderHook();
        renderHook();
        expect(
            renderHook().dismissedActivityIds.has(
                "transcription-resolved-rec-done",
            ),
        ).toBe(false);
        expect(
            renderHook().dismissedActivityIds.has("source-sync-success"),
        ).toBe(false);
    });

    it("gates initial notice items and bell badge until persisted dismissals load from storage", () => {
        vi.stubGlobal("fetch", async () =>
            Response.json({ checkedAt: RUN_1, entries: [] }),
        );
        mem.store.set(
            ACTIVITY_DISMISSALS_STORAGE_KEY,
            JSON.stringify({ "transcription-failed-rec-ssr": RUN_1 }),
        );

        const liveJobs = new Map([
            ["rec-ssr", makeJob("failed", RUN_1, RUN_1)],
            ["rec-live", makeJob("failed", RUN_1, RUN_1)],
        ]);
        const renderNotices = () =>
            hooks.render(() =>
                useActivityNotices({
                    language: "zh-CN",
                    liveJobs,
                    liveRecordings: [],
                    onListBehind: vi.fn(),
                    resolvedRecordingIds: new Set(),
                    sync: {
                        buttonState: "idle",
                        dataSources: [],
                        isAutoSyncing: false,
                        lastSyncResult: null,
                        syncFinishedAt: undefined,
                        workerStatus: null,
                    },
                    t,
                }),
            );

        // First render (SSR & hydration pass) must stay empty so dismissed SSR
        // failures never flash on the bell before localStorage is read.
        const firstPass = renderNotices();
        expect(firstPass.panel.items).toEqual([]);
        expect(firstPass.panel.pendingCount).toBe(0);

        // After mount effect hydrates localStorage, only the non-dismissed notice shows.
        const hydrated = renderNotices();
        expect(hydrated.panel.items.map((item) => item.id)).toEqual([
            "transcription-failed-rec-live",
        ]);
        expect(hydrated.panel.pendingCount).toBe(1);
    });
});
