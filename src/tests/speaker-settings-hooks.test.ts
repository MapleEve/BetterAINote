import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const confirm = vi.hoisted(() => vi.fn<() => Promise<boolean>>());
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));

vi.mock("react", async (importActual) => ({
    ...(await importActual<typeof import("react")>()),
    ...(await import("./helpers/hook-store")).hooks.react,
}));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/components/language-provider", () => ({
    useLanguage: () => ({ language: "zh-CN" }),
}));
vi.mock("@/components/ui/confirm-dialog", () => ({
    useConfirmDialog: () => confirm,
}));

import {
    getNextId,
    useFocusAfterSave,
} from "@/features/settings/use-focus-after-save";
import { useSpeakerProfiles } from "@/features/settings/use-speaker-profiles";
import { useVoiceprints } from "@/features/settings/use-voiceprints";
import { hooks, settle } from "./helpers/hook-store";

type Reply = { body?: unknown; status?: number } | "offline";
type Sent = { body: unknown; method: string; url: string };

/** Answers writes with `replies` in turn, and reads with `list`. */
function serve(list: () => Reply, replies: Reply[] = []) {
    const sent: Sent[] = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
        const isRead = !init?.method;
        if (!isRead) {
            sent.push({
                body: init.body ? JSON.parse(String(init.body)) : null,
                method: init.method ?? "",
                url,
            });
        }
        const reply = isRead ? list() : (replies.shift() ?? {});
        if (reply === "offline") throw new TypeError("Failed to fetch");
        return Response.json(reply.body ?? {}, { status: reply.status ?? 200 });
    });
    return sent;
}

const speaker = (id: string, displayName: string) => ({
    assignmentCount: 0,
    createdAt: "",
    displayName,
    id,
    updatedAt: "",
    voiceprintRef: null,
});
const followupFailed = (mutation: string): Reply => ({
    body: {
        code: "SPEAKER_PROFILE_WRITE_COMMITTED_INDEX_FOLLOWUP_FAILED",
        retry: { mutation, profileId: "token" },
    },
    status: 503,
});

beforeEach(() => {
    hooks.reset();
    confirm.mockResolvedValue(true);
});
afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
});

describe("saved speakers in the settings", () => {
    const lin = speaker("a", "林梅");
    const current = () => hooks.render(() => useSpeakerProfiles());
    const open = async () => {
        current();
        await settle();
        return current();
    };
    const profiles = (...items: unknown[]): Reply => ({
        body: { profiles: items },
    });

    it("loads the list and says in Chinese why it could not", async () => {
        let reply = profiles(lin);
        serve(() => reply);
        const state = await open();
        expect(state).toMatchObject({
            isLoading: false,
            loadError: null,
            profiles: [lin],
        });

        const message = "本地说话人档案读取失败，请重试。";
        for (const failure of [
            {
                body: { error: "Failed to fetch speaker profiles" },
                status: 500,
            },
            "offline",
        ] as const) {
            reply = failure;
            await state.refreshProfiles();
            expect(current().loadError).toBe(message);
            expect(toast.error).toHaveBeenLastCalledWith(message);
        }
    });

    it("keeps only the answer of the latest load", async () => {
        const answers: Array<(value: Response) => void> = [];
        vi.stubGlobal(
            "fetch",
            () =>
                new Promise<Response>((resolve) => {
                    answers.push(resolve);
                }),
        );
        const state = current();
        void state.refreshProfiles();
        answers[1]?.(Response.json({ profiles: [lin] }));
        await settle();
        answers[0]?.(Response.json({ profiles: [] }));
        await settle();
        expect(current()).toMatchObject({ isLoading: false, profiles: [lin] });
    });

    it("adds a trimmed name and clears the field only once it is stored", async () => {
        const sent = serve(
            () => profiles(lin),
            [{ body: { error: "名称已被使用" }, status: 409 }, "offline", {}],
        );
        let state = await open();
        expect(await state.createProfile()).toBe(false);
        expect(toast.error).toHaveBeenLastCalledWith("必须填写说话人名称");
        expect(sent).toEqual([]);

        state.setNewName("  周航 ");
        for (const message of ["名称已被使用", "创建说话人档案失败"]) {
            state = current();
            expect(await state.createProfile()).toBe(false);
            expect(toast.error).toHaveBeenLastCalledWith(message);
            expect(current()).toMatchObject({
                newName: "  周航 ",
                savingId: null,
            });
        }

        const adding = current().createProfile();
        expect(current().savingId).toBe("new");
        expect(await adding).toBe(true);
        expect(current()).toMatchObject({ newName: "", savingId: null });
        expect(sent.at(-1)).toEqual({
            body: { displayName: "周航" },
            method: "POST",
            url: "/api/speakers/profiles",
        });
    });

    it("renames a speaker and reports whether the name was stored", async () => {
        const sent = serve(
            () => profiles(lin),
            [
                {},
                { body: { error: "Speaker profile not found" }, status: 404 },
                "offline",
            ],
        );
        const state = await open();
        expect(await state.renameProfile(lin, "  ")).toBe(false);
        expect(sent).toEqual([]);

        const renaming = state.renameProfile(lin, " 林梅二 ");
        expect(current().savingId).toBe("a");
        expect(await renaming).toBe(true);
        expect(sent).toEqual([
            {
                body: { displayName: "林梅二" },
                method: "PATCH",
                url: "/api/speakers/profiles/a",
            },
        ]);
        for (const message of [
            "这个说话人已不存在，请刷新后重试。",
            "更新说话人档案失败",
        ]) {
            expect(await state.renameProfile(lin, "x")).toBe(false);
            expect(toast.error).toHaveBeenLastCalledWith(message);
        }
        expect(current().savingId).toBeNull();
    });

    it("deletes only after the question is confirmed", async () => {
        const sent = serve(
            () => profiles(),
            [{ body: { error: "Unauthorized" }, status: 401 }, "offline", {}],
        );
        const state = await open();
        confirm.mockResolvedValueOnce(false);
        expect(await state.deleteProfile(lin)).toBe(false);
        expect(sent).toEqual([]);

        for (let attempt = 0; attempt < 2; attempt += 1) {
            expect(await state.deleteProfile(lin)).toBe(false);
            expect(toast.error).toHaveBeenLastCalledWith("删除说话人档案失败");
        }
        expect(await state.deleteProfile(lin)).toBe(true);
        expect(sent.at(-1)).toMatchObject({
            method: "DELETE",
            url: "/api/speakers/profiles/a",
        });
    });

    it.each([
        "create",
        "update",
        "delete",
    ] as const)("treats a stored %s with an open follow-up as done and offers a retry", async (mutation) => {
        const sent = serve(
            () => profiles(lin),
            [followupFailed(mutation), followupFailed(mutation), "offline", {}],
        );
        const state = await open();
        state.setNewName("周航");
        const act = {
            create: () => current().createProfile(),
            delete: () => state.deleteProfile(lin),
            update: () => state.renameProfile(lin, "林梅二"),
        }[mutation];
        expect(await act()).toBe(true);
        const failed = {
            mutation,
            retry: { mutation, profileId: "token" },
        };
        expect(current().failedOperation).toEqual(failed);

        // Still open after a retry that fails the same way, or not at all.
        for (let attempt = 0; attempt < 2; attempt += 1) {
            await current().retryFailedOperation();
            expect(current()).toMatchObject({
                failedOperation: failed,
                isRetrying: false,
            });
        }
        await current().retryFailedOperation();
        expect(current().failedOperation).toBeNull();
        expect(sent.at(-1)).toEqual({
            body: failed.retry,
            method: "POST",
            url: "/api/speakers/profiles/retry",
        });

        const count = sent.length;
        await current().retryFailedOperation();
        expect(sent).toHaveLength(count);
    });

    it("drops a retry the server no longer accepts and says so", async () => {
        serve(
            () => profiles(lin),
            [
                followupFailed("update"),
                {
                    body: { error: "Invalid speaker profile retry operation" },
                    status: 400,
                },
            ],
        );
        const state = await open();
        await state.renameProfile(lin, "林梅二");
        await current().retryFailedOperation();
        expect(current().failedOperation).toBeNull();
        expect(toast.error).toHaveBeenLastCalledWith(
            "这次重试已失效，请刷新后查看当前的说话人。",
        );
    });
});

describe("voiceprints in the settings", () => {
    const voice = {
        createdAt: null,
        displayName: "林梅",
        id: "vp",
        updatedAt: null,
    };
    const current = (revision = 0) =>
        hooks.render(() => useVoiceprints(revision));
    const open = async () => {
        current();
        await settle();
        return current();
    };

    it("reads the library again for a new connection and drops it on failure", async () => {
        let reply: Reply = { body: { available: true, voiceprints: [voice] } };
        serve(() => reply);
        expect(await open()).toMatchObject({
            isAvailable: true,
            isLoading: false,
            voiceprints: [voice],
        });

        reply = { body: { available: false, reason: "Not configured" } };
        current(1);
        await settle();
        expect(current(1)).toMatchObject({
            isAvailable: false,
            unavailableReason: "Not configured",
            voiceprints: [],
        });

        for (const failure of [
            {
                body: { error: "Failed to fetch remote voiceprints" },
                status: 500,
            },
            "offline",
        ] as const) {
            reply = failure;
            await current(1).refreshVoiceprints();
            expect(current(1).loadError).toContain("VoScript 没有响应");
        }
    });

    it("renames and deletes, and keeps failures in Chinese", async () => {
        const sent = serve(
            () => ({ body: { available: true, voiceprints: [voice] } }),
            [
                {},
                { body: { error: "Unknown failure" }, status: 500 },
                "offline",
                { body: { error: "Unknown failure" }, status: 500 },
                "offline",
                {},
            ],
        );
        const state = await open();
        expect(await state.renameVoiceprint(voice, " ")).toBe(false);
        const renaming = state.renameVoiceprint(voice, " 林梅二 ");
        expect(current().savingId).toBe("vp");
        expect(await renaming).toBe(true);
        expect(sent).toEqual([
            {
                body: { displayName: "林梅二" },
                method: "PATCH",
                url: "/api/voiceprints/vp",
            },
        ]);
        for (let attempt = 0; attempt < 2; attempt += 1) {
            expect(await state.renameVoiceprint(voice, "x")).toBe(false);
            expect(toast.error).toHaveBeenLastCalledWith("重命名远端声纹失败");
        }

        confirm.mockResolvedValueOnce(false);
        expect(await state.deleteVoiceprint(voice)).toBe(false);
        expect(sent).toHaveLength(3);
        for (let attempt = 0; attempt < 2; attempt += 1) {
            expect(await state.deleteVoiceprint(voice)).toBe(false);
            expect(toast.error).toHaveBeenLastCalledWith("删除远端声纹失败");
        }
        expect(await state.deleteVoiceprint(voice)).toBe(true);
        expect(sent.at(-1)?.method).toBe("DELETE");
        expect(current().savingId).toBeNull();
    });
});

describe("focus after a save", () => {
    /** A page with these elements; the focus is on `active`. */
    function openPage(ids: string[], active: { lost: boolean }) {
        const focused: string[] = [];
        vi.stubGlobal("document", {
            activeElement: {
                closest: () => null,
                matches: () => active.lost,
            },
            body: {},
            getElementById: (id: string) =>
                ids.includes(id) ? { focus: () => focused.push(id) } : null,
        });
        return focused;
    }
    const render = (isSaving: boolean) =>
        hooks.render(() => useFocusAfterSave(isSaving));

    it("waits for the save, then takes the first target on the page", () => {
        const focused = openPage(["row-input", "heading"], { lost: true });
        render(true)(["row-rename", "row-input", "heading"]);
        render(true);
        expect(focused).toEqual([]);
        render(false);
        render(false);
        expect(focused).toEqual(["row-input"]);
    });

    it("leaves a focus the user has moved", () => {
        const focused = openPage(["heading"], { lost: false });
        render(false)(["heading"]);
        render(false);
        expect(focused).toEqual([]);
    });

    it("finds the row that takes the place of a removed one", () => {
        const items = [{ id: "a" }, { id: "b" }];
        expect(getNextId(items, "a")).toBe("b");
        expect(getNextId(items, "b")).toBeUndefined();
    });
});
