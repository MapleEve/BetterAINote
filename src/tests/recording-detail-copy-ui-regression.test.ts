import { readFileSync } from "node:fs";
import path from "node:path";
import type { ComponentProps, ReactElement, ReactNode } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type {
    TranscriptionPanelProps,
    TranscriptionPanelTab,
} from "@/features/dashboard/components/transcription-panel";
import { translate, type UiLanguage } from "@/lib/i18n";
import type { RecordingTag } from "@/lib/recording-tags";
import { serializeRecordingDetailTranscriptionJob } from "@/server/modules/recordings/serialize";
import type { Recording } from "@/types/recording";

const navigateBrowserRoute = vi.hoisted(() => vi.fn());
vi.mock("@/lib/platform/browser-router", () => ({
    navigateBrowserRoute,
    useBrowserRouteController: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

const ROOT = path.join(process.cwd(), "src");

type CapturedButtonProps = ComponentProps<"button"> & {
    "data-control"?: string;
    "data-state"?: string;
    "data-tag-id"?: string;
    "data-testid"?: string;
};

type CapturedSegmentedTabsProps = {
    items: readonly { label: ReactNode; value: string }[];
    onValueChange: (value: string) => void;
    value: string;
};

let capturedButtons: CapturedButtonProps[] = [];
let capturedSegmentedTabs: CapturedSegmentedTabsProps[] = [];

async function installRenderedControlCapture() {
    capturedButtons = [];
    capturedSegmentedTabs = [];
    const React = await import("react");

    vi.doMock("@/components/ui/button", async (importOriginal) => {
        const actual =
            await importOriginal<typeof import("@/components/ui/button")>();

        return {
            ...actual,
            Button: (props: ComponentProps<typeof actual.Button>) => {
                capturedButtons.push(props as CapturedButtonProps);
                return React.createElement(actual.Button, props);
            },
        };
    });
    vi.doMock("@/components/ui/icon-button", async (importOriginal) => {
        const actual =
            await importOriginal<
                typeof import("@/components/ui/icon-button")
            >();

        return {
            ...actual,
            IconButton: (props: ComponentProps<typeof actual.IconButton>) => {
                capturedButtons.push(props as CapturedButtonProps);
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
                capturedButtons.push(props as unknown as CapturedButtonProps);
                return React.createElement(actual.TagChoice, props);
            },
        };
    });
    vi.doMock("@/components/ui/segmented-tabs", async (importOriginal) => {
        const actual =
            await importOriginal<
                typeof import("@/components/ui/segmented-tabs")
            >();

        return {
            ...actual,
            SegmentedTabs: (
                props: ComponentProps<typeof actual.SegmentedTabs>,
            ) => {
                capturedSegmentedTabs.push(props as CapturedSegmentedTabsProps);
                return React.createElement(actual.SegmentedTabs, props);
            },
        };
    });
    vi.doMock("@/components/ui/popover", async (importOriginal) => {
        const actual =
            await importOriginal<typeof import("@/components/ui/popover")>();

        return {
            ...actual,
            PopoverContent: ({
                align: _align,
                alignOffset: _alignOffset,
                avoidCollisions: _avoidCollisions,
                children,
                collisionPadding: _collisionPadding,
                onEscapeKeyDown: _onEscapeKeyDown,
                onInteractOutside: _onInteractOutside,
                onOpenAutoFocus: _onOpenAutoFocus,
                side: _side,
                sideOffset: _sideOffset,
                ...props
            }: ComponentProps<typeof actual.PopoverContent>) =>
                React.createElement("div", props, children),
        };
    });

    return React;
}

async function loadRenderedRuntime() {
    const React = await installRenderedControlCapture();
    const [
        { renderToStaticMarkup },
        { LanguageProvider },
        { ConfirmDialogProvider },
        { AiRenamePreview },
        { AiRenamePanel },
        { RecordingPlayer },
        { TranscriptionPanel },
        { CopyButton },
        { MoreActionsMenu },
        { RenameEditor },
        { RecordingTagManager, RecordingTagManagerPanel },
    ] = await Promise.all([
        import("react-dom/server"),
        import("@/components/language-provider"),
        import("@/components/ui/confirm-dialog"),
        import("@/features/recordings/components/ai-rename-preview"),
        import("@/components/business/ai-rename-panel"),
        import("@/features/recordings/components/recording-player"),
        import("@/features/dashboard/components/transcription-panel"),
        import("@/components/business/copy-button"),
        import("@/components/business/more-actions-menu"),
        import("@/components/business/rename-editor"),
        import("@/features/recordings/components/recording-tag-manager"),
    ]);

    return {
        AiRenamePanel,
        AiRenamePreview,
        ConfirmDialogProvider,
        CopyButton,
        LanguageProvider,
        MoreActionsMenu,
        React,
        RecordingPlayer,
        RecordingTagManager,
        RecordingTagManagerPanel,
        RenameEditor,
        TranscriptionPanel,
        renderToStaticMarkup,
    };
}

let renderedRuntime: Awaited<ReturnType<typeof loadRenderedRuntime>>;

// Compiles two whole pages, which takes most of the default 10 seconds even on
// an idle machine.
beforeAll(async () => {
    renderedRuntime = await loadRenderedRuntime();
}, 60_000);

function transcriptionPanelProps(
    overrides: Partial<TranscriptionPanelProps> = {},
): TranscriptionPanelProps {
    return {
        activeTab: "transcript",
        isTranscriptLoading: false,
        localCopyFeedback: null,
        localCopyState: "ready",
        onActiveTabChange: vi.fn(),
        onCopyLocal: vi.fn(),
        onRetryTranscript: vi.fn(),
        recording: {
            audioUrl: "/api/recordings/recording-1/audio",
            id: "recording-1",
        },
        retranscription: {
            description: "新任务会保持当前转写可见，完成后替换结果。",
            onDismiss: vi.fn(),
            onRequest: vi.fn(),
            onRetry: vi.fn(),
            state: "idle",
            title: "重新转写",
        },
        sourceActions: null,
        sourcePane: null,
        turns: [
            {
                id: "turn-1",
                speakerName: "Maple",
                startMs: 0,
                endMs: 3_000,
                text: "现有逐字稿保持可见。",
            },
        ],
        ...overrides,
    };
}

afterEach(() => {
    capturedButtons = [];
    capturedSegmentedTabs = [];
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

const RECORDING: Recording = {
    audioUrl: "/api/recordings/recording-1/audio",
    duration: 125_000,
    filename: "Weekly sync",
    filesize: 1_024_000,
    hasAudio: true,
    id: "recording-1",
    providerDeviceId: "device-1",
    sourceProvider: "ticnote",
    sourceRecordingId: "source-1",
    startTime: "2026-05-01T10:00:00.000Z",
    tags: [],
    upstreamDeleted: false,
};

/** Every element of a tree that was built without rendering it. */
function elementsOf(node: unknown): ReactElement<Record<string, unknown>>[] {
    if (Array.isArray(node)) return node.flatMap(elementsOf);
    if (!node || typeof node !== "object" || !("props" in node)) return [];
    const element = node as ReactElement<Record<string, unknown>>;
    return [element, ...elementsOf(element.props.children)];
}

function readSource(relativePath: string) {
    return readFileSync(path.join(ROOT, relativePath), "utf8");
}

describe("recording detail copy and title action UI regressions", () => {
    it("omits failed transcription job internals from recording detail UI", () => {
        expect(
            serializeRecordingDetailTranscriptionJob({
                recordingId: "rec-1",
                status: "failed",
                remoteStatus: "failed",
                lastError:
                    "upstream 500 token=secret-token cookie=session recording id rec-raw",
                providerJobId: "remote-job-1",
                submissionState: null,
                requestedAt: new Date("2026-05-30T23:50:00.000Z"),
                completedAt: new Date("2026-05-31T00:00:00.000Z"),
                updatedAt: new Date("2026-05-31T00:00:00.000Z"),
            }),
        ).toEqual({
            status: "failed",
            remoteStatus: "failed",
            requestedAt: "2026-05-30T23:50:00.000Z",
            completedAt: "2026-05-31T00:00:00.000Z",
            failureReason: "service-failed",
        });
    });

    it("keeps browser clipboard writes behind the platform helper with a non-secure fallback", () => {
        const clipboard = readSource("lib/platform/clipboard.ts");

        expect(clipboard).toContain("navigator.clipboard?.writeText");
        expect(clipboard).toContain('document.execCommand("copy")');
        expect(clipboard).toContain("Clipboard text is empty");
    });

    it("keeps transcript copy actions disabled when no display text is available", async () => {
        const {
            LanguageProvider,
            React,
            TranscriptionPanel,
            renderToStaticMarkup,
        } = renderedRuntime;
        const onCopyLocal = vi.fn();

        const dashboardEmptyHtml = renderToStaticMarkup(
            React.createElement(
                LanguageProvider,
                null,
                React.createElement(
                    TranscriptionPanel,
                    transcriptionPanelProps({
                        localCopyState: "missing",
                        onCopyLocal,
                        turns: [],
                    }),
                ),
            ),
        );

        expect(dashboardEmptyHtml).toMatch(
            /<section[^>]*aria-label="转写与说话人"/,
        );
        expect(dashboardEmptyHtml).toMatch(
            /<button(?=[^>]*data-control="copy-local-transcript")(?=[^>]*data-state="missing")(?=[^>]*disabled="")(?=[^>]*aria-busy="false")[^>]*>/,
        );
        expect(dashboardEmptyHtml).toMatch(
            /<section(?=[^>]*role="tabpanel")(?=[^>]*data-tab-pane="transcript")(?=[^>]*data-state="empty")[^>]*>/,
        );

        const disabledCopyButton = capturedButtons.find(
            (button) => button["data-control"] === "copy-local-transcript",
        );
        expect(disabledCopyButton?.disabled).toBe(true);
        expect(onCopyLocal).not.toHaveBeenCalled();

        renderToStaticMarkup(
            React.createElement(
                LanguageProvider,
                null,
                React.createElement(
                    TranscriptionPanel,
                    transcriptionPanelProps({ onCopyLocal }),
                ),
            ),
        );
        const readyCopyButton = capturedButtons
            .filter(
                (button) => button["data-control"] === "copy-local-transcript",
            )
            .at(-1);
        expect(readyCopyButton?.disabled).toBe(false);
        expect(readyCopyButton?.onClick).toBeTypeOf("function");
        (readyCopyButton?.onClick as (() => void) | undefined)?.();
        expect(onCopyLocal).toHaveBeenCalledOnce();
    });

    it("keeps source report copy states explicit without dumping raw detail payloads", async () => {
        const { LanguageProvider, React, CopyButton, renderToStaticMarkup } =
            renderedRuntime;
        const copyTranscript = vi.fn();
        const copyReport = vi.fn();
        type CopyButtonProps = ComponentProps<typeof CopyButton>;
        const labels = { failedLabel: "复制失败", successLabel: "已复制" };

        const html = renderToStaticMarkup(
            React.createElement(
                LanguageProvider,
                null,
                React.createElement(
                    "section",
                    null,
                    React.createElement(CopyButton, {
                        ...labels,
                        children: "复制来源转写",
                        "data-control": "copy-missing",
                        disabled: true,
                        feedback: null,
                        onClick: copyTranscript,
                    } as CopyButtonProps),
                    React.createElement(CopyButton, {
                        ...labels,
                        children: "复制来源转写",
                        "data-control": "copy-ready",
                        feedback: null,
                        onClick: copyTranscript,
                    } as CopyButtonProps),
                    React.createElement(CopyButton, {
                        ...labels,
                        children: "复制来源报告",
                        "data-control": "copy-ok",
                        feedback: "ok",
                        onClick: copyReport,
                    } as CopyButtonProps),
                    React.createElement(CopyButton, {
                        ...labels,
                        children: "复制来源报告",
                        "data-control": "copy-err",
                        feedback: "err",
                        onClick: copyReport,
                    } as CopyButtonProps),
                ),
            ),
        );

        expect(html).not.toMatch(/<(?:pre|code)\b/);
        const copyButton = (control: string) =>
            html.match(
                new RegExp(
                    `<button(?=[^>]*data-control="${control}")[^>]*>[\\s\\S]*?</button>`,
                ),
            )?.[0] ?? "";
        expect(copyButton("copy-missing")).toContain('disabled=""');
        expect(copyButton("copy-ready")).toContain("复制来源转写");
        expect(copyButton("copy-ready")).not.toContain("disabled");
        // The outcome replaces the label and is read out.
        for (const [control, text] of [
            ["copy-ok", "已复制"],
            ["copy-err", "复制失败"],
        ]) {
            expect(copyButton(control)).toContain(text);
            expect(copyButton(control)).toContain('aria-live="polite"');
        }

        for (const control of ["copy-ready", "copy-ok"]) {
            const button = capturedButtons.find(
                (item) => item["data-control"] === control,
            );
            (button?.onClick as (() => void) | undefined)?.();
        }
        expect(copyTranscript).toHaveBeenCalledOnce();
        expect(copyReport).toHaveBeenCalledOnce();
    });

    it("keeps dashboard transcription panel on SOT retx and detail tabs", async () => {
        const {
            LanguageProvider,
            React,
            TranscriptionPanel,
            renderToStaticMarkup,
        } = renderedRuntime;
        const onActiveTabChange = vi.fn();
        const sourcePane = React.createElement(
            "div",
            { "data-testid": "rendered-source-pane" },
            "来源报告内容",
        );

        const transcriptHtml = renderToStaticMarkup(
            React.createElement(
                LanguageProvider,
                null,
                React.createElement(
                    TranscriptionPanel,
                    transcriptionPanelProps({
                        activeTab: "transcript",
                        onActiveTabChange,
                        sourcePane,
                    }),
                ),
            ),
        );
        const sourceHtml = renderToStaticMarkup(
            React.createElement(
                LanguageProvider,
                null,
                React.createElement(
                    TranscriptionPanel,
                    transcriptionPanelProps({
                        activeTab: "source",
                        onActiveTabChange,
                        sourcePane,
                    }),
                ),
            ),
        );

        expect(transcriptHtml).toMatch(
            /<div(?=[^>]*aria-label="详情标签")(?=[^>]*role="tablist")[^>]*>/,
        );
        for (const label of ["转写", "说话人", "来源详情"]) {
            expect(transcriptHtml).toContain(label);
        }
        expect(transcriptHtml).toMatch(
            /<section(?=[^>]*role="tabpanel")(?=[^>]*data-tab-pane="transcript")(?![^>]*hidden="")[^>]*>/,
        );
        expect(transcriptHtml).toContain("现有逐字稿保持可见。");
        expect(sourceHtml).toMatch(
            /<section(?=[^>]*role="tabpanel")(?=[^>]*data-tab-pane="transcript")(?=[^>]*hidden="")[^>]*>/,
        );
        expect(sourceHtml).toMatch(
            /<section(?=[^>]*role="tabpanel")(?=[^>]*data-tab-pane="source")(?![^>]*hidden="")[^>]*>[\s\S]*data-testid="rendered-source-pane"/,
        );

        const tabs = capturedSegmentedTabs.at(-1);
        expect(tabs?.items.map((item) => item.value)).toEqual([
            "transcript",
            "speakers",
            "source",
        ]);
        tabs?.onValueChange("source");
        expect(onActiveTabChange).toHaveBeenCalledWith(
            "source" satisfies TranscriptionPanelTab,
        );

        const englishHtml = renderToStaticMarkup(
            React.createElement(
                LanguageProvider,
                { children: undefined, language: "en" },
                React.createElement(
                    TranscriptionPanel,
                    transcriptionPanelProps({
                        activeTab: "transcript",
                        onActiveTabChange,
                        sourcePane,
                        turns: [
                            {
                                id: "turn-en",
                                speakerName: "Maple",
                                text: "User transcript data remains unchanged.",
                            },
                        ],
                        retranscription: {
                            description: translate(
                                "en",
                                "recordingDetail.retx.idleDescription",
                            ),
                            onDismiss: vi.fn(),
                            onRequest: vi.fn(),
                            onRetry: vi.fn(),
                            state: "idle",
                            title: translate(
                                "en",
                                "recordingDetail.retx.idleTitle",
                            ),
                        },
                    }),
                ),
            ),
        );
        expect(englishHtml).toContain('aria-label="Transcript and speakers"');
        expect(englishHtml).toContain('aria-label="Detail tabs"');
        for (const label of ["Transcript", "Speakers", "Source details"]) {
            expect(englishHtml).toContain(label);
        }
        for (const appOwnedChinese of [
            "转写与说话人",
            "详情标签",
            "来源详情",
            "重新转写",
        ]) {
            expect(englishHtml).not.toContain(appOwnedChinese);
        }
    });

    it("renders transcript, retranscription, and speaker states in both UI languages", async () => {
        const {
            LanguageProvider,
            React,
            TranscriptionPanel,
            renderToStaticMarkup,
        } = renderedRuntime;

        const renderPanel = (
            language: UiLanguage,
            overrides: Partial<TranscriptionPanelProps>,
        ) =>
            renderToStaticMarkup(
                React.createElement(
                    LanguageProvider,
                    { children: undefined, language },
                    React.createElement(
                        TranscriptionPanel,
                        transcriptionPanelProps({
                            turns: [],
                            ...overrides,
                        }),
                    ),
                ),
            );

        for (const language of ["zh-CN", "en"] satisfies UiLanguage[]) {
            const idleHtml = renderPanel(language, {
                retranscription: {
                    description: translate(
                        language,
                        "recordingDetail.retx.idleDescription",
                    ),
                    onDismiss: vi.fn(),
                    onRequest: vi.fn(),
                    onRetry: vi.fn(),
                    state: "idle",
                    title: translate(
                        language,
                        "recordingDetail.retx.idleTitle",
                    ),
                },
            });
            expect(idleHtml).toContain(
                translate(language, "transcriptionPanel.transcriptEmptyTitle"),
            );
            expect(idleHtml).toContain(
                translate(
                    language,
                    "transcriptionPanel.transcriptIdleDescription",
                ),
            );

            const unavailableHtml = renderPanel(language, {
                retranscription: {
                    description: translate(
                        language,
                        "recordingDetail.retx.idleDescription",
                    ),
                    disabled: true,
                    onDismiss: vi.fn(),
                    onRequest: vi.fn(),
                    onRetry: vi.fn(),
                    state: "unavailable",
                    title: translate(
                        language,
                        "recordingDetail.retx.idleTitle",
                    ),
                },
            });
            expect(unavailableHtml).toContain(
                translate(language, "recordingDetail.retx.unavailable"),
            );
            expect(unavailableHtml).toContain(
                translate(
                    language,
                    "transcriptionPanel.transcriptUnavailableDescription",
                ),
            );

            for (const state of [
                "queued",
                "running",
                "failed",
                "completed",
            ] as const) {
                const html = renderPanel(language, {
                    retranscription: {
                        description: translate(
                            language,
                            `recordingDetail.retx.${state}Description`,
                        ),
                        onDismiss: vi.fn(),
                        onRequest: vi.fn(),
                        onRetry: vi.fn(),
                        state,
                        title: translate(
                            language,
                            `recordingDetail.retx.${state}Title`,
                        ),
                    },
                });
                expect(html).toMatch(
                    new RegExp(
                        `<div(?=[^>]*data-panel="dashboard-retranscription")(?=[^>]*data-retx-state="${state}")`,
                    ),
                );
                // Only a waiting job may be described as waiting.
                expect(
                    html.includes(
                        translate(
                            language,
                            "transcriptionPanel.transcriptEmptyDescription",
                        ),
                    ),
                ).toBe(state === "queued" || state === "running");
                expect(html).toContain(
                    translate(language, `recordingDetail.retx.${state}Title`),
                );
            }

            const speakerEmptyHtml = renderPanel(language, {
                activeTab: "speakers",
            });
            expect(speakerEmptyHtml).toContain(
                translate(language, "transcriptionPanel.speakerEmptyTitle"),
            );
        }
    });

    it("localizes the dashboard player controls and no-audio presentation", () => {
        const {
            LanguageProvider,
            React,
            RecordingPlayer,
            renderToStaticMarkup,
        } = renderedRuntime;
        const renderPlayer = (
            language: UiLanguage,
            changes: Partial<Recording> = {},
        ) =>
            renderToStaticMarkup(
                React.createElement(
                    LanguageProvider,
                    { children: undefined, language },
                    React.createElement(RecordingPlayer, {
                        recording: { ...RECORDING, ...changes },
                    }),
                ),
            );
        const withoutAudio = { audioUrl: null, hasAudio: false };

        for (const [language, tags, labels] of [
            [
                "zh-CN",
                "标签",
                [
                    "播放进度",
                    "后退 5 秒",
                    "播放",
                    "前进 5 秒",
                    "切换播放倍速",
                    "音量 75",
                ],
            ],
            [
                "en",
                "Tags",
                [
                    "Playback progress",
                    "Back 5 seconds",
                    "Play",
                    "Forward 5 seconds",
                    "Cycle playback speed",
                    "Volume 75",
                ],
            ],
        ] as const) {
            const html = renderPlayer(language);
            expect(html).toContain(`>${tags}<`);
            for (const label of labels) {
                expect(html).toContain(`aria-label="${label}"`);
            }

            for (const [provider, reason] of [
                ["iflyrec", "noAudio"],
                ["ticnote", "audioMissing"],
            ]) {
                const silent = renderPlayer(language, {
                    ...withoutAudio,
                    sourceProvider: provider,
                } as Partial<Recording>);
                for (const part of ["Title", "Description"]) {
                    expect(silent).toContain(
                        translate(
                            language,
                            `recordingDetail.player.${reason}${part}`,
                        ),
                    );
                }
            }
        }
        expect(renderPlayer("en", withoutAudio)).not.toMatch(
            /[\p{Script=Han}]/u,
        );
    });

    it("keeps dashboard detail and source presentation on translated semantic states", () => {
        const transcriptionPanel = readSource(
            "features/dashboard/components/transcription-panel.tsx",
        );
        const detailSources = [
            readSource("features/dashboard/components/detail-actions.tsx"),
            readSource("features/dashboard/components/source-report-view.tsx"),
            readSource("features/recordings/components/ai-rename-preview.tsx"),
        ].join("\n");

        // The page's own strings are asserted where they show, in
        // dashboard-workstation-behaviour.test.ts.
        for (const key of [
            "recordingDetail.emptyTitle",
            "recordingDetail.shell.closeDetail",
        ]) {
            expect(translate("zh-CN", key)).not.toBe(key);
            expect(translate("en", key)).not.toBe(key);
        }
        for (const key of [
            "recordingDetail.shell.moreActions",
            "recordingDetail.ai.reviewHint",
            "sourceReport.errorTitle",
            "sourceReport.transcriptMissing",
            "sourceReport.readOnlySummary",
            "sourceReport.publicMetadata",
            "sourceReport.noLinkedSourceTitle",
        ]) {
            expect(detailSources).toMatch(
                new RegExp(`t\\(\\s*"${key.replaceAll(".", "\\.")}"`),
            );
            expect(translate("zh-CN", key)).not.toBe(key);
            expect(translate("en", key)).not.toBe(key);
        }
        for (const key of [
            "transcriptionPanel.regionLabel",
            "transcriptionPanel.tabsLabel",
            "transcriptionPanel.tabs.transcript",
            "transcriptionPanel.tabs.speakers",
            "transcriptionPanel.tabs.source",
            "transcriptionPanel.speakerEmptyTitle",
        ]) {
            expect(transcriptionPanel).toMatch(
                new RegExp(`t\\(\\s*"${key.replaceAll(".", "\\.")}"`),
            );
            expect(translate("zh-CN", key)).not.toBe(key);
            expect(translate("en", key)).not.toBe(key);
        }
    });

    const renameEditor = (
        overrides: Partial<
            ComponentProps<(typeof renderedRuntime)["RenameEditor"]>
        > = {},
    ) => {
        const props = {
            labels: {
                cancel: "Cancel",
                input: "Title",
                retry: "Retry",
                save: "Save",
                saving: "Saving",
            },
            onCancel: vi.fn(),
            onChange: vi.fn(),
            onSubmit: vi.fn(),
            value: "Weekly sync",
            ...overrides,
        };
        const elements = elementsOf(renderedRuntime.RenameEditor(props));
        const input = elements.find(
            (element) => element.props["aria-label"] === "Title",
        )?.props as Record<string, never>;
        const press = (key: string, isComposing = false) => {
            const preventDefault = vi.fn();
            (input.onKeyDown as (event: unknown) => void)({
                key,
                nativeEvent: { isComposing },
                preventDefault,
            });
            return { handled: preventDefault.mock.calls.length > 0 };
        };
        const button = (label: string) =>
            elements.find(
                (element) =>
                    element.props.children === label &&
                    typeof element.props.onClick === "function",
            )?.props as { onClick: () => void } | undefined;
        return { button, elements, input, press, props };
    };

    it("edits the title with the keyboard and leaves input methods alone", () => {
        const { button, input, press, props } = renameEditor();
        expect(input.autoFocus).toBe(true);
        expect(input.maxLength).toBe(120);

        press("Enter", true);
        press("Escape", true);
        expect(props.onSubmit).not.toHaveBeenCalled();
        expect(props.onCancel).not.toHaveBeenCalled();

        press("Enter");
        button("Save")?.onClick();
        expect(props.onSubmit).toHaveBeenCalledTimes(2);
        press("Escape");
        button("Cancel")?.onClick();
        expect(props.onCancel).toHaveBeenCalledTimes(2);
        (input.onChange as (event: unknown) => void)({
            target: { value: "Next" },
        });
        expect(props.onChange).toHaveBeenCalledWith("Next");
    });

    it("keeps the draft and offers a retry when saving the title failed", () => {
        const { button, elements, input, props } = renameEditor({
            error: "Rename failed",
        });
        const alert = elements.find(
            (element) => element.props.role === "alert",
        );
        expect(alert?.props.children).toBe("Rename failed");
        expect(input["aria-invalid"]).toBe(true);
        expect(input.value).toBe("Weekly sync");
        button("Retry")?.onClick();
        expect(props.onSubmit).toHaveBeenCalledOnce();
    });

    it("does not pretend to cancel a title that is already being saved", () => {
        const { button, elements, input, press, props } = renameEditor({
            saving: true,
        });
        expect(input.readOnly).toBe(true);
        expect(button("Cancel")).toBeUndefined();
        expect(button("Save")).toBeUndefined();
        expect(
            elements.find((element) => element.props.children === "Saving")
                ?.props["aria-live"],
        ).toBe("polite");

        // The request is on its way and will rename the recording anyway.
        // A sheet around the field must not take the key as its own either.
        expect(press("Escape").handled).toBe(true);
        expect(press("Escape", true).handled).toBe(true);
        expect(props.onCancel).not.toHaveBeenCalled();
    });

    it("runs every action of the more-actions menu", () => {
        const run = {
            aiRename: vi.fn(),
            deleteLocal: vi.fn(),
            rename: vi.fn(),
            retranscribe: vi.fn(),
        };
        const labels = {
            aiRename: "AI rename",
            deleteLocal: "Delete local copy",
            open: "More actions",
            rename: "Rename",
            retranscribe: "Retranscribe",
        };
        const menu = (
            overrides: Partial<
                ComponentProps<(typeof renderedRuntime)["MoreActionsMenu"]>
            > = {},
        ) => {
            const elements = elementsOf(
                renderedRuntime.MoreActionsMenu({
                    deleteLocal: { available: true, onRun: run.deleteLocal },
                    labels,
                    onAiRename: run.aiRename,
                    onOpenChange: vi.fn(),
                    onRename: run.rename,
                    open: true,
                    retranscribe: { disabled: false, onRun: run.retranscribe },
                    ...overrides,
                }),
            );
            return (label: string) =>
                elements.find(
                    (element) =>
                        typeof element.props.onSelect === "function" &&
                        [element.props.children].flat().includes(label),
                )?.props as
                    | {
                          children: unknown;
                          disabled?: boolean;
                          onSelect: () => void;
                      }
                    | undefined;
        };

        const item = menu();
        for (const action of [
            "rename",
            "aiRename",
            "retranscribe",
            "deleteLocal",
        ] as const) {
            expect(item(labels[action])?.disabled ?? false).toBe(false);
            item(labels[action])?.onSelect();
            expect(run[action]).toHaveBeenCalledOnce();
        }

        // The source owns the original: explain why it cannot be deleted.
        const upstream = menu({
            deleteLocal: {
                available: false,
                hint: "Owned by the source",
                onRun: run.deleteLocal,
            },
            retranscribe: { disabled: true, onRun: run.retranscribe },
        });
        expect(upstream(labels.deleteLocal)?.disabled).toBe(true);
        expect(
            elementsOf(upstream(labels.deleteLocal)?.children).some(
                (element) => element.props.children === "Owned by the source",
            ),
        ).toBe(true);
        expect(upstream(labels.retranscribe)?.disabled).toBe(true);
        expect(
            menu({ retranscribe: null })(labels.retranscribe),
        ).toBeUndefined();
    });

    it("keeps dashboard retranscription states inline without hiding the existing transcript", async () => {
        const {
            LanguageProvider,
            React,
            TranscriptionPanel,
            renderToStaticMarkup,
        } = renderedRuntime;
        const onRequest = vi.fn();
        const onRetry = vi.fn();

        const runningHtml = renderToStaticMarkup(
            React.createElement(
                LanguageProvider,
                null,
                React.createElement(
                    TranscriptionPanel,
                    transcriptionPanelProps({
                        retranscription: {
                            description: "正在等待工作器领取，期间可继续浏览。",
                            onDismiss: vi.fn(),
                            onRequest,
                            onRetry,
                            state: "running",
                            title: "正在重新转写",
                        },
                    }),
                ),
            ),
        );
        const requestButton = capturedButtons
            .filter(
                (button) => button["data-control"] === "retranscribe-recording",
            )
            .at(-1);
        (requestButton?.onClick as (() => void) | undefined)?.();

        const failedHtml = renderToStaticMarkup(
            React.createElement(
                LanguageProvider,
                null,
                React.createElement(
                    TranscriptionPanel,
                    transcriptionPanelProps({
                        retranscription: {
                            description: "原稿未被覆盖，可以重试。",
                            onDismiss: vi.fn(),
                            onRequest,
                            onRetry,
                            state: "failed",
                            title: "本次重新转写失败",
                        },
                    }),
                ),
            ),
        );
        const retryButton = capturedButtons
            .filter(
                (button) => button["data-control"] === "retry-retranscription",
            )
            .at(-1);
        (retryButton?.onClick as (() => void) | undefined)?.();

        expect(runningHtml).toMatch(
            /<div(?=[^>]*role="status")(?=[^>]*aria-live="polite")(?=[^>]*data-panel="dashboard-retranscription")(?=[^>]*data-retx-state="running")[^>]*>/,
        );
        expect(runningHtml).toContain("正在重新转写");
        expect(runningHtml).toContain("现有逐字稿保持可见。");
        expect(failedHtml).toMatch(
            /<div(?=[^>]*role="alert")(?=[^>]*aria-live="assertive")(?=[^>]*data-panel="dashboard-retranscription")(?=[^>]*data-retx-state="failed")[^>]*>/,
        );
        expect(failedHtml).toContain("本次重新转写失败");
        expect(failedHtml).toContain("现有逐字稿保持可见。");
        expect(failedHtml).toMatch(
            /<button[^>]*data-control="retry-retranscription"[^>]*>[\s\S]*重试转写[\s\S]*<[/]button>/,
        );
        expect(onRequest).toHaveBeenCalledOnce();
        expect(onRetry).toHaveBeenCalledOnce();
    });

    it("keeps recording tag creation controls on shadcn buttons", async () => {
        const { React, RecordingTagManager, renderToStaticMarkup } =
            renderedRuntime;

        const html = renderToStaticMarkup(
            React.createElement(RecordingTagManager, {
                availableTags: [],
                onAvailableTagsChange: vi.fn(),
                onRecordingTagsChange: vi.fn(),
                recording: {
                    id: "recording-tag-create",
                    tags: [],
                } as unknown as Parameters<
                    typeof RecordingTagManager
                >[0]["recording"],
            }),
        );

        expect(html).toMatch(
            /<div(?=[^>]*data-panel="recording-tag-manager")(?=[^>]*data-state="empty")[^>]*>/,
        );
        expect(html).toContain("还没有任何标签");
        expect(html).toMatch(
            /<input(?=[^>]*data-control="recording-tag-create-name")(?=[^>]*maxLength="12")[^>]*>/,
        );
        expect(html).toMatch(
            /<button(?=[^>]*data-control="recording-tag-create")(?=[^>]*aria-label="添加标签")[^>]*>[\s\S]*添加[\s\S]*<[/]button>/,
        );

        const createButton = capturedButtons.find(
            (button) => button["data-control"] === "recording-tag-create",
        );
        expect(createButton?.disabled).toBe(true);
        expect(createButton?.type).toBe("button");
    });

    it("keeps recording tag manager on shadcn primitives and semantic tokens", async () => {
        const { React, RecordingTagManager, renderToStaticMarkup } =
            renderedRuntime;
        const tag: RecordingTag = {
            color: "blue",
            icon: "grid",
            id: "tag-review",
            name: "Review",
        };
        const onAvailableTagsChange = vi.fn();
        const onClose = vi.fn();
        const onRecordingTagsChange = vi.fn();
        const fetchMock = vi.fn().mockResolvedValue(
            new Response(JSON.stringify({ tags: [] }), {
                headers: { "Content-Type": "application/json" },
                status: 200,
            }),
        );
        vi.stubGlobal("fetch", fetchMock);
        vi.stubGlobal("requestAnimationFrame", (callback: () => void) => {
            callback();
            return 0;
        });

        const html = renderToStaticMarkup(
            React.createElement(RecordingTagManager, {
                availableTags: [tag],
                loadError: "标签目录暂时不可用",
                onAvailableTagsChange,
                onClose,
                onRecordingTagsChange,
                recording: {
                    id: "recording-tag-manager",
                    tags: [tag],
                } as unknown as Parameters<
                    typeof RecordingTagManager
                >[0]["recording"],
            }),
        );

        expect(html).toMatch(
            /<div(?=[^>]*data-panel="recording-tag-manager")(?=[^>]*data-state="error")[^>]*>/,
        );
        expect(html).toMatch(
            /<div[^>]*role="alert"[^>]*>[\s\S]*标签目录暂时不可用/,
        );
        expect(html).toMatch(
            /<button(?=[^>]*data-control="recording-tag-toggle")(?=[^>]*data-tag-id="tag-review")(?=[^>]*aria-pressed="true")[^>]*>[\s\S]*Review[\s\S]*<[/]button>/,
        );
        expect(html).toContain('aria-label="移除 Review"');
        expect(html).toContain('aria-label="关闭标签管理"');
        expect(html).not.toMatch(/style="[^"]*(?:oklch|color-mix|rgb|#)/);

        const closeButton = capturedButtons.find(
            (button) => button["aria-label"] === "关闭标签管理",
        );
        (closeButton?.onClick as (() => void) | undefined)?.();
        expect(onClose).toHaveBeenCalledOnce();

        const toggleButton = capturedButtons.find(
            (button) => button["data-tag-id"] === "tag-review",
        );
        expect(toggleButton?.onClick).toBeTypeOf("function");
        (toggleButton?.onClick as (() => void) | undefined)?.();

        await vi.waitFor(() => {
            expect(fetchMock).toHaveBeenCalledWith(
                "/api/recordings/recording-tag-manager/tags",
                expect.objectContaining({
                    body: JSON.stringify({ tagIds: [] }),
                    method: "PUT",
                }),
            );
            expect(onRecordingTagsChange).toHaveBeenCalledWith(
                "recording-tag-manager",
                [],
            );
        });
        expect(onAvailableTagsChange).toHaveBeenCalledWith([
            { ...tag, recordingCount: 0 },
        ]);
    });

    it("localizes tag management and AI rename review without translating user content", () => {
        const {
            AiRenamePanel,
            AiRenamePreview,
            LanguageProvider,
            React,
            RecordingTagManagerPanel,
            renderToStaticMarkup,
        } = renderedRuntime;
        const tag: RecordingTag = {
            color: "blue",
            icon: "grid",
            id: "tag-review",
            name: "Review",
        };
        const renderTagManager = (language: UiLanguage) =>
            renderToStaticMarkup(
                React.createElement(
                    LanguageProvider,
                    { children: undefined, language },
                    React.createElement(RecordingTagManagerPanel, {
                        availableTags: [tag],
                        onAvailableTagsChange: vi.fn(),
                        onClose: vi.fn(),
                        onRecordingTagsChange: vi.fn(),
                        recording: {
                            id: "recording-tag-i18n",
                            tags: [tag],
                        } as unknown as Parameters<
                            typeof RecordingTagManagerPanel
                        >[0]["recording"],
                    }),
                ),
            );
        /** The popover needs a page to open in; its content does not. */
        const AiReview = () => {
            const popover = AiRenamePreview({
                applying: false,
                onApply: vi.fn(),
                onClose: vi.fn(),
                onRegenerate: vi.fn(),
                open: true,
                originalTitle: "Original user title",
                state: "review",
                suggestion: "Generated user title",
            });
            return React.createElement(AiRenamePanel, popover.props);
        };
        const renderAiReview = (language: UiLanguage) =>
            renderToStaticMarkup(
                React.createElement(
                    LanguageProvider,
                    { children: undefined, language },
                    React.createElement(AiReview),
                ),
            );

        const chineseTagHtml = renderTagManager("zh-CN");
        expect(chineseTagHtml).toContain("管理标签");
        expect(chineseTagHtml).toContain("已选 · 1");
        expect(chineseTagHtml).toContain("全部标签");
        expect(chineseTagHtml).toContain('aria-label="移除 Review"');
        expect(chineseTagHtml).toContain('aria-label="关闭标签管理"');
        const chineseAiHtml = renderAiReview("zh-CN");
        expect(chineseAiHtml).toContain("复核确认");
        expect(chineseAiHtml).toContain("原标题");
        expect(chineseAiHtml).toContain("新标题");

        const englishTagHtml = renderTagManager("en");
        expect(englishTagHtml).toContain("Manage tags");
        expect(englishTagHtml).toContain("Selected · 1");
        expect(englishTagHtml).toContain("All tags");
        expect(englishTagHtml).toContain('aria-label="Remove Review"');
        expect(englishTagHtml).toContain('aria-label="Close tag manager"');
        expect(englishTagHtml).toContain("Review");
        expect(englishTagHtml).not.toMatch(/[\p{Script=Han}]/u);

        const englishAiHtml = renderAiReview("en");
        expect(englishAiHtml).toContain("Review and confirm");
        expect(englishAiHtml).toContain("Original title");
        expect(englishAiHtml).toContain("New title");
        expect(englishAiHtml).toContain("Original user title");
        expect(englishAiHtml).toContain("Generated user title");
        expect(englishAiHtml).not.toMatch(/[\p{Script=Han}]/u);

        const tagManagerSource = readSource(
            "features/recordings/components/recording-tag-manager.tsx",
        );
        const aiRenameSource = readSource(
            "features/recordings/components/ai-rename-preview.tsx",
        );
        expect(tagManagerSource).not.toMatch(/[\p{Script=Han}]/u);
        expect(aiRenameSource).not.toMatch(/[\p{Script=Han}]/u);
        for (const key of [
            "recordingTagManager.assignmentFailed",
            "recordingTagManager.createFailed",
            "recordingTagManager.updateFailed",
            "recordingTagManager.deleteFailed",
            "recordingTagManager.duplicateName",
            "recordingTagManager.color",
            "recordingTagManager.icon",
            "recordingTagManager.emptyDescription",
            "recordingTagManager.deleteDescription",
            "recordingTagManager.colors.blue",
            "recordingTagManager.icons.grid",
            "recordingDetail.ai.reviewState",
            "recordingDetail.ai.originalTitle",
            "recordingDetail.ai.newTitle",
        ]) {
            expect(translate("zh-CN", key)).not.toBe(key);
            expect(translate("en", key)).not.toBe(key);
        }
    });
});
