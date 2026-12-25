import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react", async (importActual) => ({
    ...(await importActual<typeof import("react")>()),
    ...(await import("./helpers/hook-store")).hooks.react,
    useLayoutEffect: () => undefined,
}));
const toast = vi.hoisted(() => ({
    error: vi.fn(),
    info: vi.fn(),
    success: vi.fn(),
}));
vi.mock("sonner", () => ({ toast }));
const router = vi.hoisted(() => ({ refreshBrowserRoute: vi.fn() }));
vi.mock("@/lib/platform/browser-router", () => ({
    refreshBrowserRoute: router.refreshBrowserRoute,
    useBrowserRouteController: () => ({}),
}));
vi.mock("@/components/language-provider", () => ({
    useLanguage: () => language,
}));
const language = vi.hoisted(() => ({
    language: "en" as const,
    t: (key: string) => key,
}));
vi.mock("@/components/ui/confirm-dialog", () => ({
    useConfirmDialog: () => async () => true,
}));
vi.mock("@/features/recordings/use-delete-local-recording", () => ({
    useDeleteLocalRecording: () => async () => true,
}));
const settings = vi.hoisted(() => ({
    display: {
        hasLoaded: true,
        settings: {
            itemsPerPage: 50,
            recordingListSortOrder: "newest",
            dateTimeFormat: "absolute",
        },
    },
    playback: { hasLoaded: true, settings: { autoPlayNext: false } },
}));
vi.mock("@/features/settings/display-settings-store", () => ({
    useDisplaySettingsStore: () => settings.display,
}));
vi.mock("@/features/settings/playback-settings-store", () => ({
    usePlaybackSettingsStore: () => settings.playback,
}));
const sync = vi.hoisted(() => ({
    state: null as null | Record<string, unknown>,
}));
vi.mock("@/hooks/use-auto-sync", () => ({
    useAutoSync: () => sync.state,
}));

import { DetailHeader } from "@/components/business/detail-header";
import { RenameEditor } from "@/components/business/rename-editor";
import { SourceRow } from "@/components/business/source-row";
import { EmptyState } from "@/components/ui/empty-state";
import { ActivityCenter } from "@/features/dashboard/components/activity-center";
import { DetailActions } from "@/features/dashboard/components/detail-actions";
import { LibrarySearch } from "@/features/dashboard/components/library-search";
import { RecordingList } from "@/features/dashboard/components/recording-list";
import { SourceReportView } from "@/features/dashboard/components/source-report-view";
import { TranscriptionPanel } from "@/features/dashboard/components/transcription-panel";
import { Workstation } from "@/features/dashboard/workstation";
import { RecordingPlayer } from "@/features/recordings/components/recording-player";
import { SettingsDialog } from "@/features/settings/components/settings-dialog";
import type { Recording } from "@/types/recording";
import {
    held,
    installDashboard,
    mountPage,
    recording,
} from "./helpers/dashboard-page";
import { hooks, settle } from "./helpers/hook-store";

type Server = ReturnType<typeof installDashboard>;
type Panel = {
    activeTab: string;
    supportsSpeakers?: boolean;
    turns: { text: string }[];
    transcriptError: string | null;
    isTranscriptLoading: boolean;
    retranscription: { state: string; disabled: boolean };
    onActiveTabChange: (tab: string) => void;
    onRetryTranscript: () => Promise<void>;
    recording: Recording;
};
type Actions = {
    aiRename: { open: boolean; onRun: () => void };
    menuOpen: boolean;
    onMenuOpenChange: (open: boolean) => void;
    onRename: () => void;
    renameTriggerRef: { current: unknown };
};
type Editor = {
    error: string | null;
    saving: boolean;
    value: string;
    onCancel: () => void;
    onChange: (value: string) => void;
    onSubmit: () => void;
};
type Search = {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onOpenRecording: (recordingId: string) => void;
};

const JOB_RUN = "2026-05-01T09:00:00.000Z";
const reportAnswer = {
    sourceProvider: "ticnote",
    transcriptReady: true,
    summaryReady: "failed",
    transcript: { segments: [{ startMs: 0, endMs: 5000, text: "hello" }] },
    detail: { status: "syncing" },
};

let server: Server;

function syncState(changes: Record<string, unknown> = {}) {
    return {
        autoSyncEnabled: true,
        isAutoSyncing: false,
        lastSyncTime: null,
        nextSyncTime: null,
        lastSyncResult: null,
        manualSync: vi.fn(async () => true),
        refreshStatus: vi.fn(async () => undefined),
        workerStatus: null,
        ...changes,
    };
}

/** What the list route answers: these recordings, as one page. */
function listAnswer(recordings: Recording[], extra: object = {}) {
    return Response.json({
        anchorPage: null,
        facets: null,
        pagination: { page: 1, pageSize: 50, total: recordings.length },
        recordings,
        ...extra,
    });
}

function start(url = "/dashboard") {
    server = installDashboard(url);
    server.answer(({ url }) =>
        url.startsWith("/api/recordings/activity")
            ? new Promise<Response>(() => undefined)
            : undefined,
    );
    return server;
}

async function open({
    recordings = [recording("A"), recording("B")],
    transcriptions = new Map(),
    jobs = new Map(),
    serveList = true,
}: {
    recordings?: Recording[];
    transcriptions?: Map<
        string,
        { hasTranscript?: boolean; supportsSpeakers?: boolean; text: string }
    >;
    jobs?: Map<string, { status: string; requestedAt?: string }>;
    serveList?: boolean;
} = {}) {
    if (serveList) {
        // As the route does: each row with its transcript and latest job.
        server.answer(({ url }) =>
            url.startsWith("/api/recordings/query")
                ? listAnswer(
                      recordings.map((row) => {
                          const saved = transcriptions.get(row.id);
                          return {
                              ...row,
                              transcript: saved
                                  ? {
                                        rawText: saved.text,
                                        supportsSpeakers:
                                            saved.supportsSpeakers,
                                    }
                                  : null,
                              transcriptionJob: jobs.get(row.id) ?? null,
                          };
                      }),
                  )
                : undefined,
        );
    }
    const props = {
        recordings,
        transcriptions,
        transcriptionJobs: jobs,
        pagination: { page: 1, pageSize: 50, total: recordings.length },
    };
    const page = mountPage(() => Workstation(props));
    await page.update();
    return {
        ...page,
        setProps(changes: Partial<typeof props>) {
            Object.assign(props, changes);
        },
        /** The recording the detail pane shows, or null. */
        shown() {
            return page.has(TranscriptionPanel)
                ? page.props<Panel>(TranscriptionPanel).recording.id
                : null;
        },
        listQueries: () =>
            server
                .sent("/api/recordings/query")
                .map(
                    (request) =>
                        new URL(request.url, "http://app.test").searchParams,
                ),
    };
}

const defaultDisplaySettings = settings.display.settings;

beforeEach(() => {
    hooks.reset();
    vi.clearAllMocks();
    settings.display.hasLoaded = true;
    settings.display.settings = defaultDisplaySettings;
    sync.state = syncState();
});

afterEach(() => {
    vi.unstubAllGlobals();
});

describe("a recording asked for by the address", () => {
    it("waits for the display settings before reading the list", async () => {
        start("/dashboard?recording=C");
        settings.display.hasLoaded = false;
        const page = await open();

        expect(page.listQueries()).toEqual([]);
        expect(page.shown()).toBeNull();

        settings.display.hasLoaded = true;
        await page.update();
        expect(page.listQueries()[0]?.get("anchorRecordingId")).toBe("C");
    });

    it("keeps its page while the display settings are late", async () => {
        start("/dashboard?page=2");
        settings.display.hasLoaded = false;
        // Never answered: the answer would put the page back by itself.
        server.answer(({ url }) =>
            url.startsWith("/api/recordings/query")
                ? new Promise<Response>(() => undefined)
                : undefined,
        );
        const page = await open({ serveList: false });

        settings.display = {
            hasLoaded: true,
            settings: { ...defaultDisplaySettings, itemsPerPage: 10 },
        };
        await page.update();

        expect(page.listQueries().map((query) => query.get("page"))).toEqual([
            "2",
        ]);
        expect(server.location.search).toContain("page=2");
    });

    it("stays open, not replaced by another, until the list has answered", async () => {
        start("/dashboard?recording=C");
        const answer = held();
        server.answer(({ url }) =>
            url.startsWith("/api/recordings/query")
                ? answer.promise
                : undefined,
        );
        const page = await open({ serveList: false });

        expect(page.shown()).toBeNull();
        expect(page.has(EmptyState)).toBe(true);

        // New page props do not drop what was asked for.
        page.setProps({ recordings: [recording("B"), recording("A")] });
        await page.update();
        expect(page.shown()).toBeNull();
        expect(server.location.search).toContain("recording=C");

        answer.give(listAnswer([recording("A"), recording("C")]));
        await page.update();
        expect(page.shown()).toBe("C");
        // Found: later reads no longer look for it.
        expect(page.listQueries().at(-1)?.has("anchorRecordingId")).toBe(false);
    });

    it("says nothing is selected when the library does not hold it", async () => {
        start("/dashboard?recording=gone");
        const page = await open();

        expect(page.shown()).toBeNull();
        expect(server.location.search).toContain("recording=gone");
        expect(page.props<{ title: string }>(EmptyState).title).toBe(
            "recordingDetail.emptyTitle",
        );
    });

    it("is dropped when another recording is picked", async () => {
        start("/dashboard?recording=gone");
        const page = await open();

        page.props<{ onSelect: (id: string) => void }>(RecordingList).onSelect(
            "B",
        );
        await page.update();

        expect(page.shown()).toBe("B");
        expect(server.location.search).toContain("recording=B");
        expect(page.listQueries().at(-1)?.has("anchorRecordingId")).toBe(false);
    });

    it("is not shown from older rows while the list loads or has failed", async () => {
        start("/dashboard?recording=A");
        const answer = held();
        server.answer(({ url }) =>
            url.startsWith("/api/recordings/query")
                ? answer.promise
                : undefined,
        );
        const page = await open({ serveList: false });

        // The page already holds a row for it.
        expect(page.listQueries()).toHaveLength(1);
        expect(page.shown()).toBeNull();

        answer.give(Response.json({}, { status: 500 }));
        await page.update();
        expect(page.shown()).toBeNull();
        expect(page.has(EmptyState)).toBe(true);
    });
});

describe("when the filters hide the selected recording", () => {
    it("stays with the one it fell back to", async () => {
        start();
        const page = await open({
            recordings: [
                recording("A"),
                recording("B"),
                recording("P", { sourceProvider: "plaud" }),
            ],
        });
        page.props<{ onSelect: (id: string) => void }>(RecordingList).onSelect(
            "B",
        );
        await page.update();
        // Later reads never answer: only the page's own filtering shows.
        server.answer(({ url }) =>
            url.startsWith("/api/recordings/query")
                ? new Promise<Response>(() => undefined)
                : undefined,
        );

        page.all<{ provider: string; onClick: () => void }>(SourceRow)
            .find((row) => row.provider === "plaud")
            ?.onClick();
        await page.update();
        expect(page.shown()).toBe("P");

        (
            page.find("data-favorite", "all") as { onClick: () => void }
        ).onClick();
        await page.update();
        expect(page.shown()).toBe("P");
    });
});

describe("renaming the open recording", () => {
    async function edit() {
        start();
        const page = await open();
        const focus = vi.fn();
        const actions = page.props<Actions>(DetailActions);
        actions.renameTriggerRef.current = { focus };
        actions.onRename();
        await page.update();
        const editor = () => page.props<Editor>(RenameEditor);
        const submit = async (value: string) => {
            editor().onChange(value);
            page.render();
            editor().onSubmit();
            await page.update();
            server.runFrames();
        };
        const title = () => page.props<{ title: string }>(DetailHeader).title;
        return { ...page, editor, submit, focus, title };
    }

    it.each([
        [
            "the server refuses",
            () => Response.json({ error: "raw" }, { status: 500 }),
        ],
        ["the request is lost", () => Promise.reject(new Error("offline"))],
    ])("keeps the editor and the draft when %s", async (_name, answer) => {
        const page = await edit();
        server.answer(({ url }) =>
            url.endsWith("/rename") ? answer() : undefined,
        );

        await page.submit("  New title  ");

        expect(page.editor()).toMatchObject({
            error: "recordingDetail.rename.failed",
            saving: false,
            value: "  New title  ",
        });
        expect(toast.error).toHaveBeenCalledWith(
            "recordingDetail.rename.failed",
        );
        expect(page.focus).not.toHaveBeenCalled();
    });

    it("saves the trimmed title, closes and returns focus", async () => {
        const page = await edit();
        server.answer(({ url }) =>
            url.endsWith("/rename") ? Response.json({}) : undefined,
        );

        await page.submit("  New title  ");

        expect(server.sent("/api/recordings/A/rename", "PATCH")).toEqual([
            expect.objectContaining({ body: { filename: "New title" } }),
        ]);
        expect(page.has(RenameEditor)).toBe(false);
        expect(page.title()).toBe("New title");
        expect(page.focus).toHaveBeenCalledWith({ preventScroll: true });
        expect(toast.success).toHaveBeenCalledWith(
            "recordingDetail.rename.success",
        );
    });

    it.each([
        "",
        "   ",
        "Title A",
    ])("just closes for %j, without a request", async (value) => {
        const page = await edit();

        await page.submit(value);

        expect(server.sent("/rename", "PATCH")).toEqual([]);
        expect(page.has(RenameEditor)).toBe(false);
        expect(page.focus).toHaveBeenCalled();
    });

    it("does not send a second save while one is running", async () => {
        const page = await edit();
        server.answer(({ url }) =>
            url.endsWith("/rename")
                ? new Promise<Response>(() => undefined)
                : undefined,
        );
        await page.submit("New title");

        expect(page.editor().saving).toBe(true);
        page.editor().onSubmit();
        await page.update();
        expect(server.sent("/rename", "PATCH")).toHaveLength(1);
    });

    it("starts over when another recording takes its place", async () => {
        const page = await edit();
        await page.submit("New title");
        expect(page.editor().error).not.toBeNull();

        page.setProps({ recordings: [recording("B")] });
        await page.update();

        expect(page.editor()).toMatchObject({
            error: null,
            value: "Title B",
        });
    });

    it("forgets the error and the draft on cancel", async () => {
        const page = await edit();
        await page.submit("New title");
        expect(page.editor().error).not.toBeNull();

        page.editor().onCancel();
        await page.update();
        server.runFrames();

        expect(page.has(RenameEditor)).toBe(false);
        expect(page.title()).toBe("Title A");
        expect(page.focus).toHaveBeenCalled();
    });
});

describe("the other overlays", () => {
    type Page = Awaited<ReturnType<typeof open>>;
    const overlays: Array<
        [string, (page: Page) => void, (page: Page) => boolean]
    > = [
        [
            "the notices",
            (page) =>
                page.props<{ onToggle: () => void }>(ActivityCenter).onToggle(),
            (page) => page.props<{ open: boolean }>(ActivityCenter).open,
        ],
        [
            "the more menu",
            (page) => page.props<Actions>(DetailActions).onMenuOpenChange(true),
            (page) => page.props<Actions>(DetailActions).menuOpen,
        ],
        [
            "the tag manager",
            (page) =>
                page
                    .props<{ onToggleTagManager: () => void }>(RecordingPlayer)
                    .onToggleTagManager(),
            (page) =>
                page.props<{ isTagManagerOpen: boolean }>(RecordingPlayer)
                    .isTagManagerOpen,
        ],
        [
            "the title preview",
            (page) => page.props<Actions>(DetailActions).aiRename.onRun(),
            (page) => page.props<Actions>(DetailActions).aiRename.open,
        ],
    ];

    it.each(
        overlays,
    )("closes %s when the search opens", async (_name, show, isOpen) => {
        start();
        const page = await open();
        expect(page.props<Search>(LibrarySearch).open).toBe(false);
        show(page);
        await page.update();
        expect(isOpen(page)).toBe(true);

        page.props<Search>(LibrarySearch).onOpenChange(true);
        await page.update();

        expect(page.props<Search>(LibrarySearch).open).toBe(true);
        expect(isOpen(page)).toBe(false);
    });

    it("locates a recording picked in the search results", async () => {
        start();
        const page = await open();

        page.props<Search>(LibrarySearch).onOpenRecording("far");
        await page.update();

        expect(
            page
                .listQueries()
                .some((query) => query.get("anchorRecordingId") === "far"),
        ).toBe(true);
    });
});

describe("the transcript of the open recording", () => {
    const lazy = () =>
        new Map([["A", { hasTranscript: true, text: "saved text" }]]);
    const detail = {
        transcription: {
            text: "saved text",
            segments: [{ text: "first turn", speakerLabel: "S0" }],
        },
    };

    it("mounts the panel on the transcript tab and switches tabs", async () => {
        start();
        const page = await open();

        expect(page.props<Panel>(TranscriptionPanel).activeTab).toBe(
            "transcript",
        );
        page.props<Panel>(TranscriptionPanel).onActiveTabChange("speakers");
        page.render();
        expect(page.props<Panel>(TranscriptionPanel).activeTab).toBe(
            "speakers",
        );
    });

    it("resets the active tab from speakers to transcript when switching to a vstream recording", async () => {
        start();
        const page = await open({
            recordings: [recording("A"), recording("B")],
            transcriptions: new Map([
                [
                    "A",
                    {
                        hasTranscript: true,
                        supportsSpeakers: true,
                        text: "VoScript transcript",
                    },
                ],
                [
                    "B",
                    {
                        hasTranscript: true,
                        supportsSpeakers: false,
                        text: "vstream transcript",
                    },
                ],
            ]),
        });

        expect(page.props<Panel>(TranscriptionPanel).supportsSpeakers).toBe(
            true,
        );
        page.props<Panel>(TranscriptionPanel).onActiveTabChange("speakers");
        page.render();
        expect(page.props<Panel>(TranscriptionPanel).activeTab).toBe(
            "speakers",
        );

        page.props<{ onSelect: (id: string) => void }>(RecordingList).onSelect(
            "B",
        );
        await page.update();

        expect(page.props<Panel>(TranscriptionPanel).recording?.id).toBe("B");
        expect(page.props<Panel>(TranscriptionPanel).supportsSpeakers).toBe(
            false,
        );
        expect(page.props<Panel>(TranscriptionPanel).activeTab).toBe(
            "transcript",
        );
    });

    it("reads the segments once, however often it is asked meanwhile", async () => {
        start();
        const answer = held();
        server.answer(({ url }) =>
            url === "/api/recordings/A" ? answer.promise : undefined,
        );
        const page = await open({ transcriptions: lazy() });
        const panel = () => page.props<Panel>(TranscriptionPanel);
        expect(panel().isTranscriptLoading).toBe(true);

        void panel().onRetryTranscript();
        await page.update();
        expect(
            server.requests.filter(({ url }) => url === "/api/recordings/A"),
        ).toHaveLength(1);

        answer.give(Response.json(detail));
        await page.update();
        expect(panel().isTranscriptLoading).toBe(false);
        expect(panel().turns.map((turn) => turn.text)).toEqual(["first turn"]);
    });

    it("keeps the same turns when the same answer comes again", async () => {
        start();
        server.answer(({ url }) =>
            url === "/api/recordings/A" ? Response.json(detail) : undefined,
        );
        const page = await open({ transcriptions: lazy() });
        const turns = page.props<Panel>(TranscriptionPanel).turns;

        await page.props<Panel>(TranscriptionPanel).onRetryTranscript();
        await page.update();

        expect(page.props<Panel>(TranscriptionPanel).turns).toBe(turns);
    });

    it("counts segments without a whole text as a transcript", async () => {
        start();
        server.answer(({ url }) =>
            url === "/api/recordings/A"
                ? Response.json({
                      transcription: { segments: [{ text: "only segments" }] },
                  })
                : undefined,
        );
        const page = await open();
        const status = () =>
            page.props<{
                groups: { entries: { status: { tone: string } }[] }[];
            }>(RecordingList).groups[0]?.entries[0]?.status.tone;
        expect(status()).toBe("neu");

        await page.props<Panel>(TranscriptionPanel).onRetryTranscript();
        await page.update();

        expect(status()).toBe("ok");
    });

    it("does not wipe a transcript with an answer that has none", async () => {
        start();
        server.answer(({ url }) =>
            url === "/api/recordings/A" ? Response.json({}) : undefined,
        );
        const page = await open({
            transcriptions: new Map([["A", { text: "kept" }]]),
        });

        await page.props<Panel>(TranscriptionPanel).onRetryTranscript();
        await page.update();

        expect(
            page.props<Panel>(TranscriptionPanel).turns.map((t) => t.text),
        ).toEqual(["kept"]);
    });

    it("shows the server's reason when the read fails", async () => {
        start();
        server.answer(({ url }) =>
            url === "/api/recordings/A"
                ? Response.json({ error: "no access" }, { status: 403 })
                : undefined,
        );
        const page = await open({ transcriptions: lazy() });

        expect(page.props<Panel>(TranscriptionPanel).transcriptError).toBe(
            "no access",
        );
    });
});

describe("a running transcription", () => {
    const running = () =>
        new Map([["A", { status: "processing", requestedAt: JOB_RUN }]]);

    it("is followed through the status route until it ends", async () => {
        start();
        let status = "processing";
        server.answer(({ url }) =>
            url === "/api/recordings/A/transcribe"
                ? Response.json({
                      job: { status, requestedAt: JOB_RUN },
                      transcript:
                          status === "succeeded" ? { text: "done" } : null,
                  })
                : undefined,
        );
        const jobs = running();
        const transcriptions = new Map<string, { text: string }>();
        const page = await open({ jobs, transcriptions });
        const panel = () => page.props<Panel>(TranscriptionPanel);
        expect(server.sent("/api/recordings/A/transcribe")).toHaveLength(1);
        expect(panel().retranscription.state).toBe("running");

        const reads = page.listQueries().length;
        status = "succeeded";
        jobs.set("A", { status, requestedAt: JOB_RUN });
        transcriptions.set("A", { text: "done" });
        server.runTimers();
        await page.update();

        expect(panel().retranscription.state).toBe("completed");
        expect(panel().turns.map((turn) => turn.text)).toEqual(["done"]);
        // The totals are read again in place.
        expect(page.listQueries().length).toBeGreaterThan(reads);
    });

    const unchanged = {
        status: "processing",
        requestedAt: JOB_RUN,
    };
    const rows = (page: Awaited<ReturnType<typeof open>>) =>
        page.props<{ groups: unknown }>(RecordingList).groups;

    it("leaves the rows alone when a status answer says nothing new", async () => {
        start();
        server.answer(({ url }) =>
            url === "/api/recordings/A/transcribe"
                ? Response.json({ job: unchanged, transcript: null })
                : undefined,
        );
        const page = await open({ jobs: running() });
        const before = rows(page);

        server.runTimers();
        await page.update();

        expect(server.sent("/api/recordings/A/transcribe")).toHaveLength(2);
        expect(rows(page)).toBe(before);
    });

    it("leaves the rows alone when a submission answers with the same job", async () => {
        start();
        server.answer(({ url, method }) => {
            if (url !== "/api/recordings/A/transcribe") return undefined;
            return method === "POST"
                ? Response.json({ queued: false, job: unchanged })
                : new Promise<Response>(() => undefined);
        });
        const page = await open({ jobs: running() });
        const before = rows(page);

        await page
            .props<{ retranscription: { onRetry: () => Promise<void> } }>(
                TranscriptionPanel,
            )
            .retranscription.onRetry();
        await page.update();

        expect(server.sent("/transcribe", "POST")).toHaveLength(1);
        expect(rows(page)).toBe(before);
    });

    it("is not reported as failed when only the status request fails", async () => {
        start();
        server.answer(({ url }) =>
            url === "/api/recordings/A/transcribe"
                ? Response.json({}, { status: 403 })
                : undefined,
        );
        const page = await open({ jobs: running() });

        expect(toast.error).toHaveBeenCalledWith(
            "transcription.statusUnavailable",
        );
        expect(
            page.props<Panel>(TranscriptionPanel).retranscription,
        ).toMatchObject({ state: "idle", disabled: false });
    });
});

describe("the source of the open recording", () => {
    async function openSource() {
        start();
        server.answer(({ url }) =>
            url === "/api/recordings/A/source-report"
                ? Response.json(reportAnswer)
                : undefined,
        );
        const page = await open();
        page.props<Panel>(TranscriptionPanel).onActiveTabChange("source");
        await page.update();
        return page;
    }

    it("reads it from the source report route once the tab opens", async () => {
        const page = await openSource();

        expect(server.sent("/api/recordings/A/source-report")).toHaveLength(1);
        await page.update();
        expect(server.sent("/api/recordings/A/source-report")).toHaveLength(1);
    });

    it("colours the states by what they are, not by their wording", async () => {
        const page = await openSource();

        expect(page.props<object>(SourceReportView)).toMatchObject({
            state: "loaded",
            transcriptStatus: { label: "sourceReport.generated", tone: "ok" },
            summaryStatus: { label: "sourceReport.failed", tone: "err" },
            syncStatus: { label: "sourceReport.syncing", tone: "warn" },
        });
    });
});

describe("the sources in the sidebar", () => {
    const source = (provider: string, changes: object = {}) => ({
        provider,
        connected: true,
        enabled: true,
        secretsConfigured: {},
        lastSyncError: null,
        ...changes,
    });
    const rowStatus = (
        page: Awaited<ReturnType<typeof open>>,
        provider: string,
    ) =>
        page
            .all<{ provider: string; "data-status": string }>(SourceRow)
            .find((row) => row.provider === provider)?.["data-status"];

    it("leaves working sources alone when the only failed one is paused", async () => {
        start();
        sync.state = syncState({
            workerStatus: {
                healthy: true,
                lastFinishedAt: null,
                lastSummary: { errorCount: 1 },
            },
        });
        server.answer(({ url }) =>
            url === "/api/data-sources"
                ? Response.json({
                      sources: [
                          source("ticnote"),
                          source("plaud", {
                              enabled: false,
                              secretsConfigured: { bearerToken: true },
                              lastSyncError: "sync-failed",
                          }),
                      ],
                  })
                : undefined,
        );
        const page = await open();

        expect(rowStatus(page, "plaud")).toBe("paused");
        expect(rowStatus(page, "ticnote")).toBe("connected");
    });
});

describe("settings and sync", () => {
    it("opens the data sources in the settings dialog", async () => {
        start();
        const page = await open();
        const dialog = () =>
            page.props<{ open: boolean; trigger: { props: object } }>(
                SettingsDialog,
            );
        expect(dialog().open).toBe(false);

        (dialog().trigger.props as { onClick: () => void }).onClick();
        await page.update();

        expect(dialog().open).toBe(true);
        expect(server.history.at(-1)).toBe("/dashboard#data-sources");
    });

    it("reads status and sources again before refreshing the route", async () => {
        start();
        const order: string[] = [];
        sync.state = syncState({
            manualSync: vi.fn(async () => {
                order.push("sync");
                return true;
            }),
            refreshStatus: vi.fn(async () => {
                order.push("status");
            }),
        });
        router.refreshBrowserRoute.mockImplementation(() =>
            order.push("route"),
        );
        const page = await open();
        const reads = server.sent("/api/data-sources").length;

        page.props<{ onSync: () => void }>(ActivityCenter).onSync();
        await page.update();
        await settle();

        expect(order).toEqual(["sync", "status", "route"]);
        expect(server.sent("/api/data-sources")).toHaveLength(reads + 1);
    });

    it("does not refresh the route after a sync that failed", async () => {
        start();
        sync.state = syncState({ manualSync: vi.fn(async () => false) });
        const page = await open();

        page.props<{ onSync: () => void }>(ActivityCenter).onSync();
        await page.update();

        expect(router.refreshBrowserRoute).not.toHaveBeenCalled();
    });
});

describe("what no part of the dashboard page does", () => {
    const root = path.join(process.cwd(), "src/features/dashboard");
    const files = readdirSync(root, { recursive: true, encoding: "utf8" })
        .filter((file) => /\.tsx?$/.test(file))
        .map((file) => readFileSync(path.join(root, file), "utf8"));

    it.each([
        [
            "writes state onto document.body",
            /\bdocument\.body\.(?:classList|dataset)/,
        ],
        [
            "brings back the retired overlays or styles",
            /<ActivityOverlay[\s/>]|<TopbarOverlayPortal[\s/>]|uikit-|glass-surface|glass-control/,
        ],
        ["branches on one provider", /sourceProvider === "plaud"/],
    ])("never %s", (_rule, pattern) => {
        expect(files.length).toBeGreaterThan(20);
        expect(files.filter((source) => pattern.test(source))).toEqual([]);
    });
});
