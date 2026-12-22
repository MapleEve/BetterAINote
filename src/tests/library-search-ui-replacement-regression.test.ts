import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const languageState = vi.hoisted(() => ({ language: "zh-CN" }));

const reactHarness = vi.hoisted(() => {
    type Slot = {
        cleanup?: () => void;
        deps?: unknown[];
        kind: "effect" | "memo" | "ref" | "state";
        value: unknown;
    };

    let cursor = 0;
    let pending = false;
    let slots: Slot[] = [];

    const hasEqualDeps = (previous?: unknown[], next?: unknown[]) =>
        previous?.length === next?.length &&
        previous?.every((value, index) => Object.is(value, next?.[index]));

    return {
        beginRender() {
            cursor = 0;
            pending = false;
        },
        consumePendingRender() {
            return pending;
        },
        flushEffects() {
            for (const slot of slots) {
                if (
                    slot.kind === "effect" &&
                    typeof slot.value === "function"
                ) {
                    slot.cleanup?.();
                    slot.cleanup = slot.value() as (() => void) | undefined;
                    slot.value = undefined;
                }
            }
        },
        reset() {
            for (const slot of slots) slot.cleanup?.();
            cursor = 0;
            pending = false;
            slots = [];
        },
        useEffect(effect: () => void, deps?: unknown[]) {
            const index = cursor++;
            const current = slots[index];
            if (!current || !hasEqualDeps(current.deps, deps)) {
                slots[index] = {
                    cleanup: current?.cleanup,
                    deps,
                    kind: "effect",
                    value: effect,
                };
            }
        },
        useMemo<T>(factory: () => T, deps?: unknown[]) {
            const index = cursor++;
            const current = slots[index];
            if (
                current &&
                current.kind === "memo" &&
                hasEqualDeps(current.deps, deps)
            ) {
                return current.value as T;
            }
            const value = factory();
            slots[index] = { deps, kind: "memo", value };
            return value;
        },
        useRef<T>(initialValue: T) {
            const index = cursor++;
            const current = slots[index];
            if (current?.kind === "ref") {
                return current.value as { current: T };
            }
            const value = { current: initialValue };
            slots[index] = { kind: "ref", value };
            return value;
        },
        useState<T>(initialValue: T | (() => T)) {
            const index = cursor++;
            const current = slots[index];
            if (current?.kind === "state") {
                return [
                    current.value as T,
                    (nextValue: T | ((previous: T) => T)) => {
                        const previous = slots[index]?.value as T;
                        slots[index].value =
                            typeof nextValue === "function"
                                ? (nextValue as (value: T) => T)(previous)
                                : nextValue;
                        pending = true;
                    },
                ] as const;
            }
            const value =
                typeof initialValue === "function"
                    ? (initialValue as () => T)()
                    : initialValue;
            slots[index] = { kind: "state", value };
            return [
                value,
                (nextValue: T | ((previous: T) => T)) => {
                    const previous = slots[index]?.value as T;
                    slots[index].value =
                        typeof nextValue === "function"
                            ? (nextValue as (value: T) => T)(previous)
                            : nextValue;
                    pending = true;
                },
            ] as const;
        },
    };
});

vi.mock("react", async (importOriginal) => {
    const actual = await importOriginal<typeof import("react")>();
    return {
        ...actual,
        useCallback: <T>(callback: T, deps?: unknown[]) =>
            reactHarness.useMemo(() => callback, deps),
        useEffect: reactHarness.useEffect,
        useMemo: reactHarness.useMemo,
        useRef: reactHarness.useRef,
        useState: reactHarness.useState,
    };
});

vi.mock("@/components/language-provider", () => ({
    useLanguage: () => ({
        language: languageState.language,
        t: (key: string) =>
            ({
                "librarySearch.dialogLabel": "Search library",
                "librarySearch.openSearch": "Open search",
                "librarySearch.placeholder": "Search recordings",
                "librarySearch.clearSearch": "Clear search",
                "librarySearch.scopeLegend": "Search scope",
                "librarySearch.error": "Search failed. Try again later.",
                "librarySearch.indexing": "Rebuilding search index",
                "librarySearch.retry": "Retry",
            })[key] ?? key,
    }),
}));

import { LibrarySearch } from "@/features/dashboard/components/library-search";

type Props = Record<string, unknown>;

function findElement(
    node: unknown,
    predicate: (props: Props) => boolean,
): ReactElement<Props> | undefined {
    if (!node || typeof node !== "object") return undefined;
    if (Array.isArray(node)) {
        for (const child of node) {
            const match = findElement(child, predicate);
            if (match) return match;
        }
        return undefined;
    }
    const element = node as ReactElement<Props>;
    if (element.props && predicate(element.props)) return element;
    const children = element.props?.children;
    const candidates = Array.isArray(children) ? children : [children];
    for (const child of candidates) {
        const match = findElement(child, predicate);
        if (match) return match;
    }
    return undefined;
}

function renderLibrarySearch(props: Parameters<typeof LibrarySearch>[0]) {
    let tree: ReactElement;
    const render = () => {
        reactHarness.beginRender();
        tree = LibrarySearch(props);
        reactHarness.flushEffects();
        return tree;
    };

    render();
    return {
        get tree() {
            return tree;
        },
        rerender: render,
    };
}

async function waitForLibrarySearchRender(
    view: ReturnType<typeof renderLibrarySearch>,
    predicate: (tree: ReactElement) => boolean,
) {
    await vi.waitFor(
        () => {
            if (reactHarness.consumePendingRender()) {
                view.rerender();
            }
            expect(predicate(view.tree)).toBe(true);
        },
        { interval: 1, timeout: 1_000 },
    );
}

class TestElement {
    isConnected = true;
    focus = vi.fn();
}

function pressKey(key: string, modifiers: Record<string, boolean> = {}) {
    const event = { key, preventDefault: vi.fn(), ...modifiers };
    for (const listener of [...keydownListeners]) listener(event);
    return event;
}

let keydownListeners: Set<(event: unknown) => void>;
let testDocument: { activeElement: unknown; body: TestElement };

describe("library search runtime interaction regression", () => {
    beforeEach(() => {
        reactHarness.reset();
        languageState.language = "zh-CN";
        vi.stubGlobal("Node", class TestNode {});
        vi.stubGlobal("HTMLElement", TestElement);
        keydownListeners = new Set();
        const body = new TestElement();
        testDocument = { activeElement: body, body };
        vi.stubGlobal(
            "document",
            Object.assign(testDocument, {
                addEventListener: (type: string, listener: () => void) => {
                    if (type === "keydown") keydownListeners.add(listener);
                },
                getElementById: vi.fn(() => null),
                removeEventListener: (type: string, listener: () => void) => {
                    if (type === "keydown") keydownListeners.delete(listener);
                },
            }),
        );
        vi.stubGlobal("window", {
            setTimeout: (callback: () => void) => {
                callback();
                return 0;
            },
        });
    });

    afterEach(() => {
        reactHarness.reset();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it("opens from the trigger and forwards controlled query changes", () => {
        const onOpenChange = vi.fn();
        const onQueryChange = vi.fn();
        const view = renderLibrarySearch({
            onApplyFilter: vi.fn(),
            onOpenChange,
            onOpenRecording: vi.fn(),
            onQueryChange,
            open: false,
            query: "",
        });

        const trigger = findElement(
            view.tree,
            (props) => props["aria-label"] === "Open search",
        );
        expect(trigger).toBeDefined();
        (trigger?.props.onClick as () => void)();
        expect(onOpenChange).toHaveBeenCalledWith(true);

        const openView = renderLibrarySearch({
            onApplyFilter: vi.fn(),
            onOpenChange,
            onOpenRecording: vi.fn(),
            onQueryChange,
            open: true,
            query: "Alpha",
        });
        const input = findElement(
            openView.tree,
            (props) => props.role === "combobox",
        );
        expect(input?.props["aria-expanded"]).toBe(true);
        (
            input?.props.onChange as (event: {
                target: { value: string };
            }) => void
        )({ target: { value: "Beta" } });
        expect(onQueryChange).toHaveBeenCalledWith("Beta");
    });

    it("renders the no-query panel with the compact SOT surface and scope geometry", () => {
        const view = renderLibrarySearch({
            onApplyFilter: vi.fn(),
            onOpenChange: vi.fn(),
            onOpenRecording: vi.fn(),
            onQueryChange: vi.fn(),
            open: true,
            query: "",
        });

        const panel = findElement(
            view.tree,
            (props) => props.role === "dialog",
        );
        const inputRow = findElement(
            view.tree,
            (props) =>
                typeof props.className === "string" &&
                props.className.includes("h-[49px]"),
        );
        const scope = findElement(
            view.tree,
            (props) =>
                typeof props.className === "string" &&
                props.className.includes("gap-[6px]"),
        );
        const noQueryState = findElement(
            view.tree,
            (props) => props["aria-live"] === "polite",
        );

        expect(panel?.props.variant).toBe("default");
        expect(panel?.props.hasNoPadding).toBe(true);
        // The SOT panel is opaque: nothing behind it may show through.
        expect(panel?.props.className).toContain("bg-[var(--card-popover-bg)]");
        expect(panel?.props.className).toContain("rounded-[12px]");
        expect(inputRow?.props.variant).toBe("default");
        expect(inputRow?.props.className).toContain("h-[49px]");
        expect(inputRow?.props.className).toContain("border-border");
        expect(inputRow?.props.className).toContain("py-2");
        expect(
            findElement(view.tree, (props) => props.role === "combobox")?.props
                .className,
        ).toContain("text-[13.5px]");
        expect(scope?.props.className).toContain("gap-[6px]");
        expect(scope?.props.className).toContain("border-border");
        expect(scope?.props.className).toContain("bg-muted");
        expect(scope?.props.className).toContain("py-2");
        expect(noQueryState?.props.children).toBeDefined();
        expect(
            findElement(
                noQueryState,
                (props) =>
                    typeof props.className === "string" &&
                    props.className.includes("px-4 py-[22px]"),
            ),
        ).toBeDefined();
    });

    it("keeps semantic result groups while matching the compact SOT result geometry", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn(() =>
                Promise.resolve(
                    new Response(
                        JSON.stringify({
                            results: [
                                {
                                    body: "Alpha tag",
                                    entityId: "tag-1",
                                    entityType: "tag",
                                    recordingId: null,
                                    source: null,
                                    speaker: null,
                                    recordingCount: 2,
                                    sourceCount: 2,
                                    tagColor: "purple",
                                    tagIcon: "heart",
                                    title: "Alpha tag",
                                },
                                {
                                    body: "Alpha recording",
                                    entityId: "rec-1",
                                    entityType: "recording",
                                    recordingId: "rec-1",
                                    source: "ticnote",
                                    speaker: null,
                                    title: "Alpha recording",
                                },
                            ],
                        }),
                        { headers: { "Content-Type": "application/json" } },
                    ),
                ),
            ),
        );
        const view = renderLibrarySearch({
            onApplyFilter: vi.fn(),
            onOpenChange: vi.fn(),
            onOpenRecording: vi.fn(),
            onQueryChange: vi.fn(),
            open: true,
            query: "Alpha",
        });
        await waitForLibrarySearchRender(view, (tree) =>
            Boolean(findElement(tree, (props) => props.role === "listbox")),
        );

        const listbox = findElement(
            view.tree,
            (props) => props.role === "listbox",
        );
        const group = findElement(
            listbox,
            (props) => props["aria-labelledby"] === "library-search-group-tag",
        );
        expect(
            findElement(
                findElement(
                    listbox,
                    (props) => props["data-result-type"] === "recording",
                ),
                (props) => props.children === "TicNote",
            ),
        ).toBeTruthy();
        const legend = findElement(
            group,
            (props) => props.id === "library-search-group-tag",
        );
        const option = findElement(group, (props) => props.role === "option");
        const tag = findElement(
            option,
            (props) => props["data-tag-color"] === "purple",
        );
        const highlight = findElement(
            tag,
            (props) =>
                typeof props.className === "string" &&
                props.className.includes("bg-primary/22"),
        );

        expect(group?.props["aria-labelledby"]).toBe(
            "library-search-group-tag",
        );
        expect(legend?.props.id).toBe(group?.props["aria-labelledby"]);
        expect(group?.props.className).toContain("gap-0.5");
        expect(group?.props.className).toContain("[&+&]:border-border");
        expect(legend?.props.className).toContain("text-[10.5px]");
        expect(legend?.props.className).toContain("tracking-[0.08em]");
        expect(option?.props.variant).toBe("ghost");
        expect(option?.props.className).toContain("h-auto");
        expect(option?.props.className).toContain(
            "grid-cols-[28px_minmax(0,1fr)_auto]",
        );
        expect(tag?.props.variant).toBe("outline");
        expect(tag?.props.className).toContain("var(--tag-violet)");
        expect(tag?.props.className).toContain("h-[22px]");
        expect(tag?.props.className).toContain("py-0");
        expect(tag?.props.className).not.toContain("[&_svg]:stroke-2");
        expect(highlight?.props.children).toBe("Alpha");
        expect(highlight?.props.className).toContain("text-primary");
        expect(highlight?.props.className).toContain("px-0.5");
        const tagIcon = findElement(
            tag,
            (props) => props.className === "!size-[11px]",
        );
        expect(tagIcon?.props.size).toBe(11);
        expect(tagIcon?.props.strokeWidth).toBe(2);
        expect(tagIcon?.props.icon).toBe("heart");
    });

    it("requests the selected scope and applies the active result through real handlers", async () => {
        const onApplyFilter = vi.fn();
        const onOpenChange = vi.fn();
        const onOpenRecording = vi.fn();
        const onQueryChange = vi.fn();
        const fetchMock = vi.fn<typeof fetch>((input) => {
            const url = new URL(String(input), "https://example.test");
            const entityType =
                url.searchParams.get("type") === "transcript"
                    ? "transcript"
                    : "tag";
            return Promise.resolve(
                new Response(
                    JSON.stringify({
                        results: [
                            {
                                body: "Alpha result",
                                entityId: "result-1",
                                entityType,
                                recordingId:
                                    entityType === "transcript"
                                        ? "rec-1"
                                        : null,
                                source: "ticnote",
                                speaker: null,
                                startMs:
                                    entityType === "transcript" ? 1_000 : null,
                                title:
                                    entityType === "transcript"
                                        ? "Transcript title"
                                        : "Alpha title",
                            },
                        ],
                    }),
                    { headers: { "Content-Type": "application/json" } },
                ),
            );
        });
        vi.stubGlobal("fetch", fetchMock);

        const view = renderLibrarySearch({
            onApplyFilter,
            onOpenChange,
            onOpenRecording,
            onQueryChange,
            open: true,
            query: "Alpha",
        });
        await waitForLibrarySearchRender(view, (tree) =>
            Boolean(findElement(tree, (props) => props.role === "option")),
        );

        const scope = findElement(
            view.tree,
            (props) => props["aria-label"] === "Search scope",
        );
        (scope?.props.onValueChange as (value: string) => void)("transcript");
        expect(reactHarness.consumePendingRender()).toBe(true);
        view.rerender();
        await waitForLibrarySearchRender(view, (tree) =>
            Boolean(
                findElement(
                    tree,
                    (props) => props.children === "Transcript title · 00:01",
                ),
            ),
        );
        expect(fetchMock).toHaveBeenLastCalledWith(
            "/api/search?q=Alpha&limit=8&type=transcript",
            expect.anything(),
        );

        const input = findElement(
            view.tree,
            (props) => props.role === "combobox",
        );
        const preventDefault = vi.fn();
        (
            input?.props.onKeyDown as (event: {
                key: string;
                nativeEvent: { isComposing: boolean };
                preventDefault: () => void;
            }) => void
        )({
            key: "Enter",
            nativeEvent: { isComposing: false },
            preventDefault,
        });
        expect(preventDefault).toHaveBeenCalledOnce();
        expect(onOpenRecording).toHaveBeenCalledWith("rec-1");
        expect(onQueryChange).toHaveBeenCalledWith("");
        expect(onOpenChange).toHaveBeenCalledWith(false);
        expect(onApplyFilter).not.toHaveBeenCalled();
    });

    it("keeps the SOT-sized error block, clear control, retry request, and focus path live", async () => {
        const onQueryChange = vi.fn();
        const fetchMock = vi
            .fn<typeof fetch>()
            .mockRejectedValueOnce(new Error("Search unavailable"))
            .mockResolvedValueOnce(
                new Response(JSON.stringify({ results: [] }), {
                    headers: { "Content-Type": "application/json" },
                }),
            );
        vi.stubGlobal("fetch", fetchMock);

        const view = renderLibrarySearch({
            onApplyFilter: vi.fn(),
            onOpenChange: vi.fn(),
            onOpenRecording: vi.fn(),
            onQueryChange,
            open: true,
            query: "Alpha",
        });
        await waitForLibrarySearchRender(view, (tree) =>
            Boolean(
                findElement(
                    tree,
                    (props) =>
                        props.children === "Search failed. Try again later.",
                ),
            ),
        );

        const error = findElement(
            view.tree,
            (props) =>
                props.layout === "centered" && props.variant === "destructive",
        );
        const errorTitle = findElement(
            error,
            (props) =>
                typeof props.className === "string" &&
                props.className.includes("line-clamp-none"),
        );
        const clear = findElement(
            view.tree,
            (props) => props["aria-label"] === "Clear search",
        );
        const retry = findElement(error, (props) => props.children === "Retry");

        expect(error?.props.layout).toBe("centered");
        expect(error?.props.variant).toBe("destructive");
        expect(error?.props.density).toBe("default");
        expect(error?.props.className).toContain("gap-2");
        expect(error?.props.className).toContain("rounded-none");
        expect(error?.props.className).toContain("py-[18px]");
        expect(errorTitle?.props.children).toBe(
            "Search failed. Try again later.",
        );
        expect(clear?.props.variant).toBe("ghost");
        expect(clear?.props.size).toBe("icon-xs");
        expect(retry?.props.variant).toBe("ghost");
        expect(retry?.props.size).toBe("xs");
        expect(retry?.props.type).toBe("button");

        (retry?.props.onClick as () => void)();
        expect(reactHarness.consumePendingRender()).toBe(true);
        view.rerender();
        await vi.waitFor(() => {
            expect(fetchMock).toHaveBeenCalledTimes(2);
        });
        expect(fetchMock.mock.calls[1][0]).toBe(fetchMock.mock.calls[0][0]);

        (clear?.props.onClick as () => void)();
        expect(onQueryChange).toHaveBeenCalledWith("");
    });

    function renderOpenable(open: boolean, query = "") {
        const props = {
            onApplyFilter: vi.fn(),
            onOpenChange: vi.fn(),
            onOpenRecording: vi.fn(),
            onQueryChange: vi.fn(),
            open,
            query,
        };
        return { props, view: renderLibrarySearch(props) };
    }

    it("toggles with the keyboard shortcut and leaves other keys alone", () => {
        const { props, view } = renderOpenable(false);
        for (const [key, modifiers] of [
            ["k", {}],
            ["j", { metaKey: true }],
            ["k", { metaKey: true, shiftKey: true }],
        ] as const) {
            expect(pressKey(key, modifiers).preventDefault).not.toBeCalled();
        }
        expect(props.onOpenChange).not.toHaveBeenCalled();

        expect(
            pressKey("k", { metaKey: true }).preventDefault,
        ).toHaveBeenCalledOnce();
        expect(props.onOpenChange).toHaveBeenLastCalledWith(true);

        props.open = true;
        view.rerender();
        pressKey("K", { ctrlKey: true });
        expect(props.onOpenChange).toHaveBeenLastCalledWith(false);
    });

    it("returns focus to the opener on Escape, but not while composing text", () => {
        const opener = new TestElement();
        testDocument.activeElement = opener;
        const { props } = renderOpenable(true);

        pressKey("Escape", { isComposing: true });
        expect(props.onOpenChange).not.toHaveBeenCalled();

        pressKey("Escape");
        expect(props.onOpenChange).toHaveBeenCalledWith(false);
        expect(opener.focus).toHaveBeenCalledOnce();
    });

    it.each([
        ["tag", { title: "Alpha tag" }, "Alpha tag"],
        ["speaker", { speaker: "Alpha host" }, "Alpha host"],
    ] as const)("turns a clicked %s result into a list filter", async (type, fields, label) => {
        vi.stubGlobal("fetch", async () =>
            Response.json({
                results: [
                    {
                        body: "Alpha",
                        entityId: "entity-1",
                        entityType: type,
                        recordingId: null,
                        source: null,
                        speaker: null,
                        title: null,
                        ...fields,
                    },
                ],
            }),
        );
        const { props, view } = renderOpenable(true, "Alpha");
        await waitForLibrarySearchRender(view, (tree) =>
            Boolean(findElement(tree, (item) => item.role === "option")),
        );
        const option = findElement(view.tree, (item) => item.role === "option");
        (option?.props.onClick as () => void)();

        expect(props.onApplyFilter).toHaveBeenCalledWith({ label, type });
        expect(props.onOpenRecording).not.toHaveBeenCalled();
        expect(props.onQueryChange).toHaveBeenCalledWith("");
        expect(props.onOpenChange).toHaveBeenCalledWith(false);
    });

    it("moves the active result with the arrow keys and applies it on Enter", async () => {
        vi.stubGlobal("fetch", async () =>
            Response.json({
                results: ["rec-1", "rec-2"].map((id) => ({
                    body: "Alpha",
                    entityId: id,
                    entityType: "recording",
                    recordingId: id,
                    source: null,
                    speaker: null,
                    title: id,
                })),
            }),
        );
        const { props, view } = renderOpenable(true, "Alpha");
        const isLoading = () =>
            findElement(view.tree, (item) => item.role === "dialog")?.props[
                "data-state"
            ];
        // Typing must not flash "no results" before the first answer.
        expect(isLoading()).toBe("loading");
        await waitForLibrarySearchRender(view, (tree) =>
            Boolean(findElement(tree, (item) => item.role === "option")),
        );

        const input = () =>
            findElement(view.tree, (item) => item.role === "combobox")?.props;
        const press = (key: string, isComposing = false) => {
            (input()?.onKeyDown as (event: unknown) => void)({
                key,
                nativeEvent: { isComposing },
                preventDefault: vi.fn(),
            });
            view.rerender();
            return input()?.["aria-activedescendant"];
        };
        expect(press("ArrowDown")).toBe("library-search-result-1");
        expect(press("ArrowDown")).toBe("library-search-result-1");
        expect(press("ArrowUp")).toBe("library-search-result-0");
        press("ArrowDown");
        press("Enter", true);
        expect(props.onOpenRecording).not.toHaveBeenCalled();
        press("Enter");
        expect(props.onOpenRecording).toHaveBeenCalledWith("rec-2");
    });

    it("keeps the indexing progress geometry and disabled search controls aligned with the SOT", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn(() =>
                Promise.resolve(
                    new Response(
                        JSON.stringify({
                            indexing: {
                                active: true,
                                completedJobs: 2,
                                indexingJobs: 2,
                                pendingJobs: 3,
                                totalJobs: 5,
                            },
                            results: [],
                        }),
                        { headers: { "Content-Type": "application/json" } },
                    ),
                ),
            ),
        );
        const view = renderLibrarySearch({
            onApplyFilter: vi.fn(),
            onOpenChange: vi.fn(),
            onOpenRecording: vi.fn(),
            onQueryChange: vi.fn(),
            open: true,
            query: "Alpha",
        });
        await waitForLibrarySearchRender(
            view,
            (tree) =>
                findElement(tree, (props) => props.role === "combobox")?.props[
                    "aria-disabled"
                ] === true,
        );

        const input = findElement(
            view.tree,
            (props) => props.role === "combobox",
        );
        const indexingState = findElement(
            view.tree,
            (props) => props["aria-live"] === "polite",
        );
        // The shared Progress primitive renders the progressbar role and
        // its indicator; known job counts make it a determinate bar.
        const progressbar = findElement(
            indexingState,
            (props) => typeof props.indicatorClassName === "string",
        );
        const scopeItem = findElement(
            view.tree,
            (props) => props["data-scope"] === "all",
        );
        const copy = findElement(
            indexingState,
            (props) =>
                typeof props.className === "string" &&
                props.className.includes("px-4 py-[22px]"),
        );

        expect(input?.props["aria-disabled"]).toBe(true);
        expect(input?.props.readOnly).toBe(true);
        expect(scopeItem?.props.disabled).toBe(true);
        expect(indexingState?.props["data-state"]).toBe("indexing");
        expect(indexingState?.props.className).toContain("gap-2.5");
        expect(indexingState?.props.className).toContain("px-4 py-3.5");
        expect(progressbar?.props.className).toContain("min-w-0 flex-1");
        expect(progressbar?.props.className).toContain(
            "var(--signal-info)_16%",
        );
        expect(progressbar?.props["aria-valuetext"]).toBe(
            "Rebuilding search index",
        );
        expect(progressbar?.props.indicatorClassName).toContain(
            "bg-[var(--signal-info)]",
        );
        expect(progressbar?.props.indicatorClassName).not.toContain(
            "animate-pulse",
        );
        expect(progressbar?.props.value).toBe(2);
        expect(progressbar?.props.max).toBe(5);
        expect(copy?.props.className).toContain("px-4 py-[22px]");
        expect(copy?.props.className).toContain("text-muted-foreground");
    });
});
