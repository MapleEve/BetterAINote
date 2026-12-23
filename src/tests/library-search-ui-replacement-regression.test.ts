import { createElement, type ReactElement } from "react";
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

import { SearchHighlight } from "@/components/business/search-highlight";
import { SearchPanel } from "@/components/business/search-panel";
import { SearchResultRow } from "@/components/business/search-result-row";
import { UserTag } from "@/components/business/user-tag";
import { LibrarySearch } from "@/features/dashboard/components/library-search";

/** Components without hooks of their own; the walker looks inside them. */
const TRANSPARENT = new Set<unknown>([
    SearchHighlight,
    SearchPanel,
    SearchResultRow,
    UserTag,
]);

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
    if (TRANSPARENT.has(element.type)) {
        const render = element.type as (props: Props) => unknown;
        return findElement(render(element.props), predicate);
    }
    const children = element.props?.children;
    const candidates = Array.isArray(children) ? children : [children];
    for (const child of candidates) {
        const match = findElement(child, predicate);
        if (match) return match;
    }
    return undefined;
}

function renderLibrarySearch(
    props: Parameters<typeof LibrarySearch>[0] & { query?: string },
) {
    const { query = "" } = props;
    let tree: ReactElement;
    let leave: (restoreFocus: boolean) => void;
    const render = () => {
        reactHarness.beginRender();
        const { onClose, open, trigger, ...panel } = LibrarySearch(props).props;
        leave = onClose;
        tree = createElement(
            "div",
            null,
            trigger,
            open ? createElement(SearchPanel, panel) : null,
        );
        reactHarness.flushEffects();
        return tree;
    };

    render();
    const type = (value: string) => {
        const input = findElement(tree, (item) => item.role === "combobox")
            ?.props.onChange as (event: { target: { value: string } }) => void;
        input({ target: { value } });
        render();
    };
    if (query) type(query);
    return {
        /** Escape restores the focus, a press outside does not. */
        leave: (restoreFocus: boolean) => leave(restoreFocus),
        type,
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

    it("opens from the trigger and shows what is typed", () => {
        const onOpenChange = vi.fn();
        const view = renderLibrarySearch({
            onApplyFilter: vi.fn(),
            onOpenChange,
            onOpenRecording: vi.fn(),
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
            open: true,
            query: "Alpha",
        });
        const input = findElement(
            openView.tree,
            (props) => props.role === "combobox",
        );
        // There is no list to show before the first answer.
        expect(input?.props["aria-expanded"]).toBe(false);
        openView.type("Beta");
        expect(
            findElement(openView.tree, (props) => props.role === "combobox")
                ?.props.value,
        ).toBe("Beta");
    });

    it("explains what can be searched until something is typed", () => {
        const { view } = renderOpenable(true);
        const message = findElement(
            view.tree,
            (props) => props["data-part"] === "library-search-message",
        );
        expect(message?.props["data-state"]).toBe("no-query");
        expect(message?.props["aria-live"]).toBe("polite");
        expect(
            findElement(message, (p) => p.children === "librarySearch.noQuery"),
        ).toBeDefined();
        expect(
            findElement(view.tree, (props) => props.role === "listbox"),
        ).toBeUndefined();
        expect(
            findElement(view.tree, (p) => p.role === "combobox")?.props[
                "aria-expanded"
            ],
        ).toBe(false);
    });

    it("groups the results, shows a tag as such and marks the match", async () => {
        vi.stubGlobal("fetch", async () =>
            Response.json({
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
        );
        const { view } = renderOpenable(true, "Alpha");
        await waitForLibrarySearchRender(view, (tree) =>
            Boolean(findElement(tree, (props) => props.role === "listbox")),
        );

        const group = findElement(
            view.tree,
            (props) => props["aria-labelledby"] === "library-search-group-tag",
        );
        expect(
            findElement(group, (p) => p.id === "library-search-group-tag"),
        ).toBeDefined();
        const option = findElement(group, (props) => props.role === "option");
        const tag = findElement(
            option,
            (props) => props["data-tag-color"] === "purple",
        );
        expect(tag?.props["data-tag-icon"]).toBe("heart");
        const highlight = findElement(
            tag,
            (props) => props.children === "Alpha",
        );
        expect(highlight?.type).toBe("mark");
        const recording = findElement(
            view.tree,
            (props) => props["data-result-type"] === "recording",
        );
        expect(
            findElement(recording, (p) => p.text === "TicNote"),
        ).toBeTruthy();
    });

    it("requests the selected scope and applies the active result through real handlers", async () => {
        const onApplyFilter = vi.fn();
        const onOpenChange = vi.fn();
        const onOpenRecording = vi.fn();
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
                    (props) => props.text === "Transcript title · 00:01",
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
        expect(onOpenChange).toHaveBeenCalledWith(false);
        expect(onApplyFilter).not.toHaveBeenCalled();
    });

    it("offers a retry after a failed search and clears the query", async () => {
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
            (props) => props["data-part"] === "library-search-message",
        );
        expect(error?.props["data-state"]).toBe("error");
        const clear = findElement(
            view.tree,
            (props) => props["aria-label"] === "Clear search",
        );
        const retry = findElement(error, (props) => props.children === "Retry");

        (retry?.props.onClick as () => void)();
        expect(reactHarness.consumePendingRender()).toBe(true);
        view.rerender();
        await vi.waitFor(() => {
            expect(fetchMock).toHaveBeenCalledTimes(2);
        });
        expect(fetchMock.mock.calls[1][0]).toBe(fetchMock.mock.calls[0][0]);

        (clear?.props.onClick as () => void)();
        view.rerender();
        expect(
            findElement(view.tree, (props) => props.role === "combobox")?.props
                .value,
        ).toBe("");
    });

    function renderOpenable(open: boolean, query = "") {
        const props = {
            onApplyFilter: vi.fn(),
            onOpenChange: vi.fn(),
            onOpenRecording: vi.fn(),
            open,
            query,
        };
        return { props, view: renderLibrarySearch(props) };
    }

    it("keeps typing, clearing and closing to itself", async () => {
        vi.stubGlobal("fetch", async () => Response.json({ results: [] }));
        const { props, view } = renderOpenable(true, "zzunmatchedzz");
        await waitForLibrarySearchRender(view, (tree) =>
            Boolean(
                findElement(
                    tree,
                    (item) => item["data-state"] === "no-results",
                ),
            ),
        );
        const clear = findElement(
            view.tree,
            (item) => item["aria-label"] === "Clear search",
        );
        (clear?.props.onClick as () => void)();
        view.rerender();
        expect(
            findElement(view.tree, (item) => item.role === "combobox")?.props
                .value,
        ).toBe("");
        view.type("weekly");
        view.leave(true);

        expect(props.onApplyFilter).not.toHaveBeenCalled();
        expect(props.onOpenRecording).not.toHaveBeenCalled();
        expect(props.onOpenChange.mock.calls).toEqual([[false]]);
    });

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

    it("returns focus to the opener on Escape, not after a press outside", () => {
        const opener = new TestElement();
        testDocument.activeElement = opener;
        const { props, view } = renderOpenable(true);

        view.leave(false);
        expect(props.onOpenChange).toHaveBeenCalledWith(false);
        expect(opener.focus).not.toHaveBeenCalled();
        view.leave(true);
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
            findElement(
                view.tree,
                (item) => item["data-part"] === "library-search-message",
            )?.props["data-state"];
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
        expect(input()?.["aria-expanded"]).toBe(true);
        expect(press("ArrowDown")).toBe("library-search-result-1");
        expect(press("ArrowDown")).toBe("library-search-result-1");
        expect(press("ArrowUp")).toBe("library-search-result-0");
        press("ArrowDown");
        press("Enter", true);
        expect(props.onOpenRecording).not.toHaveBeenCalled();
        press("Enter");
        expect(props.onOpenRecording).toHaveBeenCalledWith("rec-2");
        // The next search starts empty.
        expect(input()?.value).toBe("");
    });

    it("locks the search and reports progress while the index is rebuilt", async () => {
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
        const progress = findElement(
            view.tree,
            (props) => props.valueText === "Rebuilding search index",
        );
        const scopeItem = findElement(
            view.tree,
            (props) => props["data-scope"] === "all",
        );

        expect(input?.props["aria-disabled"]).toBe(true);
        expect(input?.props.readOnly).toBe(true);
        expect(scopeItem?.props.disabled).toBe(true);
        expect(progress?.props).toMatchObject({ max: 5, value: 2 });
    });
});
