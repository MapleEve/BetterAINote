import type { ComponentProps } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { RecordingTag } from "@/lib/recording-tags";

type CapturedButton = ComponentProps<"button"> & {
    "data-control"?: string;
    "data-tag-id"?: string;
};

let capturedButtons: CapturedButton[] = [];
let runtime: Awaited<ReturnType<typeof loadRuntime>>;

async function loadRuntime() {
    const React = await import("react");
    vi.doMock("@/components/ui/button", async (importOriginal) => {
        const actual =
            await importOriginal<typeof import("@/components/ui/button")>();
        return {
            ...actual,
            Button: (props: ComponentProps<typeof actual.Button>) => {
                capturedButtons.push(props as CapturedButton);
                return React.createElement(actual.Button, props);
            },
        };
    });
    // Every control that can be pressed ends up in the same list.
    vi.doMock("@/components/ui/icon-button", async (importOriginal) => {
        const actual =
            await importOriginal<
                typeof import("@/components/ui/icon-button")
            >();
        return {
            ...actual,
            IconButton: (props: ComponentProps<typeof actual.IconButton>) => {
                capturedButtons.push(props as CapturedButton);
                return React.createElement(actual.IconButton, props);
            },
        };
    });
    vi.doMock("@/components/business/tag-choice", async (importOriginal) => {
        const actual =
            await importOriginal<
                typeof import("@/components/business/tag-choice")
            >();
        return {
            ...actual,
            TagChoice: (props: ComponentProps<typeof actual.TagChoice>) => {
                capturedButtons.push({
                    ...props,
                    "data-control": "recording-tag-toggle",
                } as CapturedButton);
                return React.createElement(actual.TagChoice, props);
            },
        };
    });
    const [{ renderToStaticMarkup }, { LanguageProvider }, manager] =
        await Promise.all([
            import("react-dom/server"),
            import("@/components/language-provider"),
            import("@/features/recordings/components/recording-tag-manager"),
        ]);
    return { LanguageProvider, React, renderToStaticMarkup, ...manager };
}

const review: RecordingTag = {
    color: "blue",
    icon: "grid",
    id: "tag-review",
    name: "Review",
    recordingCount: 3,
};
const followUp: RecordingTag = {
    color: "orange",
    icon: "clock",
    id: "tag-follow-up",
    name: "Follow up",
    recordingCount: 0,
};

function renderPanel({
    availableTags = [review, followUp],
    language = "zh-CN",
    loadError,
    onAvailableTagsChange = vi.fn(),
    onClose = vi.fn(),
    onRecordingTagsChange = vi.fn(),
    tags = [review],
}: {
    availableTags?: RecordingTag[];
    language?: "en" | "zh-CN";
    loadError?: string;
    onAvailableTagsChange?: (tags: RecordingTag[]) => void;
    onClose?: () => void;
    onRecordingTagsChange?: (recordingId: string, tags: RecordingTag[]) => void;
    tags?: RecordingTag[];
} = {}) {
    capturedButtons = [];
    const { LanguageProvider, React, RecordingTagManagerPanel } = runtime;
    return runtime.renderToStaticMarkup(
        React.createElement(
            LanguageProvider,
            { children: undefined, language },
            React.createElement(RecordingTagManagerPanel, {
                availableTags,
                loadError,
                onAvailableTagsChange,
                onClose,
                onRecordingTagsChange,
                recording: {
                    id: "recording-1",
                    tags,
                } as unknown as Parameters<
                    typeof RecordingTagManagerPanel
                >[0]["recording"],
            }),
        ),
    );
}

function jsonResponse(body: unknown, status = 200) {
    return new Response(JSON.stringify(body), {
        headers: { "Content-Type": "application/json" },
        status,
    });
}

function findButton(predicate: (button: CapturedButton) => boolean) {
    const button = capturedButtons.find(predicate);
    expect(button).toBeDefined();
    return button as CapturedButton;
}

beforeAll(async () => {
    runtime = await loadRuntime();
});

afterEach(() => {
    vi.unstubAllGlobals();
});

describe("recording tag manager popover", () => {
    it("renders the SOT default sections with selected chips and pressed catalog toggles", () => {
        const html = renderPanel();

        expect(html).toMatch(
            /<div(?=[^>]*data-panel="recording-tag-manager")(?=[^>]*data-state="ready")[^>]*>/,
        );
        expect(html).toContain("管理标签");
        expect(html).toContain("已选 · 1");
        expect(html).toContain("全部标签");
        expect(html).toContain("新建标签");
        expect(html).toMatch(
            /<button(?=[^>]*data-control="recording-tag-toggle")(?=[^>]*data-tag-id="tag-review")(?=[^>]*aria-pressed="true")[^>]*>/,
        );
        expect(html).toMatch(
            /<button(?=[^>]*data-control="recording-tag-toggle")(?=[^>]*data-tag-id="tag-follow-up")(?=[^>]*aria-pressed="false")[^>]*>/,
        );
        expect(html).toContain('aria-label="移除 Review"');
        expect(html).toContain('placeholder="新建标签…"');
        expect(html).toContain('aria-label="紫"');
        expect(html).toContain('aria-label="麦克风"');
    });

    it("renders the empty catalog state and an empty selection hint", () => {
        const emptyHtml = renderPanel({ availableTags: [], tags: [] });
        expect(emptyHtml).toMatch(/data-state="empty"/);
        expect(emptyHtml).toContain("还没有任何标签");
        expect(emptyHtml).toContain("在下方为这条录音创建第一个标签。");

        const noneSelectedHtml = renderPanel({ tags: [] });
        expect(noneSelectedHtml).toContain("已选 · 0");
        expect(noneSelectedHtml).toContain("还没有为这条录音添加标签");
    });

    it("shows load errors as an alert and keeps the panel in the error state", () => {
        const html = renderPanel({ loadError: "标签目录暂时不可用" });
        expect(html).toMatch(/data-state="error"/);
        expect(html).toMatch(
            /<div[^>]*role="alert"[^>]*>[\s\S]*标签目录暂时不可用/,
        );
    });

    it("localizes chrome without translating user tag names", () => {
        const html = renderPanel({ language: "en" });
        expect(html).toContain("Manage tags");
        expect(html).toContain("Selected · 1");
        expect(html).toContain("All tags");
        expect(html).toContain('aria-label="Remove Review"');
        expect(html).toContain("Follow up");
        expect(html).not.toMatch(/[\p{Script=Han}]/u);
    });

    it("toggles a catalog tag through the real assignment endpoint and updates counts", async () => {
        const onRecordingTagsChange = vi.fn();
        const onAvailableTagsChange = vi.fn();
        const fetchMock = vi.fn().mockResolvedValue(
            jsonResponse({
                tags: [
                    { ...review, recordingCount: undefined },
                    { ...followUp, recordingCount: undefined },
                ],
            }),
        );
        vi.stubGlobal("fetch", fetchMock);
        vi.stubGlobal("requestAnimationFrame", (callback: () => void) => {
            callback();
            return 0;
        });

        renderPanel({ onAvailableTagsChange, onRecordingTagsChange });
        findButton(
            (button) =>
                button["data-control"] === "recording-tag-toggle" &&
                button["data-tag-id"] === "tag-follow-up",
        ).onClick?.({} as never);

        await vi.waitFor(() =>
            expect(onRecordingTagsChange).toHaveBeenCalledOnce(),
        );
        expect(fetchMock).toHaveBeenCalledWith(
            "/api/recordings/recording-1/tags",
            expect.objectContaining({
                body: JSON.stringify({
                    tagIds: ["tag-review", "tag-follow-up"],
                }),
                method: "PUT",
            }),
        );
        expect(onRecordingTagsChange.mock.calls[0]?.[1]).toEqual([
            { color: "blue", icon: "grid", id: "tag-review", name: "Review" },
            {
                color: "orange",
                icon: "clock",
                id: "tag-follow-up",
                name: "Follow up",
            },
        ]);
        expect(onAvailableTagsChange).toHaveBeenCalledWith([
            review,
            { ...followUp, recordingCount: 1 },
        ]);
    });

    it("removes a selected chip and leaves parent state untouched when saving fails", async () => {
        const onRecordingTagsChange = vi.fn();
        const onAvailableTagsChange = vi.fn();
        const fetchMock = vi
            .fn()
            .mockResolvedValue(
                jsonResponse({ error: "Failed to update recording tags" }, 500),
            );
        vi.stubGlobal("fetch", fetchMock);

        renderPanel({ onAvailableTagsChange, onRecordingTagsChange });
        findButton(
            (button) => button["aria-label"] === "移除 Review",
        ).onClick?.({} as never);

        await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
        expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({
            body: JSON.stringify({ tagIds: [] }),
            method: "PUT",
        });
        await Promise.resolve();
        expect(onRecordingTagsChange).not.toHaveBeenCalled();
        expect(onAvailableTagsChange).not.toHaveBeenCalled();
    });

    it("closes through the header close button", () => {
        const onClose = vi.fn();
        renderPanel({ onClose });
        findButton(
            (button) => button["aria-label"] === "关闭标签管理",
        ).onClick?.({} as never);
        expect(onClose).toHaveBeenCalledOnce();
    });

    it("maps state and conflict errors to SOT states and copy keys", async () => {
        const { RecordingTagRequestError } = await import(
            "@/services/recording-tags"
        );
        const { recordingTagErrorKey, resolveRecordingTagManagerState } =
            runtime;

        expect(
            resolveRecordingTagManagerState({
                catalogSize: 2,
                hasError: true,
                pending: true,
                view: "manage",
            }),
        ).toBe("saving");
        expect(
            resolveRecordingTagManagerState({
                catalogSize: 2,
                hasError: true,
                pending: false,
                view: "delete",
            }),
        ).toBe("error");
        expect(
            resolveRecordingTagManagerState({
                catalogSize: 2,
                hasError: false,
                pending: false,
                view: "delete",
            }),
        ).toBe("delete-confirm");
        expect(
            resolveRecordingTagManagerState({
                catalogSize: 2,
                hasError: false,
                pending: false,
                view: "edit",
            }),
        ).toBe("edit");
        expect(
            resolveRecordingTagManagerState({
                catalogSize: 0,
                hasError: false,
                pending: false,
                view: "manage",
            }),
        ).toBe("empty");
        expect(
            recordingTagErrorKey(
                new RecordingTagRequestError("Tag name already exists", 409),
                "createFailed",
            ),
        ).toBe("duplicateName");
        expect(
            recordingTagErrorKey(
                new RecordingTagRequestError("Tag not found", 404),
                "updateFailed",
            ),
        ).toBe("updateFailed");
        expect(recordingTagErrorKey(new Error("boom"), "deleteFailed")).toBe(
            "deleteFailed",
        );
    });
});
