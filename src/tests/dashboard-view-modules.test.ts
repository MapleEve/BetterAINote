import { describe, expect, it, vi } from "vitest";
import { activityActions } from "@/features/dashboard/activity-actions";
import type { ActivityItem } from "@/features/dashboard/components/activity-items";
import {
    buildListEntries,
    buildListGroups,
    buildPagedRecordingMaps,
    buildTagFilterOptions,
    countSources,
    countTimeline,
    getRecordingListStatus,
    libraryTotal,
    recordingAfter,
    resolveListState,
    uniqueRecordings,
    withEmptyTagOption,
} from "@/features/dashboard/recording-list-view";
import { readResponseError } from "@/features/dashboard/response-error";
import {
    dropRetxProgress,
    getRetxStateFromActiveJob,
    type RetxState,
    resolveRetxState,
} from "@/features/dashboard/retranscription-state";
import {
    buildSourceRows,
    sourceFilterStackMessage,
    sourceFilterStackState,
} from "@/features/dashboard/source-filter-state";
import { buildSourceReportView } from "@/features/dashboard/source-report-data";
import { describeSync } from "@/features/dashboard/sync-status";
import {
    areTranscriptionsEqual,
    hasTranscriptContent,
    localTranscriptCopyStateOf,
    localTranscriptTextOf,
    mergeTranscriptionData,
    reconcileTranscriptionMaps,
    transcriptTurns,
} from "@/features/dashboard/transcript-data";
import type { Recording } from "@/types/recording";

const toast = vi.hoisted(() => ({ error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

const t = (key: string, replacements?: Record<string, string | number>) =>
    replacements ? `${key} ${JSON.stringify(replacements)}` : key;

const recording = (id: string, changes: Partial<Recording> = {}) =>
    ({
        id,
        filename: id,
        duration: 65_000,
        startTime: "2026-05-01T10:00:00.000Z",
        sourceProvider: "ticnote",
        upstreamDeleted: false,
        tags: [],
        ...changes,
    }) as Recording;

const tag = (id: string, name: string) =>
    ({ id, name, color: "blue", icon: "tag" }) as Recording["tags"][number];

describe("transcript data", () => {
    const saved = {
        hasTranscript: true,
        text: "a",
        speakerMap: { S0: "A" },
        segments: [{ text: "a", speakerLabel: "S0" }],
    };

    it("keeps the segments unless the text changed", () => {
        expect(mergeTranscriptionData(saved, { text: "a" }).segments).toBe(
            saved.segments,
        );
        expect(
            mergeTranscriptionData(saved, { text: "b" }).segments,
        ).toBeUndefined();
    });

    it("compares by content and keeps the map that did not change", () => {
        const current = new Map([["A", saved]]);
        expect(areTranscriptionsEqual(saved, structuredClone(saved))).toBe(
            true,
        );
        expect(
            reconcileTranscriptionMaps(
                current,
                new Map([["A", { hasTranscript: true, text: "a" }]]),
            ),
        ).toBe(current);
        expect(reconcileTranscriptionMaps(current, new Map()).size).toBe(0);
    });

    it("takes the turns from segments, else from the paragraphs", () => {
        expect(
            transcriptTurns({
                segments: [
                    { text: " hi ", displaySpeaker: "Ann", startMs: 1 },
                    { text: "  " },
                ],
            }),
        ).toEqual([
            { text: "hi", speakerName: "Ann", startMs: 1, endMs: undefined },
        ]);
        expect(transcriptTurns({ text: "one\n\ntwo" })).toEqual([
            { text: "one" },
            { text: "two" },
        ]);
        expect(transcriptTurns(undefined)).toEqual([]);
    });

    it("counts a whole text or any spoken segment as a transcript", () => {
        expect(hasTranscriptContent({ text: " x " })).toBe(true);
        expect(hasTranscriptContent({ segments: [{ text: "x" }] })).toBe(true);
        expect(hasTranscriptContent({ segments: [{ text: " " }] })).toBe(false);
        expect(hasTranscriptContent({ text: "  " })).toBe(false);
        expect(hasTranscriptContent(undefined)).toBe(false);
    });

    it("says what the copy button can take", () => {
        expect(localTranscriptTextOf(undefined, [{ text: "x" }])).toBe("x");
        expect(
            localTranscriptCopyStateOf({
                loading: true,
                error: null,
                text: "",
            }),
        ).toBe("loading");
        expect(
            localTranscriptCopyStateOf({
                loading: false,
                error: "e",
                text: "",
            }),
        ).toBe("error");
        expect(
            localTranscriptCopyStateOf({
                loading: false,
                error: "e",
                text: "x",
            }),
        ).toBe("ready");
        expect(
            localTranscriptCopyStateOf({
                loading: false,
                error: null,
                text: " ",
            }),
        ).toBe("missing");
    });
});

describe("retranscription state", () => {
    const base = {
        explicit: "idle" as RetxState,
        hasRecording: true,
        hasAudio: true,
        job: undefined,
        dismissed: false,
    };

    it.each([
        [{}, "idle"],
        [{ explicit: "submit-failed" }, "failed"],
        [{ explicit: "completed", hasAudio: false }, "completed"],
        [{ hasAudio: false }, "unavailable"],
        [{ hasRecording: false }, "unavailable"],
        [{ job: { status: "pending" } }, "queued"],
        [{ job: { status: "processing" }, dismissed: true }, "running"],
        [{ job: { status: "failed" } }, "failed"],
        [{ job: { status: "failed" }, dismissed: true }, "idle"],
        [{ job: { status: "succeeded" } }, "completed"],
    ] as const)("shows %j as %s", (changes, expected) => {
        expect(resolveRetxState({ ...base, ...changes })).toBe(expected);
    });

    it("drops progress but keeps outcomes", () => {
        const states = new Map<string, RetxState>([
            ["run", "running"],
            ["end", "failed"],
        ]);
        expect([...dropRetxProgress(states, "run").keys()]).toEqual(["end"]);
        expect(dropRetxProgress(states, "end")).toBe(states);
        expect(getRetxStateFromActiveJob(null)).toBeNull();
    });
});

describe("source report view", () => {
    const view = (changes: object = {}) =>
        buildSourceReportView({
            state: "loaded",
            data: {
                sourceProvider: "ticnote",
                transcriptReady: true,
                summaryReady: "processing",
                summaryMarkdown: "# Head\n- point",
                transcript: {
                    segments: [
                        {
                            speaker: "Ann",
                            startMs: 0,
                            endMs: 3_661_000,
                            text: "hi",
                        },
                    ],
                },
                detail: { status: "failed", title: "At the source" },
                sourceActions: {
                    openSource: { available: true, url: "https://x.test" },
                    repullSource: { available: true },
                },
                ...changes,
            },
            recording: recording("A"),
            language: "en",
            t,
        });

    it("describes the report and what may be done with it", () => {
        const result = view();
        expect(result).toMatchObject({
            state: "loaded",
            subState: "complete",
            openUrl: "https://x.test",
            repullAvailable: true,
            segmentCount: 1,
            summaryLines: ["Head", "point"],
            copyState: "ready",
            transcriptCopyState: "ready",
            syncStatus: { label: "sourceReport.syncFailed", tone: "err" },
            transcriptStatus: { tone: "ok" },
        });
        expect(result.segments[0]).toMatchObject({
            speaker: "Ann",
            time: "00:00 – 1:01:01",
        });
        expect(result.transcriptCopyText).toBe("0:00 - 1:01:01 · Ann\nhi");
        expect(result.copyText).toContain("At the source");
    });

    it("has nothing to copy or open before a report", () => {
        const result = buildSourceReportView({
            state: "idle",
            data: null,
            recording: null,
            language: "en",
            t,
        });
        expect(result).toMatchObject({
            state: "empty",
            copyText: "",
            openUrl: null,
            repullAvailable: false,
            subState: "both-missing",
            copyState: "loading",
        });
        expect(
            buildSourceReportView({
                state: "loaded",
                data: null,
                recording: null,
                language: "en",
                t,
            }).state,
        ).toBe("empty");
    });
});

describe("source rows", () => {
    const rows = (changes: object = {}) =>
        buildSourceRows({
            dataSources: [
                {
                    provider: "ticnote",
                    connected: true,
                    enabled: true,
                    secretsConfigured: {},
                },
                {
                    provider: "plaud",
                    connected: true,
                    enabled: true,
                    connectionStatus: "expired",
                    secretsConfigured: {},
                },
            ] as never,
            dataSourcesLoading: false,
            sourceCounts: new Map([["ticnote", 2]]),
            source: "ticnote",
            isAutoSyncing: false,
            hasSyncError: false,
            currentResultCount: 0,
            hasNarrowingFilter: false,
            settled: true,
            language: "en",
            t,
            ...changes,
        });
    const status = (list: ReturnType<typeof rows>, key: string) =>
        list.find((row) => row.key === key)?.status;

    it("derives each status and the strip of the selected one", () => {
        const list = rows();
        expect(status(list, "ticnote")).toBe("no-results");
        expect(status(list, "plaud")).toBe("expired");
        expect(status(list, "dingtalk-a1")).toBe("needs-setup");
        const selected = list.find((row) => row.key === "ticnote") ?? null;
        expect(sourceFilterStackState("ticnote", selected)).toBe("no-results");
        expect(sourceFilterStackState("all", selected)).toBe("idle");
        expect(sourceFilterStackMessage(selected, t)).toContain(
            "sourceFilterStack.noResultsMessage",
        );
        expect(sourceFilterStackMessage(null, t)).toBe("");
    });

    it("shows syncing for connected sources while a sync runs", () => {
        expect(status(rows({ isAutoSyncing: true }), "ticnote")).toBe(
            "syncing",
        );
        expect(
            status(
                rows({ dataSources: [], dataSourcesLoading: true }),
                "plaud",
            ),
        ).toBe("loading");
    });
});

describe("recording list view", () => {
    const a = recording("A", { tags: [tag("1", "beta"), tag("2", "alpha")] });
    const b = recording("B", { sourceProvider: "plaud" });

    it("counts from the server's facets, else from the page", () => {
        expect(countSources(null, [a, b]).get("plaud")).toBe(1);
        expect(libraryTotal(null, [a, b])).toBe(2);
        expect(
            libraryTotal({ sources: { plaud: 3, ticnote: 4 } } as never, []),
        ).toBe(7);
        expect(countTimeline([a, b], null).all).toBe(2);
    });

    it("lists a recording under every tag, once when counted", () => {
        const entries = buildListEntries([a, b], "tags", "all", t);
        expect(entries.map((entry) => entry.groupId)).toEqual([
            "1",
            "2",
            "untagged",
        ]);
        expect(uniqueRecordings(entries).map((row) => row.id)).toEqual([
            "A",
            "B",
        ]);
        expect(buildListEntries([a, b], "tags", "tag:2", t)).toHaveLength(1);
        expect(buildListEntries([a, b], "tags", "untagged", t)).toHaveLength(1);
    });

    it("sorts the page's tags and keeps a selected empty one", () => {
        const options = buildTagFilterOptions({
            facets: null,
            recordings: [a, b],
            selectedTagFilter: "all",
            language: "en",
            t,
        });
        expect(options.map((option) => option.value)).toEqual([
            "all",
            "tag:2",
            "tag:1",
            "untagged",
        ]);
        expect(
            withEmptyTagOption(options, "tag:9", "gone").map(
                (option) => option.value,
            ),
        ).toEqual(["all", "tag:2", "tag:1", "tag:9", "untagged"]);
        expect(withEmptyTagOption(options, "all", null)).toBe(options);
    });

    it("groups the entries and describes each row", () => {
        const groups = buildListGroups(
            buildListEntries([a, b], "tags", "all", t),
            new Map([["B", { hasTranscript: true }]]),
            new Map([["A", { status: "failed" }]]),
            "en",
            t,
        );
        expect(groups.map((group) => group.id)).toEqual(["1", "2", "untagged"]);
        expect(groups[0]?.entries[0]).toMatchObject({
            durationLabel: "01:05",
            status: { tone: "err" },
            tagOverflow: 1,
        });
        expect(groups[2]?.entries[0]?.status.tone).toBe("ok");
        expect(
            getRecordingListStatus(
                recording("C", { upstreamDeleted: true }),
                undefined,
                undefined,
                t,
            ).tone,
        ).toBe("info");
    });

    it("plays on with the next recording of the page", () => {
        expect(recordingAfter([a, b], "A")).toBe(b);
        expect(recordingAfter([a, b], "B")).toBeUndefined();
        expect(recordingAfter([a, b], "Z")).toBeUndefined();
    });

    it("maps the rows of a page", () => {
        const { transcriptions, transcriptionJobs } = buildPagedRecordingMaps([
            {
                ...a,
                transcript: { rawText: "x" },
                transcriptionJob: { status: "pending" },
            },
            b,
        ]);
        expect(transcriptions.get("A")).toMatchObject({ hasTranscript: true });
        expect([...transcriptionJobs.keys()]).toEqual(["A"]);
    });

    it.each([
        [{ loading: true }, "loading"],
        [{ failed: true }, "error"],
        [{ entryCount: 1 }, "ready"],
        [{ hasExternalFilter: true }, "no-match"],
        [{ hasSelectedTagFilter: true }, "tag-empty"],
        [{ hasTimelineFilter: true }, "timeline-empty"],
        [{ hasTagFavorite: true }, "tag-empty"],
        [{ pageRecordingCount: 2 }, "no-match"],
        [{}, "empty"],
    ])("resolves %j to %s", (changes, expected) => {
        expect(
            resolveListState({
                loading: false,
                failed: false,
                entryCount: 0,
                hasExternalFilter: false,
                hasSelectedTagFilter: false,
                hasTimelineFilter: false,
                hasTagFavorite: false,
                pageRecordingCount: 0,
                ...changes,
            }),
        ).toBe(expected);
    });
});

describe("sync description", () => {
    const describeWith = (changes: object = {}) =>
        describeSync({
            t,
            language: "en",
            isAutoSyncing: false,
            autoSyncEnabled: true,
            lastSyncTime: null,
            nextSyncTime: null,
            lastSyncResult: null,
            workerStatus: null,
            ...changes,
        });

    it.each([
        [{}, "idle", false],
        [{ lastSyncResult: { success: true } }, "success", false],
        [{ lastSyncResult: { success: false } }, "error", false],
        [
            {
                isAutoSyncing: true,
                workerStatus: { manualTriggerRequestedAt: new Date() },
            },
            "queued",
            true,
        ],
        [{ isAutoSyncing: true }, "running", true],
    ])("shows %j as %s", (changes, state, busy) => {
        expect(describeWith(changes)).toMatchObject({
            buttonState: state,
            busy,
        });
    });

    it("counts the sources that failed", () => {
        expect(
            describeWith({ workerStatus: { lastSummary: { errorCount: 2 } } }),
        ).toMatchObject({
            hasError: true,
            pillTitle: "activityOverlay.status.partialUpdateFailedTitle",
            pillDetail: 'activityOverlay.status.partialUpdateRetry {"count":2}',
        });
    });
});

describe("notice actions", () => {
    const item = (changes: object) =>
        ({ id: "n", recordingId: "A", ...changes }) as ActivityItem;
    function actions(canRetranscribe = true, queued = true) {
        const did = {
            openRecording: vi.fn(),
            locateRecording: vi.fn(),
            dismiss: vi.fn(),
            closePanel: vi.fn(),
            sync: vi.fn(async () => undefined),
            openSourceSettings: vi.fn(),
            canRetranscribe: vi.fn(() => canRetranscribe),
            markUnavailable: vi.fn(),
            retranscribe: vi.fn(async () => queued),
            setActionState: vi.fn(),
        };
        return { did, ...activityActions({ listedIds: ["A"], t, ...did }) };
    }

    it("opens a listed recording here and another one by looking for it", () => {
        const { did, open } = actions();
        open(item({ dismissOnOpen: true }));
        open(item({ recordingId: "far" }));
        open(item({ recordingId: undefined }));

        expect(did.openRecording.mock.calls).toEqual([["A"]]);
        expect(did.locateRecording.mock.calls).toEqual([["far"]]);
        expect(did.dismiss).toHaveBeenCalledOnce();
        expect(did.closePanel).toHaveBeenCalledTimes(2);
    });

    it("runs what the button of an entry says", async () => {
        const { did, run } = actions();
        await run(item({ action: "sync" }));
        await run(item({ action: "settings" }));
        await run(item({ action: "open" }));

        expect(did.sync).toHaveBeenCalledOnce();
        expect(did.openSourceSettings).toHaveBeenCalledOnce();
        expect(did.openRecording).toHaveBeenCalledOnce();
    });

    it.each([
        [true, "done"],
        [false, "error"],
    ])("shows a retry that was queued: %s", async (queued, state) => {
        const { did, run } = actions(true, queued);
        await run(item({ action: "retry-transcription" }));

        expect(did.setActionState.mock.calls).toEqual([
            ["n", "busy"],
            ["n", state],
        ]);
    });

    it("does not retry a recording without audio", async () => {
        const { did, run } = actions(false);
        await run(item({ action: "retry-transcription" }));

        expect(did.markUnavailable).toHaveBeenCalledWith("A");
        expect(toast.error).toHaveBeenCalledWith(
            "recordingDetail.retx.noAudio",
        );
        expect(did.retranscribe).not.toHaveBeenCalled();
    });
});

describe("error answers", () => {
    it.each([
        [Response.json({ error: "no access" }), "no access"],
        [Response.json({ error: "  " }), "fallback"],
        [Response.json({ error: 7 }), "fallback"],
        [new Response("<html>"), "fallback"],
    ])("reads the reason or falls back", async (response, expected) => {
        await expect(readResponseError(response, "fallback")).resolves.toBe(
            expected,
        );
    });
});
