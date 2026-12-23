import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react", async (importActual) => ({
    ...(await importActual<typeof import("react")>()),
    ...(await import("./helpers/hook-store")).hooks.react,
}));
const intervals = vi.hoisted(
    () => [] as Array<{ run: () => void; delay: number }>,
);
vi.mock("@/lib/platform/browser-shell", () => ({
    startBrowserInterval: (run: () => void, delay: number) => {
        intervals.push({ run, delay });
        return intervals.length;
    },
    stopBrowserInterval: () => undefined,
}));

import {
    type ActivityItem,
    buildActivityItems,
    countPendingActivityItems,
    getExpiredActivityDismissals,
} from "@/features/dashboard/components/activity-items";
import {
    activityRefreshKey,
    findRunsTheListMissed,
    mergeActivityJobs,
} from "@/features/dashboard/transcription-activity";
import { useActivityDismissals } from "@/features/dashboard/use-activity-dismissals";
import {
    ACTIVE_ACTIVITY_POLL_MS,
    IDLE_ACTIVITY_POLL_MS,
    MAX_LIST_RELOADS_PER_RUN,
    useTranscriptionActivity,
} from "@/features/dashboard/use-transcription-activity";
import type {
    PublicTranscriptionJob,
    TranscriptionActivityEntry,
} from "@/lib/transcription/job-state";
import { getTranscriptionActivity } from "@/services/transcription";
import { hooks, settle } from "./helpers/hook-store";

const RUN_1 = "2026-05-01T10:00:00.000Z";
const RUN_2 = "2026-05-01T11:00:00.000Z";
const OPENED = "2026-05-01T12:00:00.000Z";

function job(
    status: PublicTranscriptionJob["status"],
    requestedAt = RUN_1,
    completedAt?: string,
): PublicTranscriptionJob {
    return {
        status,
        remoteStatus: null,
        requestedAt,
        ...(completedAt ? { completedAt } : {}),
    };
}

function entry(
    recordingId: string,
    entryJob: PublicTranscriptionJob,
    title = `Title ${recordingId}`,
): TranscriptionActivityEntry {
    return { recordingId, title, canRetranscribe: true, job: entryJob };
}

const byId = (...entries: TranscriptionActivityEntry[]) =>
    new Map(entries.map((item) => [item.recordingId, item]));
const jobsOf = (...jobs: Array<[string, PublicTranscriptionJob]>) =>
    new Map(jobs);
const listed = (id: string, filename = `Title ${id}`) => ({
    id,
    filename,
    audioUrl: `/api/recordings/${id}/audio`,
});
const t = (key: string) => key;

describe("merging all recordings with the current list page", () => {
    const merge = (
        input: Partial<Parameters<typeof mergeActivityJobs>[0]> = {},
    ) =>
        mergeActivityJobs({
            entries: new Map(),
            liveJobs: new Map(),
            liveRecordings: [],
            resolvedRecordingIds: new Set(),
            ...input,
        });

    it("puts recordings of other pages into the notices and the bell count", () => {
        const merged = merge({
            entries: byId(
                entry("page-2-failed", job("failed")),
                entry("page-2-running", job("processing", RUN_2)),
                entry("page-3-done", job("succeeded", RUN_1, OPENED)),
            ),
        });
        const items = buildActivityItems({
            failedSources: [],
            isAutoSyncing: false,
            lastSyncResult: null,
            workerStatus: null,
            liveJobs: merged.jobs,
            resolvedRecordingIds: merged.resolvedRecordingIds,
            recordingNameById: merged.recordingNameById,
            t,
        });

        expect(items.map((item) => item.id)).toEqual([
            "transcription-active-page-2-running",
            "transcription-failed-page-2-failed",
            "transcription-resolved-page-3-done",
        ]);
        expect(items[0]?.title).toBe("Title page-2-running");
        // A finished run does not count on the bell.
        expect(countPendingActivityItems(items)).toBe(2);
    });

    it("lets the list speak for its run, so both name the same state", () => {
        const merged = merge({
            entries: byId(
                entry("just-finished", job("processing")),
                entry("still-listed-as-running", job("succeeded", RUN_1)),
                entry("just-retried", job("failed", RUN_1)),
            ),
            liveJobs: jobsOf(
                ["just-finished", job("failed")],
                ["still-listed-as-running", job("processing")],
                ["just-retried", job("pending", RUN_2)],
                ["just-started", job("pending", RUN_2)],
            ),
        });

        expect(merged.jobs.get("just-finished")?.status).toBe("failed");
        expect(merged.jobs.get("still-listed-as-running")?.status).toBe(
            "processing",
        );
        expect(merged.jobs.get("just-retried")?.status).toBe("pending");
        expect(merged.jobs.get("just-started")?.status).toBe("pending");
    });

    it("takes a later run the list has not heard of, and the list's newer title", () => {
        const merged = merge({
            entries: byId(entry("rec", job("processing", RUN_2), "Old title")),
            liveJobs: jobsOf(["rec", job("failed", RUN_1)]),
            liveRecordings: [listed("rec", "New title")],
        });

        expect(merged.jobs.get("rec")?.status).toBe("processing");
        expect(merged.recordingNameById.get("rec")).toBe("New title");
    });
});

describe("noticing that the two sides differ", () => {
    const key = (
        input: Partial<Parameters<typeof activityRefreshKey>[0]> = {},
    ) =>
        activityRefreshKey({
            completedSince: OPENED,
            entries: new Map(),
            liveJobs: new Map(),
            liveRecordings: [],
            ...input,
        });

    it("asks again only when the list knows something newer", () => {
        expect(
            key({
                entries: byId(entry("rec", job("processing"))),
                liveJobs: jobsOf(["rec", job("processing")]),
                liveRecordings: [listed("rec")],
            }),
        ).toBe("");
        // A run that ended before the page was opened is never answered.
        expect(
            key({
                liveJobs: jobsOf(["old", job("succeeded", RUN_1, RUN_2)]),
            }),
        ).toBe("");
        for (const liveJobs of [
            jobsOf(["rec", job("pending", RUN_2)]),
            jobsOf(["rec", job("failed", RUN_1)]),
            jobsOf(["new", job("pending")]),
        ]) {
            expect(
                key({
                    entries: byId(entry("rec", job("processing"))),
                    liveJobs,
                }),
            ).not.toBe("");
        }
        expect(
            key({
                entries: byId(entry("rec", job("failed"))),
                liveRecordings: [listed("rec", "Renamed")],
            }),
        ).toBe("rec:Renamed");
    });

    it("reloads the list once for a run it has never shown", () => {
        const missed = (liveJobs = jobsOf(), shownRuns = new Set<string>()) =>
            findRunsTheListMissed({
                entries: byId(entry("rec", job("pending", RUN_2))),
                liveJobs,
                liveRecordings: [listed("rec"), listed("quiet")],
                shownRuns,
            });

        expect(missed()).toEqual([`rec@${RUN_2}`]);
        expect(missed(jobsOf(["rec", job("failed", RUN_1)]))).toEqual([
            `rec@${RUN_2}`,
        ]);
        // Its own status poll follows a running job; a shown run is done with.
        expect(missed(jobsOf(["rec", job("processing", RUN_1)]))).toEqual([]);
        expect(missed(jobsOf(), new Set([`rec@${RUN_2}`]))).toEqual([]);
    });
});

describe("dismissed transcription notices", () => {
    const failed = "transcription-failed-rec";
    const active = "transcription-active-rec";
    const expired = (
        dismissed: string,
        current: PublicTranscriptionJob,
        run = RUN_1,
    ) =>
        getExpiredActivityDismissals(new Set([dismissed]), {
            isSyncing: false,
            workerHealthy: false,
            liveJobs: jobsOf(["rec", current]),
            dismissedRuns: new Map([[dismissed, run]]),
        });

    it("stay dismissed for their run, also while an older snapshot passes by", () => {
        expect(expired(failed, job("failed"))).toEqual([]);
        expect(expired(failed, job("processing"))).toEqual([]);
        expect(expired(failed, job("processing"), RUN_2)).toEqual([]);
        expect(expired(active, job("processing"))).toEqual([]);
        expect(expired(active, job("failed"), RUN_2)).toEqual([]);
    });

    it("notify again for a later run, also one never seen running", () => {
        expect(expired(failed, job("failed", RUN_2))).toEqual([failed]);
        expect(expired(failed, job("pending", RUN_2))).toEqual([failed]);
        expect(expired(active, job("processing", RUN_2))).toEqual([active]);
        expect(expired(active, job("failed"))).toEqual([active]);
    });

    it("hides a dismissed failure until the recording fails again", () => {
        hooks.reset();
        let jobs = jobsOf(["rec", job("failed", RUN_1)]);
        const render = () =>
            hooks.render(() =>
                useActivityDismissals({
                    isSyncing: false,
                    jobs,
                    workerHealthy: true,
                }),
            );
        const item: ActivityItem = {
            id: failed,
            recordingId: "rec",
            tone: "warn",
            title: "failed",
            body: "",
        };

        render().dismissActivityItem(item);
        render();
        expect(render().dismissedActivityIds.has(failed)).toBe(true);

        // Retried elsewhere and failed again between two status requests.
        jobs = jobsOf(["rec", job("failed", RUN_2)]);
        render();
        expect(render().dismissedActivityIds.has(failed)).toBe(false);
    });
});

describe("transcription activity requests", () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    const answer = (body: unknown, status = 200) => {
        const fetchMock = vi.fn(async () => Response.json(body, { status }));
        vi.stubGlobal("fetch", fetchMock);
        return fetchMock;
    };

    it("carries the time and keeps only complete entries", async () => {
        const fetchMock = answer({
            checkedAt: OPENED,
            entries: [
                { ...entry("ok", job("failed")), transcript: "private" },
                { recordingId: "no-job", title: "x" },
                null,
            ],
        });

        await expect(getTranscriptionActivity(OPENED)).resolves.toEqual({
            checkedAt: OPENED,
            entries: [entry("ok", job("failed"))],
        });
        expect(fetchMock).toHaveBeenCalledWith(
            `/api/recordings/activity?completedSince=${encodeURIComponent(OPENED)}`,
            expect.objectContaining({ cache: "no-store" }),
        );
    });

    it("throws for a refused or unreadable answer", async () => {
        answer({ error: "no" }, 500);
        await expect(getTranscriptionActivity(null)).rejects.toThrow();
        answer({ entries: [] });
        await expect(getTranscriptionActivity(null)).rejects.toThrow();
    });
});

describe("following the activity of all recordings", () => {
    type Input = Parameters<typeof useTranscriptionActivity>[0];
    let input: Input;
    let requests: string[];
    let answers: Array<() => Promise<Response>>;
    let entries: TranscriptionActivityEntry[];
    let now: number;

    const reply = (body: TranscriptionActivityEntry[] = entries) =>
        Response.json({ checkedAt: OPENED, entries: body });
    const render = () => hooks.render(() => useTranscriptionActivity(input));
    /** Renders until requests and the effects they set off are through. */
    const update = async () => {
        for (let pass = 0; pass < 3; pass += 1) {
            render();
            await settle();
        }
        return render();
    };
    const tick = () => intervals.at(-1)?.run();

    beforeEach(() => {
        hooks.reset();
        intervals.length = 0;
        requests = [];
        answers = [];
        entries = [];
        now = 500;
        vi.spyOn(performance, "now").mockImplementation(() => now);
        vi.stubGlobal("fetch", async (url: string) => {
            requests.push(url);
            const next = answers.shift();
            return next ? next() : reply();
        });
        input = {
            lastSyncResult: null,
            liveJobs: new Map(),
            liveRecordings: [listed("page-1")],
            onListBehind: vi.fn(),
            resolvedRecordingIds: new Set(),
            syncFinishedAt: undefined,
        };
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it("asks on opening, then for what finished since the page was opened", async () => {
        // The first request fails and the next answers ten seconds in.
        answers = [() => Promise.reject(new Error("offline"))];
        await update();
        expect(requests).toEqual(["/api/recordings/activity"]);

        now += 10_000;
        tick();
        await update();
        tick();
        await update();

        expect(requests[2]).toBe(
            `/api/recordings/activity?completedSince=${encodeURIComponent("2026-05-01T11:59:50.000Z")}`,
        );
    });

    it("keeps the last answer when a request fails", async () => {
        entries = [entry("page-2", job("failed"))];
        expect((await update()).jobs.get("page-2")?.status).toBe("failed");

        answers = [async () => new Response("broken", { status: 500 })];
        tick();
        const activity = await update();

        expect(activity.jobs.get("page-2")?.status).toBe("failed");
        expect(activity.recordingNameById.get("page-2")).toBe("Title page-2");
    });

    it("ignores an answer that arrives after a newer one", async () => {
        let release: (value: Response) => void = () => undefined;
        answers = [
            () =>
                new Promise<Response>((resolve) => {
                    release = resolve;
                }),
        ];
        await update();
        entries = [entry("page-2", job("failed"))];
        tick();
        await update();

        release(reply([]));

        expect((await update()).jobs.has("page-2")).toBe(true);
    });

    it("asks often while something runs and slowly otherwise", async () => {
        await update();
        expect(intervals.at(-1)?.delay).toBe(IDLE_ACTIVITY_POLL_MS);

        entries = [entry("page-2", job("processing"))];
        tick();
        await update();
        expect(intervals.at(-1)?.delay).toBe(ACTIVE_ACTIVITY_POLL_MS);

        entries = [entry("page-2", job("succeeded", RUN_1, OPENED))];
        tick();
        const activity = await update();

        expect(intervals.at(-1)?.delay).toBe(IDLE_ACTIVITY_POLL_MS);
        // Finished between two requests: it counts as finished in this visit.
        expect(activity.resolvedRecordingIds.has("page-2")).toBe(true);
    });

    it("asks after a sync ends and after a run started from the list", async () => {
        await update();
        input = { ...input, syncFinishedAt: null };
        await update();
        const settled = requests.length;

        input = { ...input, syncFinishedAt: 1 };
        await update();
        expect(requests).toHaveLength(settled + 1);

        input = { ...input, lastSyncResult: { success: true } };
        await update();
        expect(requests).toHaveLength(settled + 2);

        input = {
            ...input,
            liveJobs: jobsOf(["page-1", job("pending", RUN_2)]),
        };
        const activity = await update();
        expect(requests).toHaveLength(settled + 3);
        expect(activity.jobs.get("page-1")?.status).toBe("pending");
    });

    it("drops a deleted recording at once, also against an answer on the way", async () => {
        entries = [entry("page-1", job("failed"))];
        await update();

        let release: (value: Response) => void = () => undefined;
        answers = [
            () =>
                new Promise<Response>((resolve) => {
                    release = resolve;
                }),
        ];
        tick();
        entries = [];
        input = { ...input, liveRecordings: [] };
        render().forget("page-1");
        release(reply([entry("page-1", job("failed"))]));

        expect((await update()).jobs.has("page-1")).toBe(false);
    });

    it("keeps what it shows while the answers stay the same", async () => {
        entries = [entry("page-2", job("processing"))];
        const first = await update();

        // Equal content, new objects, as every answer is.
        entries = [entry("page-2", job("processing"))];
        tick();
        const same = await update();
        expect(requests).toHaveLength(2);
        expect(same.jobs).toBe(first.jobs);
        expect(same.recordingNameById).toBe(first.recordingNameById);

        for (const changed of [
            [entry("page-2", job("processing"), "Renamed")],
            [entry("page-2", job("failed"), "Renamed")],
            [
                {
                    ...entry("page-2", job("failed"), "Renamed"),
                    canRetranscribe: false,
                },
            ],
            [],
        ]) {
            const before = await update();
            entries = changed;
            tick();
            expect((await update()).jobs).not.toBe(before.jobs);
        }
    });

    it("asks the list again after later answers, a limited number of times", async () => {
        entries = [entry("page-1", job("pending"))];
        await update();
        expect(input.onListBehind).toHaveBeenCalledTimes(1);

        // The list changing by itself is no reason to reload once more.
        input = { ...input, liveRecordings: [listed("page-1")] };
        await update();
        expect(input.onListBehind).toHaveBeenCalledTimes(1);

        // Each reload comes back without the run.
        for (let answer = 2; answer <= MAX_LIST_RELOADS_PER_RUN; answer += 1) {
            tick();
            await update();
            expect(input.onListBehind).toHaveBeenCalledTimes(answer);
        }
        tick();
        await update();
        tick();
        await update();
        expect(input.onListBehind).toHaveBeenCalledTimes(
            MAX_LIST_RELOADS_PER_RUN,
        );
    });

    it("stops asking once the list has the run", async () => {
        entries = [entry("page-1", job("pending"))];
        await update();

        input = { ...input, liveJobs: jobsOf(["page-1", job("pending")]) };
        await update();
        tick();
        await update();
        // Also when its status poll drops it again afterwards.
        input = { ...input, liveJobs: new Map() };
        await update();
        tick();
        await update();

        expect(input.onListBehind).toHaveBeenCalledTimes(1);
    });

    it("knows which recordings can be transcribed again on any page", async () => {
        entries = [
            entry("page-2", job("failed")),
            { ...entry("page-3", job("failed")), canRetranscribe: false },
        ];
        const activity = await update();

        expect(activity.canRetranscribe("page-1")).toBe(true);
        expect(activity.canRetranscribe("page-2")).toBe(true);
        expect(activity.canRetranscribe("page-3")).toBe(false);
        expect(activity.canRetranscribe("unknown")).toBe(false);
    });
});
