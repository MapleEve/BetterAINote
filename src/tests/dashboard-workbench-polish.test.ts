import { readFileSync } from "node:fs";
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
const language = vi.hoisted(() => ({
    language: "zh-CN" as "zh-CN" | "en",
    t: (key: string, params?: Record<string, string | number>) =>
        translateMock(key, params),
}));
let translateMock: (
    key: string,
    params?: Record<string, string | number>,
) => string = (key) => key;

vi.mock("@/components/language-provider", () => ({
    useLanguage: () => language,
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

import { ActivityPanel } from "@/components/business/activity-panel";
import { ListTitle } from "@/components/business/list-header";
import { RenameEditor } from "@/components/business/rename-editor";
import { Sidebar } from "@/components/business/sidebar";
import { SpeakerRow } from "@/components/business/speaker-row";
import { TagSelector } from "@/components/business/tag-selector";
import { OptionList, OptionListEmpty } from "@/components/ui/option-list";
import { DetailSheet } from "@/components/ui/panel";
import { Scrim } from "@/components/ui/scrim";
import { ActivityCenter } from "@/features/dashboard/components/activity-center";
import { DetailActions } from "@/features/dashboard/components/detail-actions";
import {
    RecordingList,
    RecordingListControls,
    RecordingListPagination,
} from "@/features/dashboard/components/recording-list";
import { describeSync } from "@/features/dashboard/sync-status";
import { useDetailSheet } from "@/features/dashboard/use-detail-sheet";
import { useSidebarLayout } from "@/features/dashboard/use-sidebar-layout";
import { Workstation } from "@/features/dashboard/workstation";
import { RecordingPlayer } from "@/features/recordings/components/recording-player";
import { translate } from "@/lib/i18n";
import { getTranscriptionJobStateLabelKey } from "@/lib/transcription/job-display";
import type { Recording } from "@/types/recording";
import {
    elements,
    held,
    installDashboard,
    mountPage,
    recording,
} from "./helpers/dashboard-page";
import { hooks, settle } from "./helpers/hook-store";

type Server = ReturnType<typeof installDashboard>;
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

function listAnswer(
    recordings: Recording[],
    pagination?: { page: number; pageSize: number; total: number },
) {
    return Response.json({
        anchorPage: null,
        facets: null,
        pagination: pagination ?? {
            page: 1,
            pageSize: 50,
            total: recordings.length,
        },
        recordings,
    });
}

function start(url = "/dashboard") {
    server = installDashboard(url);
    server.answer(({ url: reqUrl }) =>
        reqUrl.startsWith("/api/recordings/activity")
            ? new Promise<Response>(() => undefined)
            : undefined,
    );
    return server;
}

function textOf(node: unknown): string {
    if (typeof node === "string" || typeof node === "number") {
        return String(node);
    }
    if (Array.isArray(node)) return node.map(textOf).join("");
    if (node && typeof node === "object" && "props" in node) {
        const props = (node as { props?: { children?: unknown } }).props;
        return textOf(props?.children);
    }
    return "";
}

beforeEach(() => {
    hooks.reset();
    vi.clearAllMocks();
    language.language = "zh-CN";
    translateMock = (key, params) => translate(language.language, key, params);
    settings.display = {
        hasLoaded: true,
        settings: {
            itemsPerPage: 50,
            recordingListSortOrder: "newest",
            dateTimeFormat: "absolute",
        },
    };
    settings.playback = {
        hasLoaded: true,
        settings: { autoPlayNext: false },
    };
    sync.state = syncState();
});

afterEach(() => {
    vi.unstubAllGlobals();
});

describe("A1: title rename saving state stays on its own recording", () => {
    it("does not show saving state on another recording when switching during save", async () => {
        start();
        const recordings = [recording("A"), recording("B")];
        const renameReply = held();
        server.answer(({ url }) =>
            url.startsWith("/api/recordings/query")
                ? listAnswer(recordings)
                : undefined,
        );
        server.answer(({ method, url }) =>
            method === "PATCH" && url === "/api/recordings/A/rename"
                ? renameReply.promise
                : undefined,
        );

        const page = mountPage(() =>
            Workstation({
                recordings,
                transcriptions: new Map(),
                transcriptionJobs: new Map(),
            }),
        );
        await page.update();

        // Start editing A and submit while request stays in flight.
        page.props<{ onRename: () => void }>(DetailActions).onRename();
        await page.update();
        page.props<{ onChange: (v: string) => void }>(RenameEditor).onChange(
            "Renamed A",
        );
        await page.update();
        page.props<{ onSubmit: () => void }>(RenameEditor).onSubmit();
        await page.update();
        expect(page.props<{ saving: boolean }>(RenameEditor).saving).toBe(true);

        // Switch to B while A's save is still pending, then open rename on B.
        page.props<{ onSelect: (id: string) => void }>(RecordingList).onSelect(
            "B",
        );
        await page.update();
        page.props<{ onRename: () => void }>(DetailActions).onRename();
        await page.update();

        expect(page.props<{ saving: boolean }>(RenameEditor).saving).toBe(
            false,
        );

        // Edit B's draft, then resolve A's save: B's draft & editing stay intact.
        page.props<{ onChange: (v: string) => void }>(RenameEditor).onChange(
            "Draft B",
        );
        await page.update();
        renameReply.give(Response.json({ ok: true }));
        await page.update();

        const bEditor = page.props<{
            value: string;
            saving: boolean;
            error: string | null;
        }>(RenameEditor);
        expect(bEditor.value).toBe("Draft B");
        expect(bEditor.saving).toBe(false);
        expect(bEditor.error).toBeNull();
    });

    it("does not show A's save error on B if A fails after switching", async () => {
        start();
        const recordings = [recording("A"), recording("B")];
        const renameReply = held();
        server.answer(({ url }) =>
            url.startsWith("/api/recordings/query")
                ? listAnswer(recordings)
                : undefined,
        );
        server.answer(({ method, url }) =>
            method === "PATCH" && url === "/api/recordings/A/rename"
                ? renameReply.promise
                : undefined,
        );

        const page = mountPage(() =>
            Workstation({
                recordings,
                transcriptions: new Map(),
                transcriptionJobs: new Map(),
            }),
        );
        await page.update();

        page.props<{ onRename: () => void }>(DetailActions).onRename();
        await page.update();
        page.props<{ onChange: (v: string) => void }>(RenameEditor).onChange(
            "Renamed A",
        );
        await page.update();
        page.props<{ onSubmit: () => void }>(RenameEditor).onSubmit();
        await page.update();

        page.props<{ onSelect: (id: string) => void }>(RecordingList).onSelect(
            "B",
        );
        await page.update();
        page.props<{ onRename: () => void }>(DetailActions).onRename();
        await page.update();

        renameReply.give(Response.json({ error: "fail" }, { status: 500 }));
        await page.update();

        expect(page.props<{ error: string | null }>(RenameEditor).error).toBe(
            null,
        );
    });

    it("does not steal focus when A finishes after A -> B -> A without re-opening rename", async () => {
        start();
        const recordings = [recording("A"), recording("B")];
        const renameReply = held();
        server.answer(({ url }) =>
            url.startsWith("/api/recordings/query")
                ? listAnswer(recordings)
                : undefined,
        );
        server.answer(({ method, url }) =>
            method === "PATCH" && url === "/api/recordings/A/rename"
                ? renameReply.promise
                : undefined,
        );

        const page = mountPage(() =>
            Workstation({
                recordings,
                transcriptions: new Map(),
                transcriptionJobs: new Map(),
            }),
        );
        await page.update();

        const triggerFocus = vi.fn();
        const actions = page.props<{
            onRename: () => void;
            renameTriggerRef: { current: unknown };
        }>(DetailActions);
        actions.renameTriggerRef.current = { focus: triggerFocus };

        // Start renaming A and submit while request stays pending.
        actions.onRename();
        await page.update();
        page.props<{ onChange: (v: string) => void }>(RenameEditor).onChange(
            "Renamed A",
        );
        await page.update();
        page.props<{ onSubmit: () => void }>(RenameEditor).onSubmit();
        await page.update();

        // Switch A -> B -> A without re-opening rename editor.
        page.props<{ onSelect: (id: string) => void }>(RecordingList).onSelect(
            "B",
        );
        await page.update();
        page.props<{ onSelect: (id: string) => void }>(RecordingList).onSelect(
            "A",
        );
        await page.update();
        expect(page.has(RenameEditor)).toBe(false);

        // Delayed save for A finishes: must NOT steal focus to rename trigger.
        renameReply.give(Response.json({ ok: true }));
        await page.update();
        server.runFrames();
        expect(triggerFocus).not.toHaveBeenCalled();
    });
});

describe("A2: list title count shows filtered total while pagination stays unchanged", () => {
    it("displays total count next to the list title instead of current page length", async () => {
        start();
        settings.display.settings.itemsPerPage = 2;
        const pageRows = [recording("A"), recording("B")];
        const pagination = { page: 1, pageSize: 2, total: 5 };
        server.answer(({ url }) =>
            url.startsWith("/api/recordings/query")
                ? listAnswer(pageRows, pagination)
                : undefined,
        );

        const page = mountPage(() =>
            Workstation({
                recordings: pageRows,
                transcriptions: new Map(),
                transcriptionJobs: new Map(),
                pagination,
            }),
        );
        await page.update();

        const titleProps = page.props<{ count: unknown }>(ListTitle);
        expect(textOf(titleProps.count)).toBe("5 条");

        const pager = page.props<{
            currentPage: number;
            loaded: number;
            total: number;
            totalPages: number;
        }>(RecordingListPagination);
        expect(pager).toMatchObject({
            currentPage: 1,
            loaded: 2,
            total: 5,
            totalPages: 3,
        });
    });
});

describe("A3: shared option list with keyboard navigation in tag dropdown and speaker candidates", () => {
    it("supports arrow-key navigation, Home/End, and Escape in TagSelector", () => {
        const onOpenChange = vi.fn();
        const onValueChange = vi.fn();
        const options = [
            { value: "all" as const, label: "全部", count: 3 },
            { value: "tag:1" as const, label: "产品", count: 2 },
            { value: "tag:2" as const, label: "评审", count: 1 },
        ];

        // Closed trigger: ArrowDown opens the dropdown.
        const closedTree = hooks.render(() =>
            TagSelector({
                open: false,
                options,
                value: "all",
                onOpenChange,
                onValueChange,
            }),
        );
        const closedNodes = elements(closedTree);
        const trigger = closedNodes.find(
            (el) =>
                el.props["data-control"] ===
                "recording-list-tag-filter-trigger",
        );
        expect(trigger).toBeDefined();
        expect(typeof trigger?.props.onKeyDown).toBe("function");

        const preventDefault = vi.fn();
        (trigger?.props.onKeyDown as (e: unknown) => void)({
            key: "ArrowDown",
            preventDefault,
        });
        expect(preventDefault).toHaveBeenCalled();
        expect(onOpenChange).toHaveBeenCalledWith(true);

        // Closed trigger: ArrowUp also opens the dropdown.
        onOpenChange.mockClear();
        const upPd = vi.fn();
        (trigger?.props.onKeyDown as (e: unknown) => void)({
            key: "ArrowUp",
            preventDefault: upPd,
        });
        expect(upPd).toHaveBeenCalled();
        expect(onOpenChange).toHaveBeenCalledWith(true);

        // Open list: uses shared ui OptionList and moves focus with ArrowDown/ArrowUp/Home/End/Escape.
        hooks.reset();
        const openTree = hooks.render(() =>
            TagSelector({
                open: true,
                options,
                value: "all",
                onOpenChange,
                onValueChange,
            }),
        );
        const openNodes = elements(openTree);
        const optionListElement = openNodes.find(
            (el) => el.type === OptionList,
        );
        expect(optionListElement).toBeDefined();
        const renderedList = OptionList(
            optionListElement?.props as Parameters<typeof OptionList>[0],
        );
        expect(renderedList.props["data-slot"]).toBe("option-list");
        expect(typeof renderedList.props.onKeyDown).toBe("function");

        const focusSpies = [vi.fn(), vi.fn(), vi.fn()];
        const fakeButtons = focusSpies.map((focus, index) => ({
            focus,
            disabled: index === 1,
        }));
        const selectorsSeen: string[] = [];
        const fakeList = {
            querySelectorAll: (selector: string) => {
                selectorsSeen.push(selector);
                // Honour :not([disabled]) so disabled options are skipped.
                return selector.includes(":not([disabled])")
                    ? fakeButtons.filter((button) => !button.disabled)
                    : fakeButtons;
            },
        };
        const keyEvent = (key: string, target: unknown) => {
            const pd = vi.fn();
            (renderedList.props.onKeyDown as (e: unknown) => void)({
                key,
                target,
                currentTarget: fakeList,
                defaultPrevented: false,
                preventDefault: pd,
                stopPropagation: vi.fn(),
            });
            return pd;
        };

        // ArrowDown skips disabled item 1 and goes straight from 0 -> 2.
        expect(keyEvent("ArrowDown", fakeButtons[0])).toHaveBeenCalled();
        expect(selectorsSeen[0]).toContain(":not([disabled])");
        expect(focusSpies[1]).not.toHaveBeenCalled();
        expect(focusSpies[2]).toHaveBeenCalledTimes(1);

        // Wrap-around at end: ArrowDown on last (2) wraps to first (0).
        expect(keyEvent("ArrowDown", fakeButtons[2])).toHaveBeenCalled();
        expect(focusSpies[0]).toHaveBeenCalledTimes(1);

        // Wrap-around at start: ArrowUp on first (0) wraps to last (2).
        expect(keyEvent("ArrowUp", fakeButtons[0])).toHaveBeenCalled();
        expect(focusSpies[2]).toHaveBeenCalledTimes(2);

        expect(keyEvent("Home", fakeButtons[2])).toHaveBeenCalled();
        expect(focusSpies[0]).toHaveBeenCalledTimes(2);

        expect(keyEvent("End", fakeButtons[0])).toHaveBeenCalled();
        expect(focusSpies[2]).toHaveBeenCalledTimes(3);

        onOpenChange.mockClear();
        expect(keyEvent("Escape", fakeButtons[0])).toHaveBeenCalled();
        expect(onOpenChange).toHaveBeenCalledWith(false);
    });

    it("uses OptionList in SpeakerRow with ArrowDown from input and avoids non-option children in empty state", () => {
        const baseGroup = {
            id: "g1",
            name: "Speaker 1",
            rawLabels: ["SPEAKER_01"],
            segmentCount: 3,
            totalDurationMs: 12000,
            share: 50,
            profileId: null,
            hasVoiceprint: false,
            suggestion: null,
            isInTranscript: true,
            speakers: [],
        };
        const tree = hooks.render(() =>
            SpeakerRow({
                group: baseGroup,
                profiles: [
                    {
                        id: "p1",
                        displayName: "志远",
                        hasVoiceprint: true,
                        voiceprintRef: "vp-1",
                    },
                    {
                        id: "p2",
                        displayName: "文丽",
                        hasVoiceprint: false,
                        voiceprintRef: null,
                    },
                ],
                canEnrollVoiceprint: false,
                showVoiceprints: false,
                saving: null,
                failed: null,
                editing: true,
                onEdit: vi.fn(),
                onCloseEdit: vi.fn(),
                onSave: vi.fn(),
                onCreateProfile: vi.fn(),
            }),
        );

        // SpeakerRow renders internal SpeakerEditRow in editing state.
        hooks.reset();
        const editRow = hooks.render(() =>
            (tree.type as (props: unknown) => unknown)(tree.props),
        );
        const nodes = elements(editRow);
        const listEl = nodes.find(
            (el) => el.props["data-list"] === "speaker-name-options",
        );
        expect(listEl).toBeDefined();
        expect(listEl?.type).toBe(OptionList);
        const renderedList = OptionList(
            listEl?.props as Parameters<typeof OptionList>[0],
        );
        expect(renderedList.props["data-slot"]).toBe("option-list");
        expect(typeof renderedList.props.onKeyDown).toBe("function");

        // Input ArrowDown moves focus into the first candidate option.
        const firstOptionFocus = vi.fn();
        const listRef = listEl?.props.ref as { current: unknown };
        listRef.current = {
            querySelectorAll: () => [{ focus: firstOptionFocus }],
        };
        const inputEl = nodes.find(
            (el) => el.props["data-control"] === "speaker-name-input",
        );
        expect(inputEl).toBeDefined();
        const inputFocus = vi.fn();
        (inputEl?.props.ref as { current: unknown }).current = {
            focus: inputFocus,
        };
        const pd = vi.fn();
        (inputEl?.props.onKeyDown as (e: unknown) => void)({
            key: "ArrowDown",
            nativeEvent: { isComposing: false },
            preventDefault: pd,
            stopPropagation: vi.fn(),
        });
        expect(pd).toHaveBeenCalled();
        expect(firstOptionFocus).toHaveBeenCalledTimes(1);

        // Clicking a candidate option returns focus to the input.
        const candidateEl = nodes.find(
            (el) => el.props["data-control"] === "speaker-name-option",
        );
        (candidateEl?.props.onClick as () => void)();
        expect(inputFocus).toHaveBeenCalledTimes(1);

        // Empty state (no saved profiles, no draft): renders OptionListEmpty, not role="listbox".
        hooks.reset();
        const emptyTree = hooks.render(() =>
            SpeakerRow({
                group: baseGroup,
                profiles: [],
                canEnrollVoiceprint: false,
                showVoiceprints: false,
                saving: null,
                failed: null,
                editing: true,
                onEdit: vi.fn(),
                onCloseEdit: vi.fn(),
                onSave: vi.fn(),
                onCreateProfile: vi.fn(),
            }),
        );
        hooks.reset();
        const emptyEditRow = hooks.render(() =>
            (emptyTree.type as (props: unknown) => unknown)(emptyTree.props),
        );
        const emptyNodes = elements(emptyEditRow);
        const emptyBox = emptyNodes.find(
            (el) => el.props["data-list"] === "speaker-name-options",
        );
        expect(emptyBox?.type).toBe(OptionListEmpty);
        expect(emptyNodes.some((el) => el.type === OptionList)).toBe(false);
    });
});

describe("A4: narrow sidebar filter drawer has dialog semantics and uses Scrim", () => {
    it("gives Sidebar dialog semantics only when open as a drawer and uses Scrim", async () => {
        start();
        const recordings = [recording("A")];
        server.answer(({ url }) =>
            url.startsWith("/api/recordings/query")
                ? listAnswer(recordings)
                : undefined,
        );

        const page = mountPage(() =>
            Workstation({
                recordings,
                transcriptions: new Map(),
                transcriptionJobs: new Map(),
            }),
        );
        await page.update();

        // Closed: not a dialog.
        const closedSidebar = page.props<Record<string, unknown>>(Sidebar);
        expect(closedSidebar.role).toBeUndefined();
        expect(closedSidebar["aria-modal"]).toBeUndefined();

        // Drawer scrim uses existing Scrim component.
        const scrims = page.all<Record<string, unknown>>(Scrim);
        const drawerScrim = scrims.find(
            (props) => props["data-panel"] === "dashboard-drawer-scrim",
        );
        expect(drawerScrim).toBeDefined();
        expect(typeof drawerScrim?.onClick).toBe("function");

        // Open drawer via topbar button callback.
        const openBtn = page.find("data-control", "dashboard-drawer-trigger");
        expect(openBtn).toBeDefined();
        (openBtn?.onClick as () => void)();
        await page.update();

        const openSidebar = page.props<Record<string, unknown>>(Sidebar);
        expect(openSidebar.role).toBe("dialog");
        expect(openSidebar["aria-modal"]).toBe(true);
        expect(typeof openSidebar["aria-label"]).toBe("string");
        expect(String(openSidebar["aria-label"]).length).toBeGreaterThan(0);
        expect(openSidebar.tabIndex).toBe(-1);

        // Clicking scrim closes the drawer.
        (drawerScrim?.onClick as () => void)();
        await page.update();
        const reopenedSidebar = page.props<Record<string, unknown>>(Sidebar);
        expect(reopenedSidebar.role).toBeUndefined();
    });

    it("moves focus into drawer on open and restores focus on Escape", () => {
        const listeners = new Map<string, Set<(e: unknown) => void>>();
        const doc = {
            addEventListener: (type: string, fn: (e: unknown) => void) => {
                if (!listeners.has(type)) listeners.set(type, new Set());
                listeners.get(type)?.add(fn);
            },
            removeEventListener: (type: string, fn: (e: unknown) => void) => {
                listeners.get(type)?.delete(fn);
            },
            activeElement: null as unknown,
        };
        const timers: Array<() => void> = [];
        vi.stubGlobal("window", {
            matchMedia: () => ({
                matches: true,
                addEventListener: () => undefined,
                removeEventListener: () => undefined,
            }),
            localStorage: {
                getItem: () => null,
                setItem: () => undefined,
            },
            setTimeout: (fn: () => void) => {
                timers.push(fn);
                return timers.length;
            },
            clearTimeout: () => undefined,
            requestAnimationFrame: (fn: () => void) => {
                timers.push(fn);
                return timers.length;
            },
        });
        vi.stubGlobal("document", doc);

        const firstFocus = vi.fn();
        const triggerFocus = vi.fn();
        const firstBtn = {
            focus: firstFocus,
            hasAttribute: () => false,
            offsetParent: {},
        };
        const drawerEl = {
            contains: (node: unknown) => node === firstBtn,
            querySelector: () => firstBtn,
            querySelectorAll: () => [firstBtn],
            focus: vi.fn(),
        };

        let layout = hooks.render(() => useSidebarLayout());
        layout.sourceDrawerRef.current = drawerEl as unknown as HTMLElement;
        layout.drawerTriggerRef.current = {
            focus: triggerFocus,
            contains: () => false,
        } as unknown as HTMLButtonElement;

        layout.setDrawerOpen(true);
        layout = hooks.render(() => useSidebarLayout());
        for (const run of timers.splice(0)) run();
        expect(firstFocus).toHaveBeenCalledTimes(1);

        // Press Escape to close drawer and return focus to trigger.
        const esc = {
            key: "Escape",
            defaultPrevented: false,
            preventDefault() {
                this.defaultPrevented = true;
            },
        };
        for (const fn of listeners.get("keydown") ?? []) fn(esc);
        expect(esc.defaultPrevented).toBe(true);
        layout = hooks.render(() => useSidebarLayout());
        expect(layout.drawerOpen).toBe(false);
        for (const run of timers.splice(0)) run();
        expect(triggerFocus).toHaveBeenCalledTimes(1);
    });

    it("M1: keeps drawer open on Scrim pointerdown so Scrim click closes and restores focus", () => {
        const listeners = new Map<string, Set<(e: unknown) => void>>();
        const doc = {
            addEventListener: (type: string, fn: (e: unknown) => void) => {
                if (!listeners.has(type)) listeners.set(type, new Set());
                listeners.get(type)?.add(fn);
            },
            removeEventListener: (type: string, fn: (e: unknown) => void) => {
                listeners.get(type)?.delete(fn);
            },
            activeElement: null as unknown,
        };
        const frames: Array<() => void> = [];
        vi.stubGlobal("window", {
            matchMedia: () => ({
                matches: true,
                addEventListener: () => undefined,
                removeEventListener: () => undefined,
            }),
            localStorage: {
                getItem: () => null,
                setItem: () => undefined,
            },
            setTimeout: () => 1,
            clearTimeout: () => undefined,
            requestAnimationFrame: (fn: () => void) => {
                frames.push(fn);
                return frames.length;
            },
        });
        vi.stubGlobal("document", doc);

        const triggerFocus = vi.fn();
        let layout = hooks.render(() => useSidebarLayout());
        layout.sourceDrawerRef.current = {
            contains: () => false,
            querySelector: () => null,
            querySelectorAll: () => [],
            focus: vi.fn(),
        } as unknown as HTMLElement;
        layout.drawerTriggerRef.current = {
            focus: triggerFocus,
            contains: () => false,
        } as unknown as HTMLButtonElement;

        layout.setDrawerOpen(true);
        layout = hooks.render(() => useSidebarLayout());
        expect(layout.drawerOpen).toBe(true);

        // Real click sequence: pointerdown on Scrim bubbles to document first.
        const scrimTarget = {
            closest: (selector: string) =>
                selector.includes("dashboard-drawer-scrim") ? {} : null,
        };
        for (const fn of listeners.get("pointerdown") ?? []) {
            fn({ target: scrimTarget });
        }
        layout = hooks.render(() => useSidebarLayout());
        // Scrim must stay open until click fires!
        expect(layout.drawerOpen).toBe(true);

        // Then Scrim.onClick invokes closeDrawer(true).
        layout.closeDrawer(true);
        layout = hooks.render(() => useSidebarLayout());
        expect(layout.drawerOpen).toBe(false);
        for (const run of frames.splice(0)) run();
        expect(triggerFocus).toHaveBeenCalledTimes(1);
    });

    it("M2: closes drawer without stealing focus when viewport widens past 861px", () => {
        const mediaListeners = new Map<string, Set<() => void>>();
        const mediaObjects = new Map<string, { matches: boolean }>();
        vi.stubGlobal("window", {
            matchMedia: (query: string) => {
                const state = { matches: true };
                mediaObjects.set(query, state);
                return {
                    get matches() {
                        return state.matches;
                    },
                    addEventListener: (_: string, fn: () => void) => {
                        if (!mediaListeners.has(query)) {
                            mediaListeners.set(query, new Set());
                        }
                        mediaListeners.get(query)?.add(fn);
                    },
                    removeEventListener: (_: string, fn: () => void) => {
                        mediaListeners.get(query)?.delete(fn);
                    },
                };
            },
            localStorage: {
                getItem: () => null,
                setItem: () => undefined,
            },
            setTimeout: () => 1,
            clearTimeout: () => undefined,
            requestAnimationFrame: vi.fn(),
        });
        vi.stubGlobal("document", {
            addEventListener: () => undefined,
            removeEventListener: () => undefined,
            activeElement: null,
        });

        const triggerFocus = vi.fn();
        let layout = hooks.render(() => useSidebarLayout());
        layout.drawerTriggerRef.current = {
            focus: triggerFocus,
        } as unknown as HTMLButtonElement;

        layout.setDrawerOpen(true);
        layout = hooks.render(() => useSidebarLayout());
        expect(layout.drawerOpen).toBe(true);

        // Widen window to >= 861px.
        const drawerQuery = "(width < 861px)";
        const drawerMedia = mediaObjects.get(drawerQuery);
        expect(drawerMedia).toBeDefined();
        if (drawerMedia) drawerMedia.matches = false;
        for (const fn of mediaListeners.get(drawerQuery) ?? []) fn();

        layout = hooks.render(() => useSidebarLayout());
        expect(layout.drawerOpen).toBe(false);
        expect(triggerFocus).not.toHaveBeenCalled();
    });
});

describe("A5: narrow detail sheet does not steal Tab from open floating overlays", () => {
    it("lets Tab stay inside a portaled popover/dialog instead of jumping back to detail back button", () => {
        const listeners = new Map<string, Set<(e: unknown) => void>>();
        const doc = {
            addEventListener: (type: string, fn: (e: unknown) => void) => {
                if (!listeners.has(type)) listeners.set(type, new Set());
                listeners.get(type)?.add(fn);
            },
            removeEventListener: (type: string, fn: (e: unknown) => void) => {
                listeners.get(type)?.delete(fn);
            },
            activeElement: null as unknown,
            body: { style: { overflow: "" } },
        };
        vi.stubGlobal("window", {
            matchMedia: () => ({
                matches: true,
                addEventListener: () => undefined,
                removeEventListener: () => undefined,
            }),
            requestAnimationFrame: () => 1,
            cancelAnimationFrame: () => undefined,
        });
        vi.stubGlobal("document", doc);

        const sheet = hooks.render(() => useDetailSheet(true));
        const backFocus = vi.fn();
        const backButton = {
            focus: backFocus,
            hasAttribute: () => false,
            offsetParent: {},
        };
        const panel = {
            contains: (node: unknown) => node === backButton,
            querySelectorAll: () => [backButton],
            focus: vi.fn(),
        };
        sheet.detailPanelRef.current = panel as unknown as HTMLElement;
        sheet.detailBackRef.current =
            backButton as unknown as HTMLButtonElement;

        // Re-render once with refs attached and mobile viewport matched.
        hooks.render(() => useDetailSheet(true));

        // Focus is inside a portaled popover outside detailPanelRef.
        const popoverControl = {
            closest: (selector: string) =>
                selector.includes("popover-content") ? {} : null,
        };
        doc.activeElement = popoverControl;
        const tabInPopover = {
            key: "Tab",
            shiftKey: false,
            defaultPrevented: false,
            preventDefault() {
                this.defaultPrevented = true;
            },
        };
        for (const fn of listeners.get("keydown") ?? []) fn(tabInPopover);

        expect(tabInPopover.defaultPrevented).toBe(false);
        expect(backFocus).not.toHaveBeenCalled();

        // Focus on body (not in an overlay): Tab is still trapped back into detail sheet.
        doc.activeElement = doc.body;
        const tabOnBody = {
            key: "Tab",
            shiftKey: false,
            defaultPrevented: false,
            preventDefault() {
                this.defaultPrevented = true;
            },
        };
        for (const fn of listeners.get("keydown") ?? []) fn(tabOnBody);
        expect(tabOnBody.defaultPrevented).toBe(true);
        expect(backFocus).toHaveBeenCalledTimes(1);
    });

    it("renders narrow detail sheet with opaque canvas surface in panel.module.css", async () => {
        start();
        const recordings = [recording("A")];
        server.answer(({ url }) =>
            url.startsWith("/api/recordings/query")
                ? listAnswer(recordings)
                : undefined,
        );
        const page = mountPage(() =>
            Workstation({
                recordings,
                transcriptions: new Map(),
                transcriptionJobs: new Map(),
            }),
        );
        await page.update();
        expect(page.has(DetailSheet)).toBe(true);

        const panelCss = readFileSync(
            "src/components/ui/panel.module.css",
            "utf8",
        );
        expect(panelCss).toMatch(
            /@media\s*\(width\s*<\s*861px\)[\s\S]*?\.sheet[\s\S]*?background:\s*var\(--bg-canvas\)/,
        );
    });
});

describe("A6: auto-play next follows list display order in tags mode", () => {
    it("advances in displayed group order instead of raw filteredRecordings order", async () => {
        start();
        settings.playback.settings.autoPlayNext = true;
        const tagA = {
            id: "t-a",
            name: "产品",
            color: "blue" as const,
            icon: "tag" as const,
        };
        const tagB = {
            id: "t-b",
            name: "评审",
            color: "green" as const,
            icon: "tag" as const,
        };
        const recordings = [
            recording("A", { tags: [tagA] }),
            recording("B", { tags: [tagB] }),
            recording("C", { tags: [tagA] }),
        ];
        server.answer(({ url }) =>
            url.startsWith("/api/recordings/query")
                ? listAnswer(recordings)
                : undefined,
        );

        const page = mountPage(() =>
            Workstation({
                recordings,
                transcriptions: new Map(),
                transcriptionJobs: new Map(),
            }),
        );
        await page.update();

        // Switch list mode to "tags": groups render as [产品: A, C] then [评审: B].
        const controls = page.props<{
            onListModeChange: (mode: "timeline" | "tags") => void;
        }>(RecordingListControls);
        controls.onListModeChange("tags");
        await page.update();

        expect(
            page.props<{ selectedId: string | null }>(RecordingList).selectedId,
        ).toBe("A");

        // Ending A should move to C (next displayed row in group 产品), NOT B.
        page.props<{ onEnded: () => void }>(RecordingPlayer).onEnded();
        await page.update();
        expect(
            page.props<{ selectedId: string | null }>(RecordingList).selectedId,
        ).toBe("C");

        // Ending C should move to B (first row in next group 评审).
        page.props<{ onEnded: () => void }>(RecordingPlayer).onEnded();
        await page.update();
        expect(
            page.props<{ selectedId: string | null }>(RecordingList).selectedId,
        ).toBe("B");
    });
});

describe("A7: first transcription completion notice says view transcript, not new version", () => {
    it.each([
        ["zh-CN", "逐字稿", "新版本"],
        ["en", "transcript", "new version"],
    ] as const)("distinguishes first transcription from re-transcription in %s", async (lang, firstWord, replacedWord) => {
        hooks.reset();
        language.language = lang;
        start();
        const runAt = "2026-05-01T09:00:00.000Z";
        const recordings = [recording("first"), recording("redo")];
        const initialTranscriptions = new Map([
            ["redo", { hasTranscript: true, text: "old transcript" }],
        ]);
        const initialJobs = new Map([
            [
                "first",
                {
                    status: "processing",
                    remoteStatus: "transcribing",
                    requestedAt: runAt,
                },
            ],
            [
                "redo",
                {
                    status: "processing",
                    remoteStatus: "transcribing",
                    requestedAt: runAt,
                },
            ],
        ]);
        const firstPoll = held();
        const redoPoll = held();
        let completed = false;
        server.answer(({ url }) =>
            url.startsWith("/api/recordings/query")
                ? listAnswer(
                      recordings.map((row) => ({
                          ...row,
                          transcript:
                              completed || initialTranscriptions.get(row.id)
                                  ? { rawText: "transcript" }
                                  : null,
                          transcriptionJob: completed
                              ? {
                                    status: "succeeded",
                                    remoteStatus: "completed",
                                    requestedAt: runAt,
                                    completedAt: "2026-05-01T09:01:00.000Z",
                                }
                              : (initialJobs.get(row.id) ?? null),
                      })),
                  )
                : undefined,
        );
        server.answer(({ url }) => {
            if (url === "/api/recordings/first/transcribe")
                return firstPoll.promise;
            if (url === "/api/recordings/redo/transcribe")
                return redoPoll.promise;
            return undefined;
        });

        const page = mountPage(() =>
            Workstation({
                recordings,
                transcriptions: initialTranscriptions,
                transcriptionJobs: initialJobs,
            }),
        );
        await page.update();

        completed = true;

        firstPoll.give(
            Response.json({
                transcript: {
                    text: "brand new transcript",
                    detectedLanguage: "zh",
                    transcriptionType: null,
                    speakerMap: null,
                    segments: null,
                },
                job: {
                    status: "succeeded",
                    remoteStatus: "completed",
                    requestedAt: runAt,
                    completedAt: "2026-05-01T09:01:00.000Z",
                },
            }),
        );
        redoPoll.give(
            Response.json({
                transcript: {
                    text: "updated transcript",
                    detectedLanguage: "zh",
                    transcriptionType: null,
                    speakerMap: null,
                    segments: null,
                },
                job: {
                    status: "succeeded",
                    remoteStatus: "completed",
                    requestedAt: runAt,
                    completedAt: "2026-05-01T09:01:00.000Z",
                },
            }),
        );
        await page.update();
        await settle();
        await page.update();

        const activity = page.props<{
            items: Array<{ id: string; body: string }>;
        }>(ActivityCenter);
        const firstNotice = activity.items.find(
            (item) => item.id === "transcription-resolved-first",
        );
        const redoNotice = activity.items.find(
            (item) => item.id === "transcription-resolved-redo",
        );

        expect(firstNotice).toBeDefined();
        expect(firstNotice?.body.toLowerCase()).toContain(
            firstWord.toLowerCase(),
        );
        expect(firstNotice?.body.toLowerCase()).not.toContain(
            replacedWord.toLowerCase(),
        );

        expect(redoNotice).toBeDefined();
        expect(redoNotice?.body.toLowerCase()).toContain(
            replacedWord.toLowerCase(),
        );
    });
});

describe("A8: paused auto-sync dot is gray in both sidebar pill and activity panel", () => {
    it("renders paused tone on ActivityPanel matching SyncPill when auto-sync is paused", () => {
        const described = describeSync({
            t: (key, params) => translate("zh-CN", key, params),
            language: "zh-CN",
            isAutoSyncing: false,
            autoSyncEnabled: false,
            lastSyncTime: null,
            nextSyncTime: null,
            lastSyncResult: null,
            workerStatus: null,
        });
        expect(described.pillState).toBe("paused");

        const activityPopover = ActivityCenter({
            t: (key, params) => translate("zh-CN", key, params),
            language: "zh-CN",
            open: true,
            anchorRef: { current: null },
            panelRef: null,
            triggerRef: null,
            items: [],
            pendingCount: 0,
            hasProblem: false,
            panelState: "empty",
            status: described.status,
            syncActionState: "idle",
            syncBusy: false,
            itemActionStates: new Map(),
            onToggle: vi.fn(),
            onClose: vi.fn(),
            onSync: vi.fn(),
            onItemAction: vi.fn(),
            onOpenItem: vi.fn(),
            onDismissItem: vi.fn(),
        });
        expect(activityPopover.props.status.tone).toBe("paused");

        const panelTree = ActivityPanel({
            ...activityPopover.props,
            onClose: vi.fn(),
        });
        const statusOutput = elements(panelTree).find(
            (el) => el.props["data-part"] === "dashboard-activity-status",
        );
        expect(statusOutput?.props["data-state"]).toBe("paused");

        const activityCss = readFileSync(
            "src/components/business/activity-panel.module.css",
            "utf8",
        );
        const pillCss = readFileSync(
            "src/components/business/sync-pill.module.css",
            "utf8",
        );
        expect(pillCss).toContain("--graphite-400");
        expect(activityCss).toMatch(
            /\[data-state="paused"\]\s+\.dot[\s\S]*?var\(--graphite-400\)/,
        );
    });
});

describe("A9: user-facing wording for queued transcription states in zh-CN and en", () => {
    it("avoids developer jargon while preserving state mapping logic", () => {
        const zhQueuedDesc = translate(
            "zh-CN",
            "recordingDetail.retx.queuedDescription",
        );
        const enQueuedDesc = translate(
            "en",
            "recordingDetail.retx.queuedDescription",
        );
        const zhQueuedRemote = translate(
            "zh-CN",
            "transcriptionJobState.queuedRemote",
        );
        const enQueuedRemote = translate(
            "en",
            "transcriptionJobState.queuedRemote",
        );

        expect(zhQueuedDesc).not.toContain("工作器");
        expect(enQueuedDesc.toLowerCase()).not.toContain("worker");
        expect(zhQueuedRemote).not.toContain("远端");
        expect(enQueuedRemote.toLowerCase()).not.toContain("remote");

        const zhWorkerDownSub = translate(
            "zh-CN",
            "activityOverlay.status.workerDownSub",
        );
        const zhWorkerDownBody = translate(
            "zh-CN",
            "activityOverlay.items.workerDownBody",
        );
        const enWorkerDownSub = translate(
            "en",
            "activityOverlay.status.workerDownSub",
        );
        const enWorkerDownBody = translate(
            "en",
            "activityOverlay.items.workerDownBody",
        );
        expect(zhWorkerDownSub).not.toContain("工作器");
        expect(zhWorkerDownBody).not.toContain("工作器");
        expect(enWorkerDownSub.toLowerCase()).not.toContain("worker");
        expect(enWorkerDownBody.toLowerCase()).not.toContain("worker");

        // State logic stays unchanged.
        expect(getTranscriptionJobStateLabelKey({ status: "pending" })).toBe(
            "transcriptionJobState.queuedLocal",
        );
        expect(
            getTranscriptionJobStateLabelKey({
                status: "processing",
                remoteStatus: "queued",
            }),
        ).toBe("transcriptionJobState.queuedRemote");
    });
});

describe("B2: Progress xs owns its compact width without CSS import-order conflict", () => {
    it("sets width inside progress.module.css .xs and avoids overriding width in speaker-row .share", () => {
        const progressCss = readFileSync(
            new URL("../components/ui/progress.module.css", import.meta.url),
            "utf8",
        );
        const speakerCss = readFileSync(
            new URL(
                "../components/business/speaker-row.module.css",
                import.meta.url,
            ),
            "utf8",
        );
        expect(progressCss).toMatch(/\.xs\s*\{[^}]*width:\s*100px;/);
        const shareBlock = speakerCss.match(/\.share\s*\{[^}]*\}/)?.[0] ?? "";
        expect(shareBlock).not.toMatch(/\bwidth\s*:/);
    });
});
