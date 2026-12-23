import React, { type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { translate, type UiLanguage } from "@/lib/i18n";

// The project has no DOM test environment. This keeps hook state per mounted
// component and expands the panel's own components, so tests can press the
// real buttons. EmptyState and Banner are expanded too because they take their
// text and buttons as props; other shared UI primitives stay as elements.
const harness = vi.hoisted(() => {
    type Slot = { value?: unknown; deps?: unknown[]; cleanup?: unknown };
    type Instance = { slots: Slot[]; type: unknown };
    let instances = new Map<string, Instance>();
    let current: Instance | null = null;
    let cursor = 0;
    let effects: (() => void)[] = [];
    let seen = new Set<string>();
    let dirty = false;

    const slot = () => {
        if (!current) throw new Error("hook called outside a render");
        current.slots[cursor] ??= {};
        return current.slots[cursor++];
    };
    const changed = (state: Slot, deps?: unknown[]) =>
        !state.deps ||
        !deps ||
        deps.some((dep, index) => !Object.is(dep, state.deps?.[index]));
    const unmount = (id: string) => {
        for (const state of instances.get(id)?.slots ?? []) {
            if (typeof state.cleanup === "function") state.cleanup();
        }
        instances.delete(id);
    };

    const useEffect = (effect: () => unknown, deps?: unknown[]) => {
        const state = slot();
        if (!changed(state, deps)) return;
        state.deps = deps;
        effects.push(() => {
            if (typeof state.cleanup === "function") state.cleanup();
            state.cleanup = effect();
        });
    };

    return {
        useEffect,
        useLayoutEffect: useEffect,
        isDirty: () => dirty,
        begin() {
            dirty = false;
            seen = new Set();
            effects = [];
        },
        call<T>(id: string, type: (props: never) => T, props: unknown): T {
            if (instances.get(id)?.type !== type) unmount(id);
            const outer = [current, cursor] as const;
            current = instances.get(id) ?? { slots: [], type };
            instances.set(id, current);
            seen.add(id);
            cursor = 0;
            try {
                return type(props as never);
            } finally {
                [current, cursor] = outer;
            }
        },
        commit() {
            for (const id of [...instances.keys()]) {
                if (!seen.has(id)) unmount(id);
            }
            for (const effect of effects) effect();
        },
        reset() {
            for (const id of [...instances.keys()]) unmount(id);
            instances = new Map();
        },
        active: () => current !== null,
        useState(initial: unknown) {
            const state = slot();
            if (!("value" in state)) {
                state.value =
                    typeof initial === "function" ? initial() : initial;
            }
            return [
                state.value,
                (next: unknown) => {
                    const value =
                        typeof next === "function" ? next(state.value) : next;
                    if (!Object.is(value, state.value)) dirty = true;
                    state.value = value;
                },
            ];
        },
        useRef(initial: unknown) {
            const state = slot();
            state.value ??= { current: initial };
            return state.value;
        },
        useCallback(callback: unknown, deps: unknown[]) {
            const state = slot();
            if (changed(state, deps)) {
                state.value = callback;
                state.deps = deps;
            }
            return state.value;
        },
        useSyncExternalStore(_: unknown, read: () => unknown) {
            slot();
            return read();
        },
    };
});

vi.mock("react", async (importOriginal) => {
    const actual = await importOriginal<typeof import("react")>();
    // Outside the harness (static markup) the real hooks run.
    const pick =
        (
            name:
                | "useState"
                | "useRef"
                | "useCallback"
                | "useEffect"
                | "useLayoutEffect"
                | "useSyncExternalStore",
        ) =>
        (...args: unknown[]) =>
            (harness.active()
                ? harness[name]
                : (actual[name] as never as (...values: unknown[]) => unknown))(
                ...(args as [never, never]),
            );
    const hooks = {
        useState: pick("useState"),
        useRef: pick("useRef"),
        useCallback: pick("useCallback"),
        useEffect: pick("useEffect"),
        useLayoutEffect: pick("useLayoutEffect"),
        useSyncExternalStore: pick("useSyncExternalStore"),
    };
    return { ...actual, ...hooks, default: { ...actual, ...hooks } };
});

const ui = vi.hoisted(() => ({ language: "zh-CN" as "zh-CN" | "en" }));
vi.mock("@/components/language-provider", async () => {
    const i18n =
        await vi.importActual<typeof import("@/lib/i18n")>("@/lib/i18n");
    const translators = {
        "zh-CN": (key: string, values?: Record<string, string | number>) =>
            i18n.translate("zh-CN", key, values),
        en: (key: string, values?: Record<string, string | number>) =>
            i18n.translate("en", key, values),
    };
    return {
        useLanguage: () => ({
            language: ui.language,
            t: translators[ui.language],
        }),
    };
});
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import { toast } from "sonner";
import { SpeakerLabelEditor } from "@/features/recordings/components/speaker-label-editor";
import type {
    SpeakerReviewProfile,
    SpeakerReviewSpeaker,
} from "@/services/speaker-review";

type Props = Record<string, unknown> & { children?: ReactNode };
type Node = ReactElement<Props>;

const OWN_COMPONENTS =
    /^(Speaker(?!ReviewSkeleton)|PanelShell|RowShell|StateBlock|MergeSimilar|CreateProfileForm|VoiceprintBadge|EmptyState$|Banner$)/;

function expand(node: unknown, id: string): unknown {
    if (Array.isArray(node)) {
        return node.map((child, index) => {
            const key = (child as Node | null)?.key;
            return expand(child, `${id}/${key ?? index}`);
        });
    }
    if (!React.isValidElement(node)) return node;
    const element = node as Node;
    const type = element.type as unknown;
    if (typeof type === "function" && OWN_COMPONENTS.test(type.name)) {
        const self = `${id}/${type.name}:${element.key ?? ""}`;
        return expand(
            harness.call(
                self,
                type as (props: never) => unknown,
                element.props,
            ),
            self,
        );
    }
    return React.cloneElement(element, {
        children: expand(
            element.props.children,
            `${id}/${element.key ?? ""}`,
        ) as ReactNode,
    });
}

function walk(node: unknown, visit: (element: Node) => void) {
    if (Array.isArray(node)) {
        for (const child of node) walk(child, visit);
    } else if (React.isValidElement(node)) {
        visit(node as Node);
        walk((node as Node).props.children, visit);
    }
}

function text(node: unknown): string {
    if (typeof node === "string" || typeof node === "number") {
        return String(node);
    }
    if (Array.isArray(node)) return node.map(text).join("");
    return React.isValidElement(node)
        ? text((node as Node).props.children)
        : "";
}

/** One mounted editor. Every read renders with the latest state. */
function mount(initial: Parameters<typeof SpeakerLabelEditor>[0]) {
    let props = initial;
    const render = () => {
        let tree: unknown;
        let passes = 0;
        // Like React, render again when an effect changed state.
        do {
            harness.begin();
            tree = expand(
                React.createElement(SpeakerLabelEditor, props),
                "root",
            );
            harness.commit();
            passes += 1;
            if (passes > 10) throw new Error("Endless update loop");
        } while (harness.isDirty());
        return tree;
    };
    const all = (match: Partial<Props>, scope = render()) => {
        const found: Node[] = [];
        walk(scope, (element) => {
            if (
                Object.entries(match).every(
                    ([key, value]) => element.props[key] === value,
                )
            ) {
                found.push(element);
            }
        });
        return found;
    };
    const control = (name: string, scope?: unknown) => {
        const [found] = all({ "data-control": name }, scope ?? render());
        if (!found) throw new Error(`No control "${name}"`);
        return found;
    };
    const row = (labels: string) => {
        const [found] = all({ "data-speaker-labels": labels });
        if (!found) throw new Error(`No row "${labels}"`);
        return found;
    };
    return {
        render,
        has: (match: Partial<Props>) => all(match).length > 0,
        row,
        rowState: (labels: string) => row(labels).props["data-state"],
        rowText: (labels: string) => text(row(labels)),
        panel: () => all({ "data-panel": "speaker-review" })[0],
        text: () => text(render()),
        count: (item: string) => all({ "data-item": item }).length,
        control,
        press(name: string, labels?: string) {
            const button = control(name, labels ? row(labels) : undefined);
            expect(button.props.disabled).not.toBe(true);
            (button.props.onClick as () => void)();
        },
        type(name: string, value: string) {
            const input = control(name);
            (input.props.onChange as (event: unknown) => void)({
                target: { value },
            });
        },
        key(name: string, key: string, isComposing = false) {
            (control(name).props.onKeyDown as (event: unknown) => void)({
                key,
                nativeEvent: { isComposing },
                preventDefault: vi.fn(),
                stopPropagation: vi.fn(),
            });
        },
        update(next: Partial<typeof props>) {
            props = { ...props, ...next };
            render();
        },
    };
}

const profile = (
    id: string,
    displayName: string,
    voiceprintRef: string | null = `voice-${id}`,
): SpeakerReviewProfile => ({
    id,
    displayName,
    voiceprintRef,
    hasVoiceprint: Boolean(voiceprintRef),
});
const speaker = (
    rawLabel: string,
    overrides: Partial<SpeakerReviewSpeaker> = {},
): SpeakerReviewSpeaker => ({
    rawLabel,
    matchedProfileId: null,
    matchedProfileName: null,
    hasVoiceprint: false,
    transcriptName: null,
    sampleSegments: [{ startMs: 1000, endMs: 3000, text: `${rawLabel} says` }],
    hasPlayableSample: true,
    segmentCount: 3,
    totalDurationMs: 30_000,
    suggestion: null,
    ...overrides,
});
const linked = (rawLabel: string, to: SpeakerReviewProfile, more = {}) =>
    speaker(rawLabel, {
        matchedProfileId: to.id,
        matchedProfileName: to.displayName,
        hasVoiceprint: to.hasVoiceprint,
        transcriptName: to.displayName,
        ...more,
    });
const suggests = (rawLabel: string, to: SpeakerReviewProfile, more = {}) =>
    speaker(rawLabel, {
        suggestion: {
            profileId: to.id,
            name: to.displayName,
            voiceprintRef: to.voiceprintRef ?? "",
            similarity: 1.42,
        },
        ...more,
    });

const ADA = profile("ada", "Ada");
const GRACE = profile("grace", "Grace", null);

type Review = {
    speakers: SpeakerReviewSpeaker[];
    profiles?: SpeakerReviewProfile[];
    canEnrollVoiceprint?: boolean;
};
const reply = (body: unknown, status = 200) =>
    ({ ok: status < 400, status, json: async () => body }) as Response;

// Saves are remembered per recording, so every test gets its own.
let REC = "";
let recordingCount = 0;
let reviews: Record<string, Review>;
let onPatch: (body: Record<string, unknown>, url: string) => unknown;
let patches: { url: string; body: Record<string, unknown> }[];

async function settle() {
    for (let index = 0; index < 20; index += 1) await Promise.resolve();
}

async function open(
    review: Review,
    props: Partial<Parameters<typeof SpeakerLabelEditor>[0]> = {},
) {
    reviews[REC] = review;
    const editor = mount({ recordingId: REC, ...props });
    editor.render();
    await settle();
    return editor;
}

beforeEach(() => {
    recordingCount += 1;
    REC = `rec-${recordingCount}`;
    ui.language = "zh-CN";
    reviews = {};
    patches = [];
    onPatch = () => reply({ success: true, speakerMap: {} });
    vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string, init?: RequestInit) => {
            if (init?.method === "PATCH") {
                const body = JSON.parse(String(init.body));
                patches.push({ url, body });
                return onPatch(body, url);
            }
            const id = url.split("/")[3];
            const review = reviews[id];
            return review
                ? reply({ profiles: [], canEnrollVoiceprint: true, ...review })
                : reply({ error: "boom" }, 500);
        }),
    );
});

afterEach(() => {
    harness.reset();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
});

describe("speaker rows", () => {
    it("shows a skeleton first, then who spoke, how much and whether they are linked", async () => {
        reviews[REC] = {
            speakers: [
                linked("S0", ADA, { segmentCount: 9, totalDurationMs: 90_000 }),
                speaker("S1"),
            ],
            profiles: [ADA],
        };
        const editor = mount({ recordingId: REC });

        expect(editor.panel().props["data-state"]).toBe("loading");
        await settle();

        expect(editor.panel().props["data-state"]).toBe("ready");
        expect(editor.text()).toContain("2 位说话人 · 共 12 段");
        expect(editor.rowState("S0")).toBe("linked");
        expect(editor.rowText("S0")).toContain("9 段 · 01:30 总时长 · 已链接");
        expect(editor.rowState("S1")).toBe("no-match");
        expect(editor.rowText("S1")).toContain("没有匹配的已保存说话人");
    });

    it("treats labels linked to the same person as one speaker", async () => {
        const editor = await open({
            speakers: [linked("S0", ADA), linked("S1", ADA), speaker("S2")],
            profiles: [ADA],
        });

        expect(editor.count("speaker-row")).toBe(2);
        expect(editor.rowText("S0,S1")).toContain("6 段 · 01:00 总时长");
    });

    it("does not claim a voiceprint comparison for other transcription engines", async () => {
        const editor = await open({
            speakers: [speaker("S0", { totalDurationMs: null })],
            canEnrollVoiceprint: false,
        });

        expect(editor.rowState("S0")).toBe("unlinked");
        expect(editor.rowText("S0")).toContain("3 段 · 未链接");
        expect(editor.rowText("S0")).not.toContain("总时长");
    });

    it("explains a failed load and can retry it", async () => {
        const editor = mount({ recordingId: REC });
        editor.render();
        await settle();
        expect(editor.panel().props["data-state"]).toBe("error");

        reviews[REC] = { speakers: [speaker("S0")] };
        editor.press("speaker-load-retry");
        expect(editor.panel().props["data-state"]).toBe("loading");
        await settle();
        expect(editor.panel().props["data-state"]).toBe("ready");
    });
});

describe("naming a speaker", () => {
    it("renames with the keyboard and reports the new names", async () => {
        const onSpeakersChanged = vi.fn();
        const editor = await open(
            { speakers: [speaker("S0")] },
            { onSpeakersChanged },
        );
        onPatch = () => {
            const hopper = profile("hopper", "Hopper");
            reviews[REC] = {
                speakers: [linked("S0", hopper)],
                profiles: [hopper],
            };
            return reply({ speakerMap: { S0: "Hopper" } });
        };

        editor.press("speaker-rename", "S0");
        expect(editor.rowState("S0")).toBe("editing");
        editor.type("speaker-name-input", " Hopper ");
        expect(editor.rowText("S0")).toContain("将新建说话人");
        // Confirming an input-method candidate is not a save.
        editor.key("speaker-name-input", "Enter", true);
        expect(patches).toHaveLength(0);
        editor.key("speaker-name-input", "Enter");

        expect(editor.rowState("S0")).toBe("saving");
        expect(editor.rowText("S0")).toContain("Hopper");
        await settle();

        expect(patches).toEqual([
            {
                url: `/api/recordings/${REC}/speakers`,
                body: { rawLabels: ["S0"], profileName: "Hopper" },
            },
        ]);
        expect(onSpeakersChanged).toHaveBeenCalledWith(REC, {
            S0: "Hopper",
        });
        expect(editor.rowState("S0")).toBe("linked");
        expect(toast.success).toHaveBeenCalledWith("说话人标签已更新");
    });

    it("links to a saved speaker picked from the list", async () => {
        const editor = await open({
            speakers: [speaker("S0")],
            profiles: [ADA, GRACE],
        });

        editor.press("speaker-rename", "S0");
        // Everyone is offered until something is typed.
        expect(editor.rowText("S0")).toContain("Grace");
        editor.type("speaker-name-input", "ad");
        expect(editor.rowText("S0")).not.toContain("Grace");
        editor.press("speaker-name-option");
        expect(editor.rowText("S0")).toContain("声纹已就绪");
        editor.press("speaker-name-save");
        await settle();

        expect(patches[0].body).toEqual({
            rawLabels: ["S0"],
            profileId: "ada",
        });
    });

    it("restores the original label when the name is cleared", async () => {
        const editor = await open({
            speakers: [linked("S0", ADA)],
            profiles: [ADA],
        });

        editor.press("speaker-rename", "S0");
        editor.press("speaker-name-clear");
        expect(editor.rowText("S0")).toContain("将恢复原始标签");
        editor.press("speaker-name-save");
        await settle();

        expect(patches[0].body).toEqual({ rawLabels: ["S0"], profileId: null });
    });

    it("saves nothing when the edit is cancelled or changes nothing", async () => {
        const editor = await open({
            speakers: [linked("S0", ADA)],
            profiles: [ADA],
        });

        editor.press("speaker-rename", "S0");
        editor.type("speaker-name-input", "Someone");
        editor.key("speaker-name-input", "Escape");
        expect(editor.rowState("S0")).toBe("linked");
        editor.press("speaker-rename", "S0");
        editor.press("speaker-name-save");
        await settle();

        expect(patches).toEqual([]);
        expect(editor.rowState("S0")).toBe("linked");
    });

    it("treats typing the original label as restoring it", async () => {
        const editor = await open({
            speakers: [speaker("S0", { transcriptName: "Recognized" })],
        });

        editor.press("speaker-rename", "S0");
        editor.type("speaker-name-input", "S0");
        expect(editor.rowText("S0")).toContain("将恢复原始标签");
        editor.press("speaker-name-save");
        await settle();

        expect(patches[0].body).toEqual({ rawLabels: ["S0"], profileId: null });
    });

    it("keeps a saved speaker that is named like the original label", async () => {
        const plain = profile("plain", "S0");
        const editor = await open({
            speakers: [linked("S0", plain), linked("S1", plain), speaker("S2")],
            profiles: [plain],
        });

        editor.press("speaker-rename", "S0,S1");
        editor.press("speaker-name-save");
        await settle();

        expect(patches).toEqual([]);
        expect(editor.rowState("S0,S1")).toBe("linked");
    });

    it("links to a saved speaker that is named like the original label", async () => {
        const plain = profile("plain", "S0");
        const editor = await open({
            speakers: [speaker("S0")],
            profiles: [plain],
        });

        editor.press("speaker-rename", "S0");
        editor.press("speaker-name-option");
        editor.press("speaker-name-save");
        await settle();

        expect(patches[0].body).toEqual({
            rawLabels: ["S0"],
            profileId: "plain",
        });
    });

    it("does not mistake another spelling for the same saved speaker", async () => {
        const editor = await open({
            speakers: [linked("S0", ADA)],
            profiles: [ADA],
        });

        editor.press("speaker-rename", "S0");
        editor.type("speaker-name-input", "ADA");
        editor.press("speaker-name-save");
        await settle();

        expect(patches[0].body).toMatchObject({ profileName: "ADA" });
    });

    it("can save the same name again while the transcript lacks it", async () => {
        const editor = await open({
            speakers: [linked("S0", ADA, { transcriptName: null })],
            profiles: [ADA],
        });

        editor.press("speaker-rename", "S0");
        editor.press("speaker-name-save");
        await settle();

        expect(patches[0].body).toEqual({
            rawLabels: ["S0"],
            profileId: "ada",
        });
    });

    it("sends a double click only once and blocks other rows meanwhile", async () => {
        let finish: (value: Response) => void = () => undefined;
        const editor = await open({
            speakers: [suggests("S0", ADA), linked("S1", GRACE)],
            profiles: [ADA, GRACE],
        });
        onPatch = () =>
            new Promise((resolve) => {
                finish = resolve;
            });

        const link = editor.control("speaker-suggestion-link");
        (link.props.onClick as () => void)();
        (link.props.onClick as () => void)();
        await settle();

        expect(patches).toHaveLength(1);
        expect(
            editor.control("speaker-rename", editor.row("S1")).props.disabled,
        ).toBe(true);
        finish(reply({ speakerMap: {} }));
        await settle();
        expect(
            editor.control("speaker-rename", editor.row("S1")).props.disabled,
        ).toBe(false);
    });

    it("keeps a failed change on its row and sends it again on retry", async () => {
        const editor = await open({ speakers: [speaker("S0")] });
        onPatch = () => reply({ error: "database is locked" }, 500);

        editor.press("speaker-rename", "S0");
        editor.type("speaker-name-input", "Hopper");
        editor.press("speaker-name-save");
        await settle();

        expect(editor.rowState("S0")).toBe("error");
        expect(editor.rowText("S0")).toContain("保存失败 · 请重试");
        expect(editor.text()).not.toContain("database is locked");

        onPatch = () => reply({ speakerMap: { S0: "Hopper" } });
        editor.press("speaker-save-retry");
        await settle();
        expect(patches).toHaveLength(2);
        expect(patches[1]).toEqual(patches[0]);
        expect(editor.rowState("S0")).not.toBe("error");
    });
});

describe("suggested matches", () => {
    it("links the suggestion, or remembers that it is someone else", async () => {
        const editor = await open({
            speakers: [suggests("S0", ADA)],
            profiles: [ADA],
        });
        expect(editor.rowState("S0")).toBe("suggested");
        // The score is not a percentage and must not look like one.
        expect(editor.rowText("S0")).toContain("1.42");
        expect(editor.rowText("S0")).not.toContain("%");

        editor.press("speaker-suggestion-link");
        await settle();
        editor.press("speaker-suggestion-dismiss");
        await settle();

        expect(patches.map((patch) => patch.body)).toEqual([
            { rawLabels: ["S0"], profileId: "ada" },
            { rawLabels: ["S0"], profileId: null, dismissSuggestion: true },
        ]);
    });
});

describe("merging similar speakers", () => {
    it("says so when there is nothing to merge", async () => {
        const editor = await open({ speakers: [speaker("S0"), speaker("S1")] });

        expect(editor.text()).toContain("当前没有可合并的相似说话人");
    });

    it("merges an unlinked speaker into the saved one with the same voiceprint", async () => {
        const editor = await open({
            speakers: [linked("S0", ADA), suggests("S1", ADA)],
            profiles: [ADA],
        });

        expect(editor.count("speaker-merge-candidate")).toBe(1);
        expect(editor.text()).toContain("S1 → Ada");
        editor.press("speaker-merge-confirm");
        await settle();

        // The saved speaker's own label is left as it is.
        expect(patches[0].body).toEqual({
            rawLabels: ["S1"],
            profileId: "ada",
        });
    });

    it("creates the shared speaker when neither side is linked", async () => {
        const unknown = {
            profileId: null,
            name: "Hopper",
            voiceprintRef: "voice-hopper",
            similarity: null,
        };
        const editor = await open({
            speakers: [
                speaker("S0", { suggestion: unknown, segmentCount: 9 }),
                speaker("S1", { suggestion: unknown }),
            ],
        });

        editor.press("speaker-merge-confirm");
        await settle();

        expect(patches[0].body).toEqual({
            rawLabels: ["S0", "S1"],
            profileName: "Hopper",
            voiceprintRef: "voice-hopper",
        });
    });

    it("does not merge people the user linked apart", async () => {
        const editor = await open({
            speakers: [linked("S0", ADA), linked("S1", GRACE)],
            profiles: [ADA, GRACE],
        });

        expect(editor.count("speaker-merge-candidate")).toBe(0);
    });
});

describe("unlinking", () => {
    it("asks first and unlinks every label of the speaker", async () => {
        const editor = await open({
            speakers: [linked("S0", ADA), linked("S1", ADA)],
            profiles: [ADA],
        });

        editor.press("speaker-unlink");
        expect(editor.rowState("S0,S1")).toBe("confirm-unlink");
        expect(editor.rowText("S0,S1")).toContain(
            "解除 Ada 与本段录音的链接后，下次重新转写不会再自动套用此名称。",
        );
        editor.press("speaker-unlink-cancel");
        expect(patches).toEqual([]);
        expect(editor.rowState("S0,S1")).toBe("linked");

        editor.press("speaker-unlink");
        editor.press("speaker-unlink-confirm");
        await settle();
        expect(patches[0].body).toEqual({
            rawLabels: ["S0", "S1"],
            profileId: null,
        });
    });
});

describe("voiceprints", () => {
    it("registers a missing voiceprint for a saved speaker", async () => {
        const editor = await open({
            speakers: [linked("S0", GRACE), linked("S1", ADA)],
            profiles: [ADA, GRACE],
        });

        expect(editor.rowState("S0")).toBe("voiceprint-missing");
        expect(editor.rowText("S0")).toContain("未注册声纹");
        expect(editor.rowText("S1")).toContain("声纹已就绪");
        editor.press("speaker-register-voiceprint");
        await settle();

        expect(patches[0].body).toMatchObject({
            rawLabels: ["S0"],
            profileId: "grace",
        });
    });

    it("saves an unknown speaker as a new profile", async () => {
        const editor = await open({
            speakers: [speaker("S0", { totalDurationMs: 6000 })],
            profiles: [ADA],
        });

        editor.press("speaker-create-profile");
        expect(editor.panel().props["data-state"]).toBe("create-profile");
        expect(editor.text()).toContain("已采集 00:06");
        expect(editor.control("speaker-profile-save").props.disabled).toBe(
            true,
        );
        editor.type("speaker-profile-name", "Hopper");
        const form = () => {
            let found: Node | undefined;
            walk(editor.render(), (element) => {
                if (element.type === "form") found = element;
            });
            return found?.props.onSubmit as (event: unknown) => void;
        };
        form()({ preventDefault: vi.fn() });
        expect(editor.panel().props["data-state"]).toBe("ready");
        expect(editor.rowState("S0")).toBe("saving");
        await settle();

        expect(patches[0].body).toEqual({
            rawLabels: ["S0"],
            profileName: "Hopper",
        });
    });

    it("offers manual naming when the voice service is down", async () => {
        const editor = await open({ speakers: [speaker("S0"), speaker("S1")] });
        onPatch = (body) =>
            body.enrollVoiceprint === false
                ? reply({ speakerMap: {} })
                : reply({ error: "x", code: "VOICEPRINT_UNAVAILABLE" }, 502);
        const rename = async (label: string, name: string) => {
            editor.press("speaker-rename", label);
            editor.type("speaker-name-input", name);
            editor.press("speaker-name-save");
            await settle();
        };

        await rename("S0", "Hopper");
        expect(editor.panel().props["data-state"]).toBe("service-error");
        expect(editor.text()).toContain("你仍可手动编辑说话人名称");

        editor.press("speaker-service-retry");
        await settle();
        expect(editor.panel().props["data-state"]).toBe("service-error");

        editor.press("speaker-manual-mode");
        await settle();
        expect(editor.panel().props["data-state"]).toBe("ready");
        expect(patches.at(-1)?.body).toEqual({
            rawLabels: ["S0"],
            profileName: "Hopper",
            enrollVoiceprint: false,
        });

        // Later edits no longer wait for the voice service.
        await rename("S1", "Lovelace");
        expect(patches.at(-1)?.body.enrollVoiceprint).toBe(false);
        expect(editor.panel().props["data-state"]).toBe("ready");
    });
});

describe("comparing with the original result", () => {
    it("lists every original label and restores a single one", async () => {
        const editor = await open({
            speakers: [
                linked("S0", ADA, { totalDurationMs: 90_000 }),
                linked("S1", ADA),
                speaker("S2", { totalDurationMs: 0 }),
            ],
            profiles: [ADA],
        });

        editor.press("speaker-raw-review");
        expect(editor.count("speaker-row")).toBe(3);
        expect(editor.rowText("S0")).toContain("原始：S0 · 75%");
        expect(
            editor.control("speaker-restore-raw", editor.row("S2")).props
                .disabled,
        ).toBe(true);
        editor.press("speaker-restore-raw", "S1");
        await settle();
        expect(patches[0].body).toEqual({ rawLabels: ["S1"], profileId: null });

        editor.press("speaker-view-back");
        expect(editor.panel().props["data-state"]).toBe("ready");
    });

    it("plays the sample window and stops at its end", async () => {
        const audios: Record<string, unknown>[] = [];
        vi.stubGlobal(
            "Audio",
            class {
                currentTime = 0;
                pause = vi.fn();
                play = vi.fn(async () => undefined);
                constructor(public src: string) {
                    audios.push(this as unknown as Record<string, unknown>);
                }
            },
        );
        const editor = await open({ speakers: [speaker("S0")] });
        editor.press("speaker-raw-review");

        editor.press("speaker-play-sample", "S0");
        const [audio] = audios;
        expect(audio.src).toBe(`/api/recordings/${REC}/audio`);
        const stopWindow = audio.ontimeupdate as () => void;
        (audio.onloadedmetadata as () => void)();
        expect(audio.currentTime).toBe(1);
        expect(audio.play).toHaveBeenCalledOnce();
        expect(editor.rowText("S0")).toContain("停止试听");

        audio.currentTime = 3;
        stopWindow();
        expect(audio.pause).toHaveBeenCalled();
        expect(editor.rowText("S0")).toContain("试听样本");
    });

    it("falls back to the text when nothing can be played", async () => {
        const editor = await open({
            speakers: [speaker("S0", { hasPlayableSample: false })],
        });

        editor.press("speaker-raw-review");
        expect(editor.panel().props["data-state"]).toBe("no-sample");
        editor.press("speaker-review-text");

        expect(editor.panel().props["data-state"]).toBe("raw-review");
        expect(editor.rowText("S0")).toContain("S0 says");
        expect(
            editor.control("speaker-play-sample", editor.row("S0")).props
                .disabled,
        ).toBe(true);
    });
});

describe("switching recordings", () => {
    it("ignores late replies and saves to the recording that was edited", async () => {
        const onSpeakersChanged = vi.fn();
        reviews.other = { speakers: [speaker("OTHER")] };
        let finish: (value: Response) => void = () => undefined;
        const editor = await open(
            { speakers: [suggests("S0", ADA)], profiles: [ADA] },
            { onSpeakersChanged },
        );
        onPatch = () =>
            new Promise((resolve) => {
                finish = resolve;
            });

        editor.press("speaker-suggestion-link");
        editor.update({ recordingId: "other" });
        await settle();
        expect(editor.rowState("OTHER")).toBe("no-match");

        finish(reply({ speakerMap: { S0: "Ada" } }));
        await settle();

        expect(patches.map((patch) => patch.url)).toEqual([
            `/api/recordings/${REC}/speakers`,
        ]);
        expect(onSpeakersChanged).toHaveBeenCalledWith(REC, { S0: "Ada" });
        expect(editor.count("speaker-row")).toBe(1);
        expect(editor.rowState("OTHER")).toBe("no-match");
        // The other recording is not locked by the pending save.
        expect(
            editor.control("speaker-rename", editor.row("OTHER")).props
                .disabled,
        ).toBe(false);
    });

    it("finds a running save again after leaving and coming back", async () => {
        let finish: (value: Response) => void = () => undefined;
        const editor = await open({
            speakers: [suggests("S0", ADA)],
            profiles: [ADA],
        });
        onPatch = () =>
            new Promise((resolve) => {
                finish = resolve;
            });
        editor.press("speaker-suggestion-link");
        harness.reset();

        // The panel opens again while the save is still running.
        const reopened = mount({ recordingId: REC });
        reopened.render();
        await settle();
        expect(reopened.rowState("S0")).toBe("saving");

        reviews[REC] = { speakers: [linked("S0", ADA)], profiles: [ADA] };
        finish(reply({ speakerMap: { S0: "Ada" } }));
        await settle();
        expect(reopened.rowState("S0")).toBe("linked");
        expect(patches).toHaveLength(1);
    });

    it("still offers the retry after leaving and coming back", async () => {
        const editor = await open({ speakers: [suggests("S0", ADA)] });
        onPatch = () => reply({}, 500);
        editor.press("speaker-suggestion-link");
        harness.reset();
        await settle();

        const reopened = mount({ recordingId: REC });
        reopened.render();
        await settle();
        expect(reopened.rowState("S0")).toBe("error");
        onPatch = () => reply({ speakerMap: {} });
        reopened.press("speaker-save-retry");
        await settle();
        expect(patches[1]).toEqual(patches[0]);
    });

    it("drops a slow first load of the previous recording", async () => {
        reviews.other = { speakers: [speaker("OTHER")] };
        let finish: (value: Response) => void = () => undefined;
        const realFetch = fetch;
        vi.stubGlobal("fetch", (url: string, init?: RequestInit) =>
            url.includes(REC)
                ? new Promise((resolve) => {
                      finish = resolve;
                  })
                : realFetch(url, init),
        );
        const editor = mount({ recordingId: REC });
        editor.render();
        editor.update({ recordingId: "other" });
        await settle();
        finish(reply({ speakers: [speaker("S0")], profiles: [] }));
        await settle();

        expect(editor.count("speaker-row")).toBe(1);
        expect(editor.rowState("OTHER")).toBe("no-match");
    });

    it("loads again after a retranscription", async () => {
        const editor = await open(
            { speakers: [speaker("S0")] },
            { refreshKey: "processing" },
        );
        reviews[REC] = { speakers: [speaker("NEW")] };

        editor.update({ refreshKey: "succeeded" });
        await settle();

        expect(editor.count("speaker-row")).toBe(1);
        expect(editor.rowState("NEW")).toBe("no-match");
    });
});

describe("languages and markup", () => {
    it("has no Chinese text in English", async () => {
        ui.language = "en";
        const editor = await open({
            speakers: [
                suggests("S0", ADA),
                linked("S1", GRACE),
                speaker("S2"),
                linked("S3", ADA),
            ],
            profiles: [ADA, GRACE],
        });
        const checkHtml = () => {
            const html = renderToStaticMarkup(
                React.createElement("div", null, editor.render() as ReactNode),
            );
            expect(html).not.toMatch(/[\u4e00-\u9fff]/);
            expect(html).not.toContain("speakerReview.");
            return html;
        };

        expect(checkHtml()).toContain("Link");
        editor.press("speaker-create-profile", "S2");
        checkHtml();
        editor.press("speaker-view-back");
        editor.press("speaker-raw-review");
        checkHtml();
        editor.press("speaker-view-back");
        editor.press("speaker-rename", "S2");
        checkHtml();
    });

    it("translates every speaker string in both languages", () => {
        for (const language of ["zh-CN", "en"] satisfies UiLanguage[]) {
            for (const key of ["mergeTitle", "restoreRaw", "manualMode"]) {
                expect(
                    translate(language, `speakerReview.${key}`),
                ).not.toContain("speakerReview");
            }
        }
    });
});
