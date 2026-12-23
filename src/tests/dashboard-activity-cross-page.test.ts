import { isValidElement, type ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The real workstation, run without a DOM: its notice callbacks are pressed and
// the requests it sends are read back.
vi.mock("react", async (importActual) => ({
    ...(await importActual<typeof import("react")>()),
    ...(await import("./helpers/hook-store")).hooks.react,
    useLayoutEffect: () => undefined,
    useSyncExternalStore: (_subscribe: unknown, read: () => unknown) => read(),
}));
const toast = vi.hoisted(() => ({
    error: vi.fn(),
    info: vi.fn(),
    success: vi.fn(),
}));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/lib/platform/browser-router", () => ({
    refreshBrowserRoute: vi.fn(),
    useBrowserRouteController: () => ({}),
}));
vi.mock("@/components/language-provider", () => ({
    useLanguage: () => ({ language: "en", t: (key: string) => key }),
}));
vi.mock("@/components/ui/confirm-dialog", () => ({
    useConfirmDialog: () => async () => true,
}));
vi.mock("@/features/recordings/use-delete-local-recording", () => ({
    useDeleteLocalRecording: () => async () => true,
}));

import type { ActivityCenterProps } from "@/features/dashboard/components/activity-center";
import { ActivityCenter } from "@/features/dashboard/components/activity-center";
import { DetailActions } from "@/features/dashboard/components/detail-actions";
import { Workstation } from "@/features/dashboard/workstation";
import type { TranscriptionActivityEntry } from "@/lib/transcription/job-state";
import type { Recording } from "@/types/recording";
import { hooks, settle } from "./helpers/hook-store";

const RUN = "2026-05-01T10:00:00.000Z";

function recording(id: string): Recording {
    return {
        id,
        filename: `Title ${id}`,
        duration: 1000,
        startTime: RUN,
        filesize: 1,
        providerDeviceId: "device",
        upstreamDeleted: false,
        sourceProvider: "ticnote",
        sourceRecordingId: `source-${id}`,
        hasAudio: true,
        audioUrl: `/api/recordings/${id}/audio`,
        tags: [],
    } as Recording;
}

function failedElsewhere(canRetranscribe = true): TranscriptionActivityEntry {
    return {
        recordingId: "page-2",
        title: "Title page-2",
        canRetranscribe,
        job: {
            status: "failed",
            remoteStatus: null,
            requestedAt: RUN,
            completedAt: RUN,
            failureReason: "service-failed",
        },
    };
}

/** Every element of the tree, also those handed over as props. */
function elements(node: unknown): ReactElement<Record<string, unknown>>[] {
    if (Array.isArray(node)) return node.flatMap(elements);
    if (!isValidElement<Record<string, unknown>>(node)) return [];
    return [node, ...Object.values(node.props).flatMap(elements)];
}

let requests: Array<{ method: string; url: string }>;
let activityAnswers: boolean;
let entries: TranscriptionActivityEntry[];
let listed: { recording: Recording; transcriptionJob?: unknown };

function installBrowser() {
    const storage = new Map<string, string>();
    const location = new URL("http://app.test/dashboard");
    const target = {
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
    };
    vi.stubGlobal("window", {
        ...target,
        location,
        history: {
            state: null,
            pushState: () => undefined,
            replaceState: () => undefined,
        },
        localStorage: {
            getItem: (key: string) => storage.get(key) ?? null,
            setItem: (key: string, value: string) => storage.set(key, value),
            removeItem: (key: string) => storage.delete(key),
        },
        matchMedia: () => ({ ...target, matches: false }),
        innerWidth: 1440,
        innerHeight: 900,
        setTimeout: () => 0,
        clearTimeout: () => undefined,
        setInterval: () => 0,
        clearInterval: () => undefined,
        requestAnimationFrame: () => 0,
        cancelAnimationFrame: () => undefined,
        dispatchEvent: () => true,
    });
    vi.stubGlobal("document", {
        ...target,
        activeElement: null,
        body: { style: {} },
        documentElement: { style: {}, dataset: {} },
        querySelector: () => null,
        getElementById: () => null,
    });
}

beforeEach(() => {
    hooks.reset();
    vi.clearAllMocks();
    requests = [];
    entries = [failedElsewhere()];
    activityAnswers = true;
    listed = { recording: recording("page-1") };
    installBrowser();
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
        const method = init?.method ?? "GET";
        requests.push({ method, url });
        if (url.startsWith("/api/settings/")) return Response.json({});
        if (url.startsWith("/api/recordings/activity")) {
            // Left unanswered: only what the page already knows can change.
            if (!activityAnswers) return new Promise<Response>(() => undefined);
            return Response.json({ checkedAt: RUN, entries });
        }
        if (url.startsWith("/api/recordings/query")) {
            return Response.json({
                anchorPage: null,
                facets: null,
                pagination: { page: 1, pageSize: 50, total: 51 },
                recordings: [
                    {
                        ...listed.recording,
                        transcriptionJob: listed.transcriptionJob,
                    },
                ],
            });
        }
        if (url === "/api/recordings/page-2/transcribe" && method === "POST") {
            return Response.json({
                queued: true,
                job: {
                    status: "pending",
                    remoteStatus: null,
                    requestedAt: "2026-05-01T11:00:00.000Z",
                },
            });
        }
        return Response.json({}, { status: 503 });
    });
});

afterEach(() => {
    vi.unstubAllGlobals();
});

async function open() {
    // The page's props keep their identity between renders.
    const props = {
        recordings: [listed.recording],
        transcriptions: new Map(),
        transcriptionJobs: new Map(),
        pagination: { page: 1, pageSize: 50, total: 51 },
        user: { email: "user@example.test", name: "User" },
    };
    const render = () => hooks.render(() => Workstation(props));
    const update = async () => {
        for (let pass = 0; pass < 4; pass += 1) {
            render();
            await settle();
        }
    };
    await update();
    const panel = () => {
        const element = elements(render()).find(
            (item) => item.type === ActivityCenter,
        );
        if (!element) throw new Error("The notice panel is not rendered");
        return element.props as unknown as ActivityCenterProps;
    };
    /** Whether the open recording may be transcribed again. */
    const retranscribeBusy = () => {
        const actions = elements(render()).find(
            (item) => item.type === DetailActions,
        );
        return (actions?.props.retranscribe as { disabled: boolean } | null)
            ?.disabled;
    };
    const deleteOpenRecording = () => {
        const actions = elements(render()).find(
            (item) => item.type === DetailActions,
        );
        (actions?.props.deleteLocal as { onRun: () => void }).onRun();
    };
    return { deleteOpenRecording, panel, retranscribeBusy, update };
}

describe("notices about recordings that are not on the list page", () => {
    it("lists and counts them", async () => {
        const { panel } = await open();

        expect(panel().items).toEqual([
            expect.objectContaining({
                id: "transcription-failed-page-2",
                action: "retry-transcription",
            }),
        ]);
        expect(panel().pendingCount).toBe(1);
    });

    it("locates the recording when its notice is opened", async () => {
        const { panel, update } = await open();
        requests = [];

        panel().onOpenItem(panel().items[0]);
        await update();

        expect(
            requests.some(
                (request) =>
                    request.url.startsWith("/api/recordings/query?") &&
                    request.url.includes("anchorRecordingId=page-2"),
            ),
        ).toBe(true);
    });

    it("starts the transcription again from its notice", async () => {
        const { panel, update } = await open();

        panel().onItemAction(panel().items[0]);
        await update();

        expect(requests).toContainEqual({
            method: "POST",
            url: "/api/recordings/page-2/transcribe",
        });
        expect(toast.error).not.toHaveBeenCalledWith(
            "recordingDetail.retx.noAudio",
        );
        // The new run shows at once, although the answer still says failed.
        expect(panel().items.map((item) => item.id)).toEqual([
            "transcription-active-page-2",
        ]);
    });

    it("leaves no stale progress when the list moves on during the run", async () => {
        const { panel, retranscribeBusy, update } = await open();
        panel().onItemAction(panel().items[0]);
        await update();

        // By the time its page is shown, the run has ended.
        listed = {
            recording: recording("page-2"),
            transcriptionJob: {
                status: "succeeded",
                remoteStatus: "completed",
                requestedAt: "2026-05-01T11:00:00.000Z",
                completedAt: "2026-05-01T11:05:00.000Z",
            },
        };
        panel().onOpenItem(panel().items[0]);
        await update();

        expect(retranscribeBusy()).toBe(false);
    });

    it("drops the notice of a deleted recording without waiting for a request", async () => {
        // Gone at its source, so its local copy may be deleted.
        listed = {
            recording: { ...recording("page-1"), upstreamDeleted: true },
        };
        entries = [
            { ...failedElsewhere(), recordingId: "page-1", title: "Title" },
        ];
        const { deleteOpenRecording, panel, update } = await open();
        expect(panel().items.map((item) => item.id)).toEqual([
            "transcription-failed-page-1",
        ]);

        activityAnswers = false;
        deleteOpenRecording();
        await update();

        expect(panel().items).toEqual([]);
        expect(panel().pendingCount).toBe(0);
    });

    it("says so when the recording has no audio to transcribe", async () => {
        entries = [failedElsewhere(false)];
        const { panel, update } = await open();

        panel().onItemAction(panel().items[0]);
        await update();

        expect(requests.some((request) => request.method === "POST")).toBe(
            false,
        );
        expect(toast.error).toHaveBeenCalledWith(
            "recordingDetail.retx.noAudio",
        );
    });
});
