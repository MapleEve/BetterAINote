"use client";

import {
    ArrowLeft,
    Check,
    Copy,
    EllipsisVertical,
    FileText,
    Minus,
    Pen,
    RotateCcw,
    Sparkle,
    Trash2,
    X,
} from "lucide-react";
import Image from "next/image";
import {
    type ComponentProps,
    useCallback,
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
} from "react";
import { toast } from "sonner";
import { useLanguage } from "@/components/language-provider";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useConfirmDialog } from "@/components/ui/confirm-dialog";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuShortcut,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
    Empty,
    EmptyContent,
    EmptyDescription,
    EmptyHeader,
    EmptyMedia,
    EmptyTitle,
} from "@/components/ui/empty";
import {
    Field,
    FieldContent,
    FieldDescription,
    FieldTitle,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
    type SegmentedTabItem,
    SegmentedTabs,
} from "@/components/ui/segmented-tabs";
import { SystemBanner } from "@/features/dashboard/components/system-banner";
import {
    aiRenameApplyStep,
    aiRenameFailureFromResponse,
} from "@/features/recordings/ai-rename-flow";
import { AiRenamePreviewCard as AiRenamePreview } from "@/features/recordings/components/ai-rename-preview-card";
import {
    PlayerSourceTag,
    PlayerStatusBadge,
} from "@/features/recordings/components/player-primitives";
import { RecordingPlayer } from "@/features/recordings/components/recording-player";
import { RecordingTagManager } from "@/features/recordings/components/recording-tag-manager";
import {
    type SourceReportAvailabilitySnapshot,
    SourceReportPanel,
} from "@/features/recordings/components/source-report-panel";
import { SpeakerLabelEditor } from "@/features/recordings/components/speaker-label-editor";
import { TranscriptionSection } from "@/features/recordings/components/transcription-section";
import { useTitleGenerationSettingsStore } from "@/features/settings/title-generation-settings-store";
import { isTitleGenerationConfigured } from "@/lib/ai/title-generation-config";
import {
    canRecordingPrivateTranscribe,
    canRecordingRename,
    getPrivateTranscriptionUnavailableMessage,
    getRecordingRenameActionKey,
    getSourceProviderLabel,
    getSourceTabLabel,
} from "@/lib/data-sources/presentation";
import { formatDateTime } from "@/lib/format-date";
import {
    navigateBrowserRoute,
    useBrowserRouteController,
} from "@/lib/platform/browser-router";
import { writeBrowserClipboardText } from "@/lib/platform/clipboard";
import type { RecordingTag } from "@/lib/recording-tags";
import {
    isActiveTranscriptionJob,
    normalizePublicTranscriptionJob,
    type TranscriptionStateResponse,
} from "@/lib/transcription/job-state";
import { cn } from "@/lib/utils";
import {
    pollRecordingTranscription,
    queueRecordingTranscription,
} from "@/services/transcription";
import type { Recording } from "@/types/recording";

interface Transcription {
    text?: string;
    detectedLanguage?: string;
    transcriptionType?: string;
    speakerMap?: Record<string, string> | null;
}

interface TranscriptionJob {
    status: string;
    remoteStatus?: string | null;
    lastError?: string | null;
}

type RenameOperation = {
    operationId: number;
    recordingId: string;
};

const RECORDING_DETAIL_HEADER_CLASS_NAME =
    "flex flex-row items-center gap-2.5 px-1 pt-1 pb-0 data-[state=saving]:pb-px";
const RECORDING_DETAIL_HEADER_TITLE_CLASS_NAME =
    "min-w-0 flex-1 truncate text-xl text-foreground";
const RECORDING_DETAIL_HEADER_TITLE_INPUT_CLASS_NAME = "h-8 min-w-0 flex-1";
const RECORDING_DETAIL_HEADER_LOCAL_BADGE_CLASS_NAME = "ml-1 shrink-0";
const RECORDING_DETAIL_HEADER_STATUS_BADGE_CLASS_NAME = "ml-1 shrink-0";
const RECORDING_DETAIL_AI_RENAME_PANEL_CLASS_NAME =
    "[--card-popover-bg:color-mix(in_srgb,var(--bg-elevated)_92%,transparent)] [--card-popover-footer-bg:rgb(255_255_255_/_0.03)] [--card-popover-shadow:0_18px_44px_rgb(0_0_0_/_0.4)]";
const RECORDING_WORKSTATION_SHELL_CLASS_NAME =
    "grid h-screen min-h-[720px] grid-cols-[264px_1fr] transition-[grid-template-columns] duration-300 ease-out max-[860px]:h-auto max-[860px]:min-h-[100svh] max-[860px]:grid-cols-[minmax(0,1fr)] max-[860px]:overflow-x-clip";
const RECORDING_WORKSTATION_MAIN_CLASS_NAME =
    "flex h-screen min-w-0 flex-col max-[860px]:min-w-0 max-[860px]:max-w-full max-[860px]:box-border";
const RECORDING_WORKSTATION_WORKSPACE_CLASS_NAME =
    "grid flex-1 min-h-0 grid-cols-[380px_1fr] gap-4 px-5 pt-4 pb-5 max-[860px]:min-w-0 max-[860px]:max-w-full max-[860px]:box-border max-[860px]:grid-cols-[minmax(0,1fr)]";
const RECORDING_WORKSTATION_DETAIL_PANEL_CLASS_NAME =
    "flex min-h-0 min-w-0 flex-col gap-4 max-[860px]:max-w-full max-[860px]:box-border";
const RECORDING_WORKSTATION_DETAIL_BODY_CLASS_NAME =
    "flex min-h-0 min-w-0 flex-col gap-4";
const RECORDING_WORKSTATION_SIDEBAR_CLASS_NAME =
    "relative flex flex-col border-r border-border bg-card px-3 pt-4 pb-3 text-card-foreground max-[860px]:hidden";
const RECORDING_DETAIL_LIST_CARD_CLASS_NAME =
    "min-h-0 gap-0 max-[860px]:min-w-0 max-[860px]:max-w-full max-[860px]:box-border";
const RECORDING_DETAIL_LIST_HEADER_CLASS_NAME = "gap-0 border-b px-3 py-3";
const RECORDING_DETAIL_LIST_TITLE_CLASS_NAME = "text-sm";
const RECORDING_DETAIL_LIST_CONTENT_CLASS_NAME = "flex min-h-0 flex-col px-0";
const RECORDING_DETAIL_LIST_ROWS_CLASS_NAME = "flex flex-col gap-0.5 p-1";
const RECORDING_DETAIL_LIST_ROW_CLASS_NAME =
    "grid w-full grid-cols-[1fr_auto] items-center gap-3 rounded-md border border-border bg-secondary px-3 py-2 text-left transition-colors";
const RECORDING_DETAIL_LIST_ROW_BODY_CLASS_NAME = "flex min-w-0 flex-col gap-1";
const RECORDING_DETAIL_LIST_ROW_TITLE_CLASS_NAME =
    "truncate text-sm font-semibold text-foreground";
const RECORDING_DETAIL_LIST_ROW_META_CLASS_NAME =
    "flex flex-wrap items-center gap-2";
const RECORDING_DETAIL_LIST_ROW_DURATION_CLASS_NAME =
    "font-mono text-xs font-medium text-muted-foreground";
const RECORDING_DETAIL_METADATA_CARD_CLASS_NAME = "min-h-0 gap-0";
const RECORDING_DETAIL_METADATA_HEADER_CLASS_NAME =
    "flex items-center gap-3 border-b px-4 py-3";
const RECORDING_DETAIL_METADATA_TITLE_CLASS_NAME = "min-w-0 flex-1 truncate";
const RECORDING_DETAIL_METADATA_BODY_CLASS_NAME =
    "flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-5 pt-4 pb-6";
const RECORDING_SOURCE_RECORD_SHELL_CLASS_NAME = "flex min-h-0 flex-col gap-4";
const RECORDING_SOURCE_RECORD_CARD_CLASS_NAME = "min-h-0 gap-0";
const RECORDING_SOURCE_RECORD_HEADER_CLASS_NAME =
    "flex items-center gap-3 border-b px-4 py-3";
const RECORDING_SOURCE_RECORD_TITLE_CLASS_NAME = "min-w-0 flex-1 truncate";
const RECORDING_SOURCE_RECORD_ACTIONS_CLASS_NAME =
    "ml-auto flex max-w-full grow-0 shrink basis-auto flex-wrap items-center gap-2";
const RECORDING_SOURCE_RECORD_BODY_CLASS_NAME =
    "flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-5 pt-4 pb-6";
const RECORDING_SOURCE_RECORD_TABS_CLASS_NAME = "flex min-w-0";
const RECORDING_SOURCE_RECORD_HINT_CLASS_NAME = "m-0";
const RECORDING_SOURCE_RECORD_PANE_CLASS_NAME = "min-h-0";
const RECORDING_SOURCE_RECORD_EMPTY_CLASS_NAME = "min-h-[280px] flex-1";
const recordingWorkstationTopbarClassNames = {
    topbar: "relative z-[var(--z-topbar)] flex h-14 flex-none flex-row items-center gap-3.5 border-b border-border bg-background/80 px-5 py-3 shadow-none supports-[backdrop-filter]:bg-background/60 max-[860px]:min-w-0 max-[860px]:max-w-full max-[860px]:box-border",
    crumbs: "flex items-center gap-2 text-sm font-medium text-muted-foreground",
    crumb: "text-muted-foreground",
    separator: "text-muted-foreground/60",
    current: "font-semibold text-foreground",
} as const;
const recordingWorkstationBrandClassNames = {
    wrapper: "flex items-center gap-2.5 px-2 pt-1 pb-4",
    image: "size-9 rounded-md",
    name: "text-sm font-semibold text-foreground",
    subtitle: "mt-px text-xs font-medium text-muted-foreground",
} as const;
const recordingWorkstationNavClassNames = {
    list: "flex flex-1 flex-col gap-0.5 overflow-y-auto pb-3",
    label: "px-2.5 pb-1.5 pt-3.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground",
} as const;
const recordingWorkstationButtonClassNames = {
    detailBack: "w-full justify-start",
    headerIconButton: "rounded-[8px] text-[var(--fg-secondary)]",
    headerActionButton: "w-[102.375px] min-w-[102.375px]",
} as const;

function RecordingDetailCardHeader({
    className,
    ...props
}: ComponentProps<"div">) {
    return (
        <div
            data-slot="card-header"
            className={cn(RECORDING_DETAIL_HEADER_CLASS_NAME, className)}
            {...props}
        />
    );
}

function RecordingDetailCardTitle({
    className,
    ...props
}: ComponentProps<"div">) {
    return (
        <div
            data-slot="card-title"
            className={cn(RECORDING_DETAIL_HEADER_TITLE_CLASS_NAME, className)}
            {...props}
        />
    );
}

interface RecordingWorkstationProps {
    recording: Recording;
    transcription?: Transcription;
    transcriptionJob?: TranscriptionJob;
}

interface RawTranscriptCopyPayload {
    transcript?: {
        text?: string | null;
    } | null;
    error?: string;
}

function getSegmentedTabProps<T extends string>(
    _item: SegmentedTabItem<T>,
    state: { active: boolean; disabled: boolean },
) {
    return {
        "data-control": "segmented-tab",
        "data-state": state.disabled
            ? "disabled"
            : state.active
              ? "active"
              : "idle",
    };
}

function createSourceReportAvailability(
    sourceProvider: string | null | undefined,
): SourceReportAvailabilitySnapshot {
    return {
        state: sourceProvider ? "loading" : "missing",
        transcriptAvailable: false,
        reportAvailable: false,
    };
}

function applySpeakerMap(
    text: string,
    speakerMap: Record<string, string> | null | undefined,
) {
    if (!speakerMap || Object.keys(speakerMap).length === 0) {
        return text;
    }

    let result = text;
    const entries = Object.entries(speakerMap).sort(
        ([a], [b]) => b.length - a.length,
    );

    for (const [label, name] of entries) {
        if (!name.trim()) continue;
        const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        result = result.replace(new RegExp(escaped, "gi"), name);
    }

    return result;
}

async function readResponseError(response: Response, fallback: string) {
    try {
        const data = (await response.json()) as { error?: unknown };
        return typeof data.error === "string" && data.error.trim()
            ? data.error
            : fallback;
    } catch {
        return fallback;
    }
}

function createTranscriptionSnapshot(
    transcription: Transcription | undefined,
    job: TranscriptionJob | undefined,
): TranscriptionStateResponse {
    return {
        transcript: transcription
            ? {
                  text: transcription.text ?? "",
                  detectedLanguage: transcription.detectedLanguage ?? null,
                  transcriptionType: transcription.transcriptionType ?? null,
                  speakerMap: transcription.speakerMap ?? null,
                  segments: null,
              }
            : null,
        job: normalizePublicTranscriptionJob(job),
    };
}

export function RecordingWorkstation({
    recording,
    transcription,
    transcriptionJob,
}: RecordingWorkstationProps) {
    const { language, t } = useLanguage();
    const confirm = useConfirmDialog();
    const router = useBrowserRouteController();
    const { settings: titleGenerationSettings } =
        useTitleGenerationSettingsStore();
    const [hydrated, setHydrated] = useState(false);
    const [filename, setFilename] = useState(recording.filename);
    const [isRenaming, setIsRenaming] = useState(false);
    const [renameValue, setRenameValue] = useState(recording.filename);
    const [isSavingRename, setIsSavingRename] = useState(false);
    const [renameError, setRenameError] = useState<string | null>(null);
    const [isAutoRenaming, setIsAutoRenaming] = useState(false);
    const [isApplyingAutoRename, setIsApplyingAutoRename] = useState(false);
    const [autoRenamePreview, setAutoRenamePreview] = useState<string | null>(
        null,
    );
    const [autoRenameError, setAutoRenameError] = useState<string | null>(null);
    const [autoRenameUnavailableOpen, setAutoRenameUnavailableOpen] =
        useState(false);
    const [autoRenameStep, setAutoRenameStep] = useState<"preview" | "review">(
        "preview",
    );
    const [autoRenameServerUnavailable, setAutoRenameServerUnavailable] =
        useState<"service" | "transcript" | null>(null);
    const [activeTranscriptTab, setActiveTranscriptTab] = useState<
        "source" | "local" | "speakers"
    >("source");
    const [copyingAction, setCopyingAction] = useState<
        "local" | "raw-transcript" | null
    >(null);
    const [, setSourceReportAvailability] =
        useState<SourceReportAvailabilitySnapshot>(() =>
            createSourceReportAvailability(recording.sourceProvider),
        );
    const [transcriptionSnapshot, setTranscriptionSnapshot] = useState(() =>
        createTranscriptionSnapshot(transcription, transcriptionJob),
    );
    const [transcriptionSubmitting, setTranscriptionSubmitting] =
        useState(false);
    const [transcriptionPollEpoch, setTranscriptionPollEpoch] = useState(0);
    const transcriptionSnapshotRef = useRef(transcriptionSnapshot);
    transcriptionSnapshotRef.current = transcriptionSnapshot;
    const [liveSpeakerMap, setLiveSpeakerMap] = useState(
        transcriptionSnapshot.transcript?.speakerMap ?? null,
    );
    const localTranscriptCopyText = useMemo(
        () =>
            applySpeakerMap(
                transcriptionSnapshot.transcript?.text ?? "",
                liveSpeakerMap,
            ),
        [liveSpeakerMap, transcriptionSnapshot.transcript?.text],
    );
    const [tagLoadFailed, setTagLoadFailed] = useState(false);
    const [tagCatalog, setTagCatalog] = useState<RecordingTag[]>(
        recording.tags,
    );
    const [recordingTags, setRecordingTags] = useState<RecordingTag[]>(
        recording.tags,
    );
    const [tagManagerOpen, setTagManagerOpen] = useState(false);
    const [moreOpen, setMoreOpen] = useState(false);
    const transcriptionOperationVersionRef = useRef(0);
    const transcriptionSnapshotRecordingIdRef = useRef(recording.id);
    const transcriptionPollControllerRef = useRef<AbortController | null>(null);
    const moreAnchorRef = useRef<HTMLDivElement>(null);
    const moreTriggerRef = useRef<HTMLButtonElement>(null);
    const renameTriggerRef = useRef<HTMLButtonElement>(null);
    const currentRecordingIdRef = useRef(recording.id);
    const renameOperationIdRef = useRef(0);
    const pendingRenameTriggerFocusRef = useRef<RenameOperation | null>(null);
    const autoRenameTriggerRef = useRef<HTMLButtonElement>(null);
    const autoRenameRequestIdRef = useRef(0);
    const previousRecordingIdRef = useRef(recording.id);
    const canRenameRecording = canRecordingRename(recording.sourceProvider);
    const renameActionLabel = t(
        getRecordingRenameActionKey(recording.sourceProvider),
    );
    const canPrivateTranscribe = canRecordingPrivateTranscribe({
        sourceProvider: recording.sourceProvider,
        hasAudio: recording.hasAudio,
    });
    const hasLocalTranscriptContent = Boolean(
        transcriptionSnapshot.transcript?.text || transcriptionSnapshot.job,
    );
    const titleGenerationProviderConfigured = isTitleGenerationConfigured(
        titleGenerationSettings,
    );
    const autoRenameDisabledReason = !titleGenerationProviderConfigured
        ? t("transcription.aiRenameConfigureFirst")
        : !transcriptionSnapshot.transcript?.text.trim()
          ? t("transcription.aiRenameNeedsTranscript")
          : !canRenameRecording
            ? renameActionLabel
            : null;
    const canAutoRenameRecording = Boolean(
        canRenameRecording &&
            transcriptionSnapshot.transcript?.text.trim() &&
            titleGenerationProviderConfigured &&
            !isSavingRename &&
            !isAutoRenaming &&
            !isApplyingAutoRename,
    );
    const showLocalTranscriptTab =
        !recording.sourceProvider ||
        canPrivateTranscribe ||
        hasLocalTranscriptContent;
    const transcriptionUnavailableReason =
        getPrivateTranscriptionUnavailableMessage(
            recording.sourceProvider,
            recording.hasAudio,
            language,
        );
    const localDeleteAvailable = Boolean(
        !recording.sourceProvider || recording.upstreamDeleted,
    );
    const moreActionsState = !recording.sourceProvider
        ? "local-only"
        : recording.upstreamDeleted
          ? "upstream-deleted"
          : "upstream";
    const moreActionsShowRetranscribe =
        moreActionsState === "local-only" || moreActionsState === "upstream";
    const moreActionsShowSeparator =
        moreActionsState === "local-only" ||
        moreActionsState === "upstream-deleted";
    const moreActionsShowPrimaryIcons = moreActionsState === "local-only";
    const moreActionsShowDeleteIcon =
        moreActionsState === "local-only" ||
        moreActionsState === "upstream-deleted";

    useEffect(() => {
        setHydrated(true);
    }, []);

    useLayoutEffect(() => {
        if (currentRecordingIdRef.current === recording.id) {
            return;
        }
        currentRecordingIdRef.current = recording.id;
        renameOperationIdRef.current += 1;
        pendingRenameTriggerFocusRef.current = null;
    }, [recording.id]);

    useEffect(() => {
        if (previousRecordingIdRef.current !== recording.id) {
            previousRecordingIdRef.current = recording.id;
            setActiveTranscriptTab("source");
            setFilename(recording.filename);
            setRenameValue(recording.filename);
            setRenameError(null);
            setIsRenaming(false);
            setIsSavingRename(false);
            setAutoRenamePreview(null);
            setAutoRenameError(null);
            setAutoRenameUnavailableOpen(false);
            setAutoRenameServerUnavailable(null);
            setAutoRenameStep("preview");
            setRecordingTags(recording.tags);
            setTagManagerOpen(false);
            setMoreOpen(false);
            setSourceReportAvailability(
                createSourceReportAvailability(recording.sourceProvider),
            );
        }
    }, [
        recording.filename,
        recording.id,
        recording.sourceProvider,
        recording.tags,
    ]);

    useEffect(() => {
        if (!autoRenameDisabledReason) {
            setAutoRenameUnavailableOpen(false);
        }
    }, [autoRenameDisabledReason]);

    useEffect(() => {
        setRecordingTags(recording.tags);
        setTagCatalog((previous) => {
            const tagsById = new Map(previous.map((tag) => [tag.id, tag]));
            for (const tag of recording.tags) {
                tagsById.set(tag.id, tag);
            }
            return Array.from(tagsById.values()).sort((a, b) =>
                a.name.localeCompare(b.name),
            );
        });
    }, [recording.tags]);

    useEffect(() => {
        transcriptionSnapshotRecordingIdRef.current = recording.id;
        transcriptionOperationVersionRef.current += 1;
        transcriptionPollControllerRef.current?.abort();
        transcriptionPollControllerRef.current = null;
        setTranscriptionSubmitting(false);
        setTranscriptionSnapshot(
            createTranscriptionSnapshot(transcription, transcriptionJob),
        );
    }, [recording.id, transcription, transcriptionJob]);

    const transcriptionJobActive = isActiveTranscriptionJob(
        transcriptionSnapshot.job,
    );

    // biome-ignore lint/correctness/useExhaustiveDependencies: transcriptionPollEpoch intentionally resubscribes after a submission superseded the poll.
    useEffect(() => {
        transcriptionPollControllerRef.current?.abort();
        transcriptionPollControllerRef.current = null;
        if (!transcriptionJobActive) {
            return;
        }

        const controller = new AbortController();
        const operationVersion = transcriptionOperationVersionRef.current + 1;
        transcriptionOperationVersionRef.current = operationVersion;
        transcriptionPollControllerRef.current = controller;

        void pollRecordingTranscription(recording.id, {
            signal: controller.signal,
            onSnapshot: (snapshot) => {
                if (
                    controller.signal.aborted ||
                    operationVersion !==
                        transcriptionOperationVersionRef.current ||
                    currentRecordingIdRef.current !== recording.id
                ) {
                    return;
                }

                setTranscriptionSnapshot((current) => ({
                    transcript: snapshot.transcript ?? current.transcript,
                    job: snapshot.job,
                }));
            },
        }).catch(() => {
            if (
                !controller.signal.aborted &&
                operationVersion === transcriptionOperationVersionRef.current &&
                currentRecordingIdRef.current === recording.id
            ) {
                // The status request failed, not the job; stop showing it
                // as running without claiming that it failed.
                setTranscriptionSnapshot((current) => ({
                    transcript: current.transcript,
                    job: null,
                }));
                toast.error(t("transcription.statusUnavailable"));
            }
        });

        return () => {
            controller.abort();
            if (transcriptionPollControllerRef.current === controller) {
                transcriptionPollControllerRef.current = null;
            }
        };
    }, [recording.id, t, transcriptionJobActive, transcriptionPollEpoch]);

    useEffect(() => {
        if (!showLocalTranscriptTab && activeTranscriptTab === "local") {
            setActiveTranscriptTab("source");
        }
    }, [activeTranscriptTab, showLocalTranscriptTab]);

    useEffect(() => {
        setLiveSpeakerMap(transcriptionSnapshot.transcript?.speakerMap ?? null);
    }, [transcriptionSnapshot.transcript?.speakerMap]);

    useEffect(() => {
        setSourceReportAvailability(
            createSourceReportAvailability(recording.sourceProvider),
        );
    }, [recording.sourceProvider]);

    useEffect(() => {
        if (!tagManagerOpen) return;
        let cancelled = false;

        const loadTags = async () => {
            try {
                const response = await fetch("/api/recording-tags", {
                    cache: "no-store",
                });
                if (!response.ok) {
                    throw new Error("Failed to load tags");
                }
                const data = await response.json();
                if (!cancelled && Array.isArray(data.tags)) {
                    setTagCatalog(data.tags);
                    setTagLoadFailed(false);
                }
            } catch {
                // The recording keeps its assigned tags; the manager surfaces the failure.
                if (!cancelled) setTagLoadFailed(true);
            }
        };

        void loadTags();

        return () => {
            cancelled = true;
        };
    }, [tagManagerOpen]);

    const taggedRecording = {
        ...recording,
        tags: recordingTags,
    };

    const applyRecordingTags = useCallback(
        (recordingId: string, tags: RecordingTag[]) => {
            if (recordingId === recording.id) {
                setRecordingTags(tags);
            }
        },
        [recording.id],
    );

    const beginRenameOperation = useCallback(
        (recordingId: string): RenameOperation | null => {
            if (currentRecordingIdRef.current !== recordingId) {
                return null;
            }
            pendingRenameTriggerFocusRef.current = null;
            renameOperationIdRef.current += 1;
            return {
                operationId: renameOperationIdRef.current,
                recordingId,
            };
        },
        [],
    );

    const isCurrentRenameOperation = useCallback(
        (operation: RenameOperation) =>
            currentRecordingIdRef.current === operation.recordingId &&
            renameOperationIdRef.current === operation.operationId,
        [],
    );

    const handleRenameStart = useCallback(() => {
        if (!canRenameRecording) {
            return;
        }
        const operation = beginRenameOperation(recording.id);
        if (!operation) {
            return;
        }
        setRenameError(null);
        setRenameValue(filename);
        setIsRenaming(true);
    }, [beginRenameOperation, canRenameRecording, filename, recording.id]);

    const restoreRenameTriggerFocus = useCallback(
        (operation: RenameOperation) => {
            if (!isCurrentRenameOperation(operation)) {
                return;
            }
            pendingRenameTriggerFocusRef.current = operation;
            const trigger = renameTriggerRef.current;
            if (!trigger) {
                return;
            }
            pendingRenameTriggerFocusRef.current = null;
            trigger.focus({ preventScroll: true });
        },
        [isCurrentRenameOperation],
    );

    const handleRenameTriggerRef = useCallback(
        (node: HTMLButtonElement | null) => {
            renameTriggerRef.current = node;
            const pendingOperation = pendingRenameTriggerFocusRef.current;
            if (!node || !pendingOperation) {
                return;
            }
            if (
                pendingOperation.recordingId !== recording.id ||
                !isCurrentRenameOperation(pendingOperation)
            ) {
                pendingRenameTriggerFocusRef.current = null;
                return;
            }
            pendingRenameTriggerFocusRef.current = null;
            node.focus({ preventScroll: true });
        },
        [isCurrentRenameOperation, recording.id],
    );

    const handleRenameCancel = useCallback(() => {
        const operation = beginRenameOperation(recording.id);
        if (!operation) {
            return;
        }
        setRenameError(null);
        setIsRenaming(false);
        setRenameValue(filename);
        restoreRenameTriggerFocus(operation);
    }, [
        beginRenameOperation,
        filename,
        recording.id,
        restoreRenameTriggerFocus,
    ]);

    const handleRenameSave = useCallback(async () => {
        if (isSavingRename) {
            return;
        }
        const newName = renameValue.trim();
        if (!newName || newName === filename) {
            handleRenameCancel();
            return;
        }
        const operation = beginRenameOperation(recording.id);
        if (!operation) {
            return;
        }

        setRenameError(null);
        setIsSavingRename(true);
        try {
            const response = await fetch(
                `/api/recordings/${recording.id}/rename`,
                {
                    method: "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ filename: newName }),
                },
            );
            if (!isCurrentRenameOperation(operation)) {
                return;
            }

            if (!response.ok) {
                if (!isCurrentRenameOperation(operation)) {
                    return;
                }
                const message = t("recording.renameFailed");
                setRenameError(message);
                toast.error(message);
                return;
            }

            if (!isCurrentRenameOperation(operation)) {
                return;
            }
            setFilename(newName);
            setRenameError(null);
            setIsRenaming(false);
            restoreRenameTriggerFocus(operation);
            toast.success(t("recording.recordingRenamed"));
        } catch {
            if (!isCurrentRenameOperation(operation)) {
                return;
            }
            const message = t("recording.renameFailed");
            setRenameError(message);
            toast.error(message);
        } finally {
            if (isCurrentRenameOperation(operation)) {
                setIsSavingRename(false);
            }
        }
    }, [
        beginRenameOperation,
        filename,
        handleRenameCancel,
        isCurrentRenameOperation,
        isSavingRename,
        recording.id,
        renameValue,
        restoreRenameTriggerFocus,
        t,
    ]);

    const handleAutoRename = useCallback(async () => {
        if (!canAutoRenameRecording) {
            if (autoRenameDisabledReason) {
                setAutoRenameError(null);
                setAutoRenamePreview(null);
                setAutoRenameUnavailableOpen(true);
            }
            return;
        }

        setAutoRenameError(null);
        setAutoRenameUnavailableOpen(false);
        setAutoRenameServerUnavailable(null);
        setAutoRenamePreview(null);
        setAutoRenameStep("preview");
        setIsAutoRenaming(true);
        const requestId = autoRenameRequestIdRef.current + 1;
        autoRenameRequestIdRef.current = requestId;
        try {
            const response = await fetch(
                `/api/recordings/${recording.id}/rename/auto`,
                {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ mode: "preview" }),
                },
            );
            const data = (await response.json().catch(() => null)) as {
                code?: string;
                filename?: unknown;
            } | null;
            if (autoRenameRequestIdRef.current !== requestId) {
                return;
            }
            if (
                !response.ok ||
                typeof data?.filename !== "string" ||
                !data.filename.trim()
            ) {
                const failure = aiRenameFailureFromResponse(data?.code);
                if (failure.state === "unavailable") {
                    setAutoRenameServerUnavailable(failure.reason);
                    return;
                }
                setAutoRenameError(t("recordingDetail.ai.noResult"));
                return;
            }

            setAutoRenamePreview(data.filename.trim());
            setAutoRenameError(null);
        } catch {
            if (autoRenameRequestIdRef.current !== requestId) {
                return;
            }
            setAutoRenameError(t("recordingDetail.ai.noResult"));
        } finally {
            if (autoRenameRequestIdRef.current === requestId) {
                setIsAutoRenaming(false);
            }
        }
    }, [autoRenameDisabledReason, canAutoRenameRecording, recording.id, t]);

    const handleAutoRenamePreviewCancel = useCallback(() => {
        autoRenameRequestIdRef.current += 1;
        setIsAutoRenaming(false);
        setIsApplyingAutoRename(false);
        setAutoRenamePreview(null);
        setAutoRenameError(null);
        setAutoRenameUnavailableOpen(false);
        setAutoRenameServerUnavailable(null);
        setAutoRenameStep("preview");

        requestAnimationFrame(() => {
            autoRenameTriggerRef.current?.focus({ preventScroll: true });
        });
    }, []);

    const handleAutoRenamePreviewApply = useCallback(async () => {
        const nextFilename = autoRenamePreview?.trim();
        if (!nextFilename) {
            return;
        }
        if (aiRenameApplyStep(autoRenameStep) === "review") {
            setAutoRenameStep("review");
            return;
        }

        setIsApplyingAutoRename(true);
        try {
            const response = await fetch(
                `/api/recordings/${recording.id}/rename`,
                {
                    method: "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ filename: nextFilename }),
                },
            );

            if (!response.ok) {
                const error = await response.json().catch(() => ({}));
                toast.error(error.error || t("transcription.autoRenameFailed"));
                return;
            }

            setFilename(nextFilename);
            setRenameValue(nextFilename);
            setAutoRenamePreview(null);
            setAutoRenameError(null);
            setAutoRenameStep("preview");
            toast.success(
                t("transcription.autoRenameSuccess", {
                    filename: nextFilename,
                }),
            );
        } catch {
            toast.error(t("transcription.autoRenameFailed"));
        } finally {
            setIsApplyingAutoRename(false);
        }
    }, [autoRenamePreview, autoRenameStep, recording.id, t]);

    const handleMoreRename = useCallback(() => {
        setMoreOpen(false);
        handleRenameStart();
    }, [handleRenameStart]);

    const handleMoreAutoRename = useCallback(() => {
        setMoreOpen(false);
        void handleAutoRename();
    }, [handleAutoRename]);

    const transcribeRecording = useCallback(
        async (force: boolean) => {
            if (!canPrivateTranscribe) {
                toast.error(
                    transcriptionUnavailableReason ??
                        t("transcription.failedToLoad"),
                );
                return;
            }

            transcriptionPollControllerRef.current?.abort();
            const controller = new AbortController();
            const operationVersion =
                transcriptionOperationVersionRef.current + 1;
            transcriptionOperationVersionRef.current = operationVersion;
            transcriptionPollControllerRef.current = controller;
            setTranscriptionSubmitting(true);

            try {
                const result = await queueRecordingTranscription(recording.id, {
                    force,
                    signal: controller.signal,
                });
                if (
                    controller.signal.aborted ||
                    operationVersion !==
                        transcriptionOperationVersionRef.current ||
                    currentRecordingIdRef.current !== recording.id
                ) {
                    return;
                }

                setTranscriptionSnapshot((current) => ({
                    transcript: result.transcript ?? current.transcript,
                    job: result.job,
                }));
                if (result.queued) {
                    toast.success(
                        force
                            ? t("transcription.requeuedSuccess")
                            : t("transcription.queuedSuccess"),
                    );
                } else if (
                    !isActiveTranscriptionJob(result.job) &&
                    !result.transcript
                ) {
                    toast.error(t("transcription.failedToLoad"));
                }
            } catch {
                if (
                    !controller.signal.aborted &&
                    operationVersion ===
                        transcriptionOperationVersionRef.current &&
                    currentRecordingIdRef.current === recording.id
                ) {
                    toast.error(t("transcription.failedToLoad"));
                }
            } finally {
                if (
                    operationVersion ===
                    transcriptionOperationVersionRef.current
                ) {
                    setTranscriptionSubmitting(false);
                    // The submission superseded any running poll; resubscribe
                    // so a job that is still active keeps refreshing.
                    setTranscriptionPollEpoch((epoch) => epoch + 1);
                }
            }
        },
        [canPrivateTranscribe, recording.id, t, transcriptionUnavailableReason],
    );

    const handleMoreRetranscribe = useCallback(async () => {
        setMoreOpen(false);
        moreTriggerRef.current?.focus({ preventScroll: true });
        if (transcriptionJobActive || transcriptionSubmitting) {
            return;
        }
        if (!canPrivateTranscribe) {
            toast.error(
                transcriptionUnavailableReason ??
                    t("transcription.failedToLoad"),
            );
            return;
        }

        const confirmed = await confirm({
            title: t("transcription.retranscribeConfirmTitle"),
            description: t("transcription.retranscribeConfirmDescription"),
            surface: "recording-retranscribe",
            details: [
                t("transcription.retranscribeConfirmDetailTranscript"),
                t("transcription.retranscribeConfirmDetailSpeakers"),
                t("transcription.retranscribeConfirmDetailSource"),
            ],
            confirmLabel: t("transcription.retranscribeConfirmLabel"),
            cancelLabel: t("common.cancel"),
        });
        if (
            !confirmed ||
            isActiveTranscriptionJob(transcriptionSnapshotRef.current.job)
        ) {
            return;
        }

        await transcribeRecording(true);
    }, [
        canPrivateTranscribe,
        confirm,
        t,
        transcribeRecording,
        transcriptionJobActive,
        transcriptionSubmitting,
        transcriptionUnavailableReason,
    ]);

    const handleDeleteLocalRecording = useCallback(async () => {
        if (!localDeleteAvailable) {
            return;
        }

        setMoreOpen(false);
        moreTriggerRef.current?.focus({ preventScroll: true });
        const confirmed = await confirm({
            title: t("recordingDetail.delete.title"),
            description: recording.upstreamDeleted
                ? t("recordingDetail.delete.description")
                : t("recordingDetail.delete.localOnlyDescription"),
            warning: t("recordingDetail.delete.warning"),
            confirmLabel: t("recordingDetail.delete.confirm"),
            cancelLabel: t("common.cancel"),
        });
        if (!confirmed) {
            return;
        }

        try {
            const response = await fetch(`/api/recordings/${recording.id}`, {
                method: "DELETE",
            });
            if (!response.ok) {
                toast.error(
                    await readResponseError(
                        response,
                        t("recording.deleteFailed"),
                    ),
                );
                return;
            }
            toast.success(t("recording.deleteSuccess"));
            navigateBrowserRoute(router, "/dashboard");
        } catch {
            toast.error(t("recording.deleteFailed"));
        }
    }, [
        confirm,
        localDeleteAvailable,
        recording.id,
        recording.upstreamDeleted,
        router,
        t,
    ]);

    const handleCopyLocalTranscript = useCallback(async () => {
        const copyText = localTranscriptCopyText;
        if (!copyText.trim()) {
            toast.error(t("transcription.noTranscript"));
            return;
        }

        setCopyingAction("local");
        try {
            await writeBrowserClipboardText(copyText);
            toast.success(t("transcription.transcriptCopied"));
        } catch {
            toast.error(t("transcription.copyTranscriptFailed"));
        } finally {
            setCopyingAction(null);
        }
    }, [localTranscriptCopyText, t]);

    const handleCopyRawTranscript = useCallback(async () => {
        if (!transcriptionSnapshot.transcript?.text.trim()) {
            toast.error(t("transcription.noTranscript"));
            return;
        }

        setCopyingAction("raw-transcript");
        try {
            const response = await fetch(
                `/api/recordings/${recording.id}/transcript/raw`,
                { cache: "no-store" },
            );
            const payload = (await response
                .json()
                .catch(() => ({}))) as RawTranscriptCopyPayload;
            const copyText = payload.transcript?.text ?? "";

            if (!response.ok || !copyText.trim()) {
                toast.error(
                    payload.error ??
                        t("speakerReview.failedToLoadTranscriptReview"),
                );
                return;
            }

            await writeBrowserClipboardText(copyText);
            toast.success(t("speakerReview.rawTranscriptCopied"));
        } catch {
            toast.error(t("speakerReview.copyRawTranscriptFailed"));
        } finally {
            setCopyingAction(null);
        }
    }, [recording.id, t, transcriptionSnapshot.transcript?.text]);

    const durationLabel = `${Math.floor(recording.duration / 60000)}:${(
        (recording.duration % 60000) /
        1000
    )
        .toFixed(0)
        .padStart(2, "0")}`;
    const fileSizeLabel = `${(recording.filesize / (1024 * 1024)).toFixed(2)} MB`;
    const startTimeLabel = formatDateTime(
        recording.startTime,
        "absolute",
        language,
    );
    const sourceLabel = getSourceProviderLabel(
        recording.sourceProvider,
        language,
    );
    const autoRenameSubtitle = t("recordingDetail.ai.previewOnly");
    const autoRenameServiceUnavailable =
        autoRenameServerUnavailable === "service" ||
        (autoRenameServerUnavailable === null &&
            !titleGenerationProviderConfigured);
    const autoRenameUnavailableMessage = autoRenameServiceUnavailable
        ? t("recordingDetail.ai.serviceUnavailable")
        : autoRenameServerUnavailable === "transcript"
          ? t("recordingDetail.ai.needsTranscript")
          : autoRenameDisabledReason;
    const autoRenameUnavailableHint = autoRenameServiceUnavailable
        ? t("recordingDetail.ai.serviceHint")
        : null;
    const autoRenamePanel =
        isAutoRenaming && !autoRenamePreview ? (
            <AiRenamePreview
                applyLabel={t("transcription.aiRenameApply")}
                bodyLabel={t("transcription.aiRenameSuggestedTitle")}
                cancelLabel={t("common.cancel")}
                className={RECORDING_DETAIL_AI_RENAME_PANEL_CLASS_NAME}
                closeLabel={t("transcription.aiRenameClosePreview")}
                isApplying={false}
                isRegenerating={isAutoRenaming}
                message={t("recordingDetail.ai.generating")}
                onApply={handleAutoRenamePreviewApply}
                onCancel={handleAutoRenamePreviewCancel}
                onRegenerate={handleAutoRename}
                regenerateLabel={t("recordingDetail.ai.generatingShort")}
                state="loading"
                subtitle={autoRenameSubtitle}
                title={t("transcription.aiRenamePreview")}
            />
        ) : autoRenameError ? (
            <AiRenamePreview
                applyLabel={t("transcription.aiRenameApply")}
                bodyLabel={t("transcription.aiRenameSuggestedTitle")}
                cancelLabel={t("common.cancel")}
                className={RECORDING_DETAIL_AI_RENAME_PANEL_CLASS_NAME}
                closeLabel={t("transcription.aiRenameClosePreview")}
                isApplying={false}
                isRegenerating={isAutoRenaming}
                message={autoRenameError}
                onApply={handleAutoRenamePreviewApply}
                onCancel={handleAutoRenamePreviewCancel}
                onRegenerate={handleAutoRename}
                regenerateLabel={t("common.retry")}
                state="error"
                subtitle={autoRenameSubtitle}
                title={t("transcription.aiRenamePreview")}
            />
        ) : autoRenamePreview ? (
            <AiRenamePreview
                applyLabel={t("transcription.aiRenameApply")}
                bodyLabel={t("transcription.aiRenameSuggestedTitle")}
                cancelLabel={t("common.cancel")}
                className={RECORDING_DETAIL_AI_RENAME_PANEL_CLASS_NAME}
                closeLabel={t("transcription.aiRenameClosePreview")}
                filename={autoRenamePreview}
                isApplying={isApplyingAutoRename}
                isRegenerating={isAutoRenaming}
                message={
                    autoRenameStep === "review"
                        ? t("recordingDetail.ai.reviewHint")
                        : t("recordingDetail.ai.previewHint")
                }
                onApply={handleAutoRenamePreviewApply}
                onCancel={handleAutoRenamePreviewCancel}
                onRegenerate={handleAutoRename}
                originalFilename={filename}
                regenerateLabel={t("transcription.aiRenameRegenerate")}
                state={autoRenameStep}
                subtitle={autoRenameSubtitle}
                title={t("transcription.aiRenamePreview")}
            />
        ) : autoRenameServerUnavailable ||
          (autoRenameUnavailableOpen && autoRenameDisabledReason) ? (
            <AiRenamePreview
                bodyLabel={t("transcription.aiRenameSuggestedTitle")}
                className={RECORDING_DETAIL_AI_RENAME_PANEL_CLASS_NAME}
                closeLabel={t("transcription.aiRenameClosePreview")}
                hint={autoRenameUnavailableHint}
                isApplying={false}
                isRegenerating={false}
                message={autoRenameUnavailableMessage}
                onCancel={handleAutoRenamePreviewCancel}
                onApply={handleAutoRenamePreviewApply}
                onRegenerate={handleAutoRename}
                applyLabel={t("transcription.aiRenameApply")}
                cancelLabel={t("common.cancel")}
                regenerateLabel={t("transcription.aiRenameRegenerate")}
                state="unavailable"
                subtitle={autoRenameSubtitle}
                title={t("transcription.aiRenamePreview")}
            />
        ) : null;

    const recordingDetailHeaderState = isSavingRename
        ? "saving"
        : isRenaming
          ? "editing"
          : "normal";

    return (
        <div
            className={RECORDING_WORKSTATION_SHELL_CLASS_NAME}
            data-shell="recording-workstation"
            data-hydrated={hydrated ? "true" : "false"}
            data-surface="recording-workstation"
            data-state={hydrated ? "ready" : "loading"}
        >
            <aside
                className={RECORDING_WORKSTATION_SIDEBAR_CLASS_NAME}
                data-panel="workstation-sidebar"
                data-surface="recording-source-rail"
            >
                <div
                    className={recordingWorkstationBrandClassNames.wrapper}
                    data-part="workstation-brand"
                >
                    <Image
                        className={recordingWorkstationBrandClassNames.image}
                        src="/assets/logo-mark-steel.svg"
                        alt=""
                        width={36}
                        height={36}
                        unoptimized
                    />
                    <div data-part="workstation-brand-text">
                        <div
                            className={recordingWorkstationBrandClassNames.name}
                            data-part="workstation-brand-name"
                        >
                            BetterAINote
                        </div>
                        <div
                            className={
                                recordingWorkstationBrandClassNames.subtitle
                            }
                            data-part="workstation-brand-subtitle"
                        >
                            {t("appShell.privateWorkspace")}
                        </div>
                    </div>
                </div>
                <nav
                    className={recordingWorkstationNavClassNames.list}
                    data-list="recording-detail-nav"
                    aria-label={t("recordingDetail.page.navigation")}
                >
                    <div
                        className={recordingWorkstationNavClassNames.label}
                        data-part="recording-detail-nav-label"
                    >
                        {t("recordingDetail.page.recordings")}
                    </div>
                    <Button
                        variant="secondary"
                        size="default"
                        className={
                            recordingWorkstationButtonClassNames.detailBack
                        }
                        data-control="recording-detail-back"
                        data-state="selected"
                        type="button"
                        onClick={() =>
                            navigateBrowserRoute(router, "/dashboard")
                        }
                    >
                        <ArrowLeft data-icon="inline-start" />
                        <span className="min-w-0 flex-1 truncate">
                            {t("recording.backToDashboard")}
                        </span>
                    </Button>
                </nav>
            </aside>
            <main
                className={RECORDING_WORKSTATION_MAIN_CLASS_NAME}
                data-panel="workstation-main"
            >
                <header
                    className={recordingWorkstationTopbarClassNames.topbar}
                    data-panel="workstation-topbar"
                >
                    <div
                        className={recordingWorkstationTopbarClassNames.crumbs}
                        data-part="workstation-crumbs"
                    >
                        <span
                            className={
                                recordingWorkstationTopbarClassNames.crumb
                            }
                            data-part="workstation-crumb"
                        >
                            {t("recordingDetail.page.recordings")}
                        </span>
                        <span
                            className={
                                recordingWorkstationTopbarClassNames.separator
                            }
                            data-part="workstation-crumb-separator"
                        >
                            /
                        </span>
                        <span
                            className={
                                recordingWorkstationTopbarClassNames.current
                            }
                            data-part="workstation-crumb-current"
                        >
                            {filename}
                        </span>
                    </div>
                </header>
                <div
                    className={RECORDING_WORKSTATION_WORKSPACE_CLASS_NAME}
                    data-panel="workstation-workspace"
                >
                    <Card
                        hasNoPadding
                        className={RECORDING_DETAIL_LIST_CARD_CLASS_NAME}
                        data-panel="recording-detail-list"
                        aria-label={t("recordingDetail.page.current")}
                        role="region"
                    >
                        <CardHeader
                            className={RECORDING_DETAIL_LIST_HEADER_CLASS_NAME}
                            data-part="recording-detail-list-header"
                        >
                            <CardTitle
                                className={
                                    RECORDING_DETAIL_LIST_TITLE_CLASS_NAME
                                }
                                data-part="recording-detail-list-title"
                            >
                                {t("recordingDetail.page.current")}
                            </CardTitle>
                        </CardHeader>
                        <CardContent
                            className={RECORDING_DETAIL_LIST_CONTENT_CLASS_NAME}
                            data-part="recording-detail-list-content"
                        >
                            <div
                                className={
                                    RECORDING_DETAIL_LIST_ROWS_CLASS_NAME
                                }
                                data-list="recording-detail-list-rows"
                            >
                                <div
                                    className={
                                        RECORDING_DETAIL_LIST_ROW_CLASS_NAME
                                    }
                                    data-item="recording-detail-list-row"
                                    data-state="selected"
                                >
                                    <div
                                        className={
                                            RECORDING_DETAIL_LIST_ROW_BODY_CLASS_NAME
                                        }
                                        data-part="recording-detail-list-row-body"
                                    >
                                        <div
                                            className={
                                                RECORDING_DETAIL_LIST_ROW_TITLE_CLASS_NAME
                                            }
                                            data-part="recording-detail-list-row-title"
                                        >
                                            {filename}
                                        </div>
                                        <div
                                            className={
                                                RECORDING_DETAIL_LIST_ROW_META_CLASS_NAME
                                            }
                                            data-part="recording-detail-list-row-meta"
                                        >
                                            <span
                                                className={
                                                    RECORDING_DETAIL_LIST_ROW_DURATION_CLASS_NAME
                                                }
                                                data-part="recording-detail-list-row-duration"
                                            >
                                                {durationLabel}
                                            </span>
                                            <PlayerSourceTag
                                                label={sourceLabel}
                                                provider={
                                                    recording.sourceProvider
                                                }
                                            />
                                            <PlayerStatusBadge
                                                label={t(
                                                    "recordingDetail.page.opened",
                                                )}
                                            />
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </CardContent>
                    </Card>
                    <section
                        className={
                            RECORDING_WORKSTATION_DETAIL_PANEL_CLASS_NAME
                        }
                        data-panel="recording-workstation-detail"
                    >
                        <RecordingDetailCardHeader
                            className="data-[state=saving]:pb-0"
                            data-panel="recording-detail-header"
                            data-mode={recordingDetailHeaderState}
                            data-state={recordingDetailHeaderState}
                            data-rename-mode={recordingDetailHeaderState}
                            data-local-only={
                                localDeleteAvailable ? "true" : "false"
                            }
                        >
                            {recordingDetailHeaderState === "normal" ? (
                                <RecordingDetailCardTitle
                                    className="text-[22px] leading-[normal] font-semibold [font-family:var(--font-display)] [letter-spacing:-0.014em]"
                                    data-part="detail-header-title"
                                    data-rh-title
                                    role="heading"
                                    aria-level={2}
                                >
                                    {filename}
                                </RecordingDetailCardTitle>
                            ) : null}
                            {recordingDetailHeaderState === "normal" &&
                            localDeleteAvailable ? (
                                <Badge
                                    variant="secondary"
                                    className={
                                        RECORDING_DETAIL_HEADER_LOCAL_BADGE_CLASS_NAME
                                    }
                                    data-part="detail-header-local-badge"
                                    data-rh-local
                                    aria-label={t("recording.localOnly")}
                                >
                                    {t("recording.localOnly")}
                                </Badge>
                            ) : null}
                            {recordingDetailHeaderState === "editing" ? (
                                <Input
                                    className={cn(
                                        RECORDING_DETAIL_HEADER_TITLE_INPUT_CLASS_NAME,
                                        "rounded-[var(--radius-sm)] border-border bg-muted px-[10px] py-0 text-[16px] leading-[1.35] font-semibold shadow-none [font-family:var(--font-display)] md:text-[16px]",
                                    )}
                                    value={renameValue}
                                    onChange={(event) => {
                                        setRenameError(null);
                                        setRenameValue(event.target.value);
                                    }}
                                    onFocus={(event) =>
                                        event.currentTarget.select()
                                    }
                                    onKeyDown={(event) => {
                                        if (event.key === "Enter") {
                                            handleRenameSave();
                                        }
                                        if (event.key === "Escape") {
                                            handleRenameCancel();
                                        }
                                    }}
                                    data-rh-input
                                    data-part="detail-header-title-input"
                                    data-state="editing"
                                    aria-label={t(
                                        "recordingDetail.page.titleField",
                                    )}
                                    maxLength={120}
                                    autoFocus={isRenaming}
                                />
                            ) : null}
                            {recordingDetailHeaderState === "saving" ? (
                                <Badge
                                    variant="secondary"
                                    className={cn(
                                        RECORDING_DETAIL_HEADER_STATUS_BADGE_CLASS_NAME,
                                        "items-center gap-1 overflow-visible rounded-none border-0 bg-transparent p-0 text-[11.5px] leading-[1.4] font-medium text-muted-foreground shadow-none [font-family:var(--font-mono)]",
                                    )}
                                    data-part="detail-header-title-status"
                                    data-state="saving"
                                    data-rh-status
                                    aria-busy={isSavingRename}
                                    aria-live="polite"
                                >
                                    {t("recordingDetail.rename.saving")}
                                </Badge>
                            ) : null}

                            {recordingDetailHeaderState === "normal" &&
                            canRenameRecording ? (
                                <Button
                                    variant="ghost"
                                    size="icon-sm"
                                    className={
                                        recordingWorkstationButtonClassNames.headerIconButton
                                    }
                                    onClick={handleRenameStart}
                                    aria-label={t(
                                        "recordingDetail.page.rename",
                                    )}
                                    title={t("recordingDetail.page.rename")}
                                    data-rh-edit-start
                                    data-control="rename-recording-title"
                                    data-part="detail-header-action"
                                    data-mode="normal"
                                    ref={handleRenameTriggerRef}
                                >
                                    <Pen
                                        size={16}
                                        data-icon="inline-start"
                                        strokeWidth={1.8}
                                    />
                                </Button>
                            ) : null}

                            {recordingDetailHeaderState === "normal" ? (
                                <div
                                    className="relative inline-flex items-center gap-1.5"
                                    data-rh-ai-anchor
                                    data-part="detail-header-action-anchor"
                                    data-mode="normal"
                                >
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        className={cn(
                                            recordingWorkstationButtonClassNames.headerActionButton,
                                            "gap-[7px] rounded-[9px] border-border bg-[var(--glass-tint-base)] px-3 text-[12.5px] leading-normal font-semibold shadow-xs backdrop-blur-[14px] backdrop-saturate-[1.4] [font-family:var(--font-sans)]",
                                        )}
                                        onClick={handleAutoRename}
                                        disabled={
                                            isAutoRenaming ||
                                            isApplyingAutoRename
                                        }
                                        aria-haspopup="dialog"
                                        aria-expanded={Boolean(autoRenamePanel)}
                                        aria-busy={isAutoRenaming}
                                        title={
                                            autoRenameDisabledReason ??
                                            t("transcription.aiRename")
                                        }
                                        data-rh-ai-trigger
                                        ref={autoRenameTriggerRef}
                                        data-control="ai-rename"
                                        data-part="detail-header-action"
                                        data-mode="normal"
                                        data-state={
                                            autoRenameDisabledReason
                                                ? "unavailable"
                                                : autoRenamePanel
                                                  ? "open"
                                                  : "idle"
                                        }
                                    >
                                        <Sparkle
                                            size={16}
                                            data-icon="inline-start"
                                            strokeWidth={1.8}
                                        />
                                        {t("transcription.aiRename")}
                                    </Button>
                                    {autoRenamePanel}
                                </div>
                            ) : null}

                            {recordingDetailHeaderState === "editing" ? (
                                <>
                                    <Button
                                        variant="ghost"
                                        size="icon-sm"
                                        className={
                                            recordingWorkstationButtonClassNames.headerIconButton
                                        }
                                        onClick={handleRenameSave}
                                        aria-label={t(
                                            "recordingDetail.page.saveTitle",
                                        )}
                                        title={t(
                                            "recordingDetail.page.saveTitleHint",
                                        )}
                                        data-rh-edit-save
                                        data-control="save-recording-title"
                                        data-part="detail-header-action"
                                        data-mode="editing"
                                    >
                                        <Check
                                            size={16}
                                            data-icon="inline-start"
                                            strokeWidth={1.8}
                                        />
                                    </Button>
                                    <Button
                                        variant="ghost"
                                        size="icon-sm"
                                        className={
                                            recordingWorkstationButtonClassNames.headerIconButton
                                        }
                                        onClick={handleRenameCancel}
                                        aria-label={t("recording.cancelRename")}
                                        title={t(
                                            "recordingDetail.page.cancelTitleHint",
                                        )}
                                        data-rh-edit-cancel
                                        data-control="cancel-recording-title"
                                        data-part="detail-header-action"
                                        data-mode="editing"
                                    >
                                        <X
                                            size={16}
                                            data-icon="inline-start"
                                            strokeWidth={1.8}
                                        />
                                    </Button>
                                </>
                            ) : null}
                            {recordingDetailHeaderState === "normal" ? (
                                <div
                                    className="relative inline-flex items-center gap-1.5"
                                    data-more-anchor
                                    data-part="detail-header-action-anchor"
                                    data-mode="normal"
                                    ref={moreAnchorRef}
                                >
                                    <DropdownMenu
                                        modal={false}
                                        open={moreOpen}
                                        onOpenChange={setMoreOpen}
                                    >
                                        <DropdownMenuTrigger asChild>
                                            <Button
                                                variant="ghost"
                                                size="icon-sm"
                                                className={
                                                    recordingWorkstationButtonClassNames.headerIconButton
                                                }
                                                type="button"
                                                aria-label={t(
                                                    "dashboardChrome.moreActions",
                                                )}
                                                aria-haspopup="menu"
                                                aria-expanded={moreOpen}
                                                data-control="recording-more-actions"
                                                data-part="detail-header-action"
                                                data-mode="normal"
                                                data-more-trigger
                                                ref={moreTriggerRef}
                                            >
                                                <EllipsisVertical
                                                    size={16}
                                                    data-icon="inline-start"
                                                    strokeWidth={1.8}
                                                />
                                            </Button>
                                        </DropdownMenuTrigger>
                                        <DropdownMenuContent
                                            align="end"
                                            sideOffset={6}
                                            variant="glass"
                                            id="recording-detail-more-menu"
                                            aria-label={t(
                                                "dashboardChrome.moreActions",
                                            )}
                                            data-more-menu
                                            data-open={
                                                moreOpen ? "true" : "false"
                                            }
                                            data-menu="recording-more-actions"
                                            data-local-delete-available={
                                                localDeleteAvailable
                                                    ? "true"
                                                    : "false"
                                            }
                                            data-state={moreActionsState}
                                        >
                                            <DropdownMenuGroup>
                                                <DropdownMenuItem
                                                    density="compact"
                                                    data-menu-item="rename"
                                                    onSelect={handleMoreRename}
                                                >
                                                    {moreActionsShowPrimaryIcons ? (
                                                        <Pen
                                                            aria-hidden="true"
                                                            focusable="false"
                                                        />
                                                    ) : null}
                                                    {t(
                                                        "recordingDetail.page.rename",
                                                    )}
                                                </DropdownMenuItem>
                                                <DropdownMenuItem
                                                    density="compact"
                                                    data-menu-item="ai-rename"
                                                    onSelect={
                                                        handleMoreAutoRename
                                                    }
                                                >
                                                    {moreActionsShowPrimaryIcons ? (
                                                        <Sparkle
                                                            aria-hidden="true"
                                                            focusable="false"
                                                        />
                                                    ) : null}
                                                    {t(
                                                        "transcription.aiRename",
                                                    )}
                                                </DropdownMenuItem>
                                                {moreActionsShowRetranscribe ? (
                                                    <DropdownMenuItem
                                                        density="compact"
                                                        data-menu-item="retranscribe"
                                                        disabled={
                                                            transcriptionJobActive ||
                                                            transcriptionSubmitting
                                                        }
                                                        onSelect={() =>
                                                            void handleMoreRetranscribe()
                                                        }
                                                    >
                                                        {moreActionsShowPrimaryIcons ? (
                                                            <RotateCcw
                                                                aria-hidden="true"
                                                                focusable="false"
                                                            />
                                                        ) : null}
                                                        {t(
                                                            "transcription.retranscribe",
                                                        )}
                                                    </DropdownMenuItem>
                                                ) : null}
                                                {moreActionsShowSeparator ? (
                                                    <DropdownMenuSeparator
                                                        density="compact"
                                                        data-menu-separator="delete"
                                                    />
                                                ) : null}
                                                <DropdownMenuItem
                                                    density="compact"
                                                    variant="destructive"
                                                    data-menu-item="delete-local"
                                                    data-tone="danger"
                                                    disabled={
                                                        !localDeleteAvailable
                                                    }
                                                    aria-disabled={
                                                        !localDeleteAvailable
                                                    }
                                                    onSelect={() =>
                                                        void handleDeleteLocalRecording()
                                                    }
                                                >
                                                    {moreActionsShowDeleteIcon ? (
                                                        moreActionsState ===
                                                        "upstream-deleted" ? (
                                                            <Minus
                                                                aria-hidden="true"
                                                                focusable="false"
                                                            />
                                                        ) : (
                                                            <Trash2
                                                                aria-hidden="true"
                                                                focusable="false"
                                                            />
                                                        )
                                                    ) : null}
                                                    {t(
                                                        "recordingDetail.page.deleteLocal",
                                                    )}
                                                    {recording.sourceProvider ? (
                                                        <DropdownMenuShortcut
                                                            variant="hint"
                                                            data-menu-hint=""
                                                        >
                                                            {recording.upstreamDeleted
                                                                ? t(
                                                                      "recordingDetail.page.upstreamDeleted",
                                                                  )
                                                                : t(
                                                                      "recordingDetail.page.sourceOwned",
                                                                  )}
                                                        </DropdownMenuShortcut>
                                                    ) : null}
                                                </DropdownMenuItem>
                                            </DropdownMenuGroup>
                                        </DropdownMenuContent>
                                    </DropdownMenu>
                                </div>
                            ) : null}
                        </RecordingDetailCardHeader>

                        {renameError ? (
                            <Alert
                                data-part="detail-header-rename-error"
                                density="comfortable"
                                layout="inline"
                                variant="destructiveSoft"
                            >
                                <AlertTitle className="min-h-0 flex-1 line-clamp-none">
                                    {renameError}
                                </AlertTitle>
                                <Button
                                    disabled={isSavingRename}
                                    onClick={() => void handleRenameSave()}
                                    size="sm"
                                    type="button"
                                    variant="outline"
                                >
                                    {t("common.retry")}
                                </Button>
                            </Alert>
                        ) : null}

                        <SystemBanner />

                        <div data-panel="recording-workstation-real-detail">
                            <section
                                className={
                                    RECORDING_WORKSTATION_DETAIL_BODY_CLASS_NAME
                                }
                                data-panel="recording-workstation-detail-body"
                            >
                                <RecordingPlayer
                                    recording={taggedRecording}
                                    tags={recordingTags}
                                    isTagManagerOpen={tagManagerOpen}
                                    onToggleTagManager={() =>
                                        setTagManagerOpen((open) => !open)
                                    }
                                    tagManagerPanel={
                                        <RecordingTagManager
                                            recording={taggedRecording}
                                            availableTags={tagCatalog}
                                            loadError={
                                                tagLoadFailed
                                                    ? t(
                                                          "recordingDetail.tagLoadFailed",
                                                      )
                                                    : null
                                            }
                                            onAvailableTagsChange={
                                                setTagCatalog
                                            }
                                            onRecordingTagsChange={
                                                applyRecordingTags
                                            }
                                            onClose={() =>
                                                setTagManagerOpen(false)
                                            }
                                        />
                                    }
                                />

                                <Card
                                    hasNoPadding
                                    className={
                                        RECORDING_DETAIL_METADATA_CARD_CLASS_NAME
                                    }
                                    data-panel="recording-detail-metadata"
                                >
                                    <CardHeader
                                        className={
                                            RECORDING_DETAIL_METADATA_HEADER_CLASS_NAME
                                        }
                                        data-part="recording-detail-metadata-header"
                                    >
                                        <CardTitle
                                            className={
                                                RECORDING_DETAIL_METADATA_TITLE_CLASS_NAME
                                            }
                                            data-part="recording-detail-metadata-title"
                                            role="heading"
                                            aria-level={2}
                                        >
                                            {t("recording.details")}
                                        </CardTitle>
                                    </CardHeader>
                                    <CardContent
                                        className={
                                            RECORDING_DETAIL_METADATA_BODY_CLASS_NAME
                                        }
                                        data-part="recording-detail-metadata-body"
                                    >
                                        <Field>
                                            <FieldContent>
                                                <FieldTitle>
                                                    {t("recording.duration")}
                                                </FieldTitle>
                                                <FieldDescription>
                                                    {durationLabel}
                                                </FieldDescription>
                                            </FieldContent>
                                        </Field>
                                        <Field>
                                            <FieldContent>
                                                <FieldTitle>
                                                    {t("recording.fileSize")}
                                                </FieldTitle>
                                                <FieldDescription>
                                                    {fileSizeLabel}
                                                </FieldDescription>
                                            </FieldContent>
                                        </Field>
                                        <Field>
                                            <FieldContent>
                                                <FieldTitle>
                                                    {t("recording.date")}
                                                </FieldTitle>
                                                <FieldDescription>
                                                    {startTimeLabel}
                                                </FieldDescription>
                                            </FieldContent>
                                        </Field>
                                        <Field>
                                            <FieldContent>
                                                <FieldTitle>
                                                    {t("recording.source")}
                                                </FieldTitle>
                                                <FieldDescription>
                                                    {sourceLabel}
                                                </FieldDescription>
                                            </FieldContent>
                                        </Field>
                                        <Field>
                                            <FieldContent>
                                                <FieldTitle>
                                                    {t("recording.device")}
                                                </FieldTitle>
                                                <FieldDescription>
                                                    {recording.providerDeviceId}
                                                </FieldDescription>
                                            </FieldContent>
                                        </Field>
                                    </CardContent>
                                </Card>
                            </section>

                            <section
                                className={
                                    RECORDING_SOURCE_RECORD_SHELL_CLASS_NAME
                                }
                                data-part="recording-source-record-shell"
                                aria-label={t("recording.sourceRecord")}
                            >
                                <Card
                                    hasNoPadding
                                    className={
                                        RECORDING_SOURCE_RECORD_CARD_CLASS_NAME
                                    }
                                    data-panel="recording-source-record"
                                >
                                    <CardHeader
                                        className={
                                            RECORDING_SOURCE_RECORD_HEADER_CLASS_NAME
                                        }
                                        data-part="recording-source-record-header"
                                    >
                                        <CardTitle
                                            className={
                                                RECORDING_SOURCE_RECORD_TITLE_CLASS_NAME
                                            }
                                            data-part="recording-source-record-title"
                                            role="heading"
                                            aria-level={2}
                                        >
                                            {t("recording.sourceRecord")}
                                        </CardTitle>
                                        <div
                                            className={
                                                RECORDING_SOURCE_RECORD_ACTIONS_CLASS_NAME
                                            }
                                            data-part="recording-source-record-actions"
                                        >
                                            <Button
                                                type="button"
                                                variant="outline"
                                                size="sm"
                                                onClick={
                                                    handleCopyLocalTranscript
                                                }
                                                disabled={
                                                    copyingAction === "local" ||
                                                    !localTranscriptCopyText.trim()
                                                }
                                                aria-busy={
                                                    copyingAction === "local"
                                                }
                                            >
                                                <Copy data-icon="inline-start" />
                                                {copyingAction === "local"
                                                    ? t("common.copying")
                                                    : t(
                                                          "transcription.copyTranscript",
                                                      )}
                                            </Button>
                                            <Button
                                                type="button"
                                                variant="outline"
                                                size="sm"
                                                onClick={
                                                    handleCopyRawTranscript
                                                }
                                                disabled={
                                                    copyingAction ===
                                                        "raw-transcript" ||
                                                    !transcriptionSnapshot.transcript?.text.trim()
                                                }
                                                aria-busy={
                                                    copyingAction ===
                                                    "raw-transcript"
                                                }
                                            >
                                                <Copy data-icon="inline-start" />
                                                {copyingAction ===
                                                "raw-transcript"
                                                    ? t("common.copying")
                                                    : t(
                                                          "speakerReview.copyRawTranscript",
                                                      )}
                                            </Button>
                                        </div>
                                    </CardHeader>
                                    <CardContent
                                        className={
                                            RECORDING_SOURCE_RECORD_BODY_CLASS_NAME
                                        }
                                        data-part="recording-source-record-body"
                                    >
                                        <Field>
                                            <FieldContent>
                                                <FieldTitle>
                                                    {t(
                                                        "recording.sourceRecord",
                                                    )}
                                                </FieldTitle>
                                                <FieldDescription>
                                                    {t(
                                                        "recording.sourceRecordDescription",
                                                    )}
                                                </FieldDescription>
                                            </FieldContent>
                                        </Field>
                                        <Field>
                                            <FieldContent>
                                                <FieldTitle>
                                                    {t(
                                                        "recording.localTranscript",
                                                    )}
                                                </FieldTitle>
                                                <FieldDescription>
                                                    {t(
                                                        "recording.localWorkflowDescription",
                                                    )}
                                                </FieldDescription>
                                            </FieldContent>
                                        </Field>
                                        <div
                                            className={
                                                RECORDING_SOURCE_RECORD_TABS_CLASS_NAME
                                            }
                                            data-part="recording-source-record-tabs"
                                        >
                                            <SegmentedTabs
                                                variant="segmented"
                                                size="segmentedSm"
                                                data-control="segmented-tabs"
                                                data-size="sm"
                                                getItemProps={
                                                    getSegmentedTabProps
                                                }
                                                items={[
                                                    {
                                                        value: "source",
                                                        label: getSourceTabLabel(
                                                            recording.sourceProvider,
                                                            language,
                                                        ),
                                                    },
                                                    ...(showLocalTranscriptTab
                                                        ? [
                                                              {
                                                                  value: "local" as const,
                                                                  label: t(
                                                                      "recording.localTranscript",
                                                                  ),
                                                              },
                                                          ]
                                                        : []),
                                                    {
                                                        value: "speakers",
                                                        label: t(
                                                            "speakerReview.title",
                                                        ),
                                                    },
                                                ]}
                                                value={activeTranscriptTab}
                                                onValueChange={
                                                    setActiveTranscriptTab
                                                }
                                            />
                                        </div>
                                        <FieldDescription
                                            className={
                                                RECORDING_SOURCE_RECORD_HINT_CLASS_NAME
                                            }
                                            data-part="recording-source-record-hint"
                                        >
                                            {showLocalTranscriptTab
                                                ? t(
                                                      "recording.transcriptTabsHint",
                                                  )
                                                : (transcriptionUnavailableReason ??
                                                  t(
                                                      "recording.transcriptTabsHint",
                                                  ))}
                                        </FieldDescription>
                                    </CardContent>
                                </Card>
                                <div
                                    className={
                                        RECORDING_SOURCE_RECORD_PANE_CLASS_NAME
                                    }
                                    data-part="recording-source-record-pane"
                                >
                                    {activeTranscriptTab === "source" ? (
                                        <SourceReportPanel
                                            hasAudio={recording.hasAudio}
                                            recordingId={recording.id}
                                            sourceProvider={
                                                recording.sourceProvider
                                            }
                                            autoLoad
                                            onAvailabilityChange={
                                                setSourceReportAvailability
                                            }
                                        />
                                    ) : activeTranscriptTab === "local" ? (
                                        <TranscriptionSection
                                            recordingId={recording.id}
                                            canTranscribe={canPrivateTranscribe}
                                            transcribeUnavailableReason={
                                                transcriptionUnavailableReason
                                            }
                                            snapshot={transcriptionSnapshot}
                                            isSubmitting={
                                                transcriptionSubmitting
                                            }
                                            onTranscribe={transcribeRecording}
                                            showSpeakerReview={false}
                                        />
                                    ) : transcriptionSnapshot.transcript?.text.trim() ? (
                                        <div data-part="recording-source-record-speakers-pane">
                                            <SpeakerLabelEditor
                                                recordingId={recording.id}
                                                speakerMap={liveSpeakerMap}
                                                onSpeakerMapChanged={
                                                    setLiveSpeakerMap
                                                }
                                            />
                                        </div>
                                    ) : (
                                        <Empty
                                            className={
                                                RECORDING_SOURCE_RECORD_EMPTY_CLASS_NAME
                                            }
                                            data-panel="recording-source-record-empty"
                                        >
                                            <EmptyHeader>
                                                <EmptyMedia
                                                    aria-hidden="true"
                                                    data-part="recording-source-record-empty-icon"
                                                    variant="icon"
                                                >
                                                    <FileText />
                                                </EmptyMedia>
                                                <EmptyTitle data-part="recording-source-record-empty-title">
                                                    {t(
                                                        "transcription.noTranscriptAvailable",
                                                    )}
                                                </EmptyTitle>
                                                <EmptyDescription data-part="recording-source-record-empty-description">
                                                    {t(
                                                        "recording.localWorkflowDescription",
                                                    )}
                                                </EmptyDescription>
                                            </EmptyHeader>
                                            <EmptyContent data-part="recording-source-record-empty-content">
                                                {t(
                                                    "recording.transcriptTabsHint",
                                                )}
                                            </EmptyContent>
                                        </Empty>
                                    )}
                                </div>
                            </section>
                        </div>
                    </section>
                </div>
            </main>
        </div>
    );
}
