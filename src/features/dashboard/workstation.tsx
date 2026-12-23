"use client";

import { Menu, MessageSquare, Mic, Music, PanelLeft, X } from "lucide-react";
import type { ComponentType } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { CopyButton } from "@/components/business/copy-button";
import { DetailHeader } from "@/components/business/detail-header";
import { FavoriteNavItem } from "@/components/business/favorite-nav-item";
import {
    FilterStack,
    type FilterStackNotice,
} from "@/components/business/filter-stack";
import { ListTitle } from "@/components/business/list-header";
import { RecordingListSkeleton } from "@/components/business/recording-list-skeleton";
import { RenameEditor } from "@/components/business/rename-editor";
import { Sidebar, SidebarSection } from "@/components/business/sidebar";
import { SOURCE_PROVIDER_MARKS } from "@/components/business/source-providers";
import type { SourceReportTone } from "@/components/business/source-report";
import {
    SourceRow,
    type SourceRowState,
} from "@/components/business/source-row";
import { SyncPill } from "@/components/business/sync-pill";
import { Breadcrumbs, Topbar } from "@/components/business/topbar";
import {
    TitlebarAvatarButton,
    WindowTitlebar,
} from "@/components/business/window-titlebar";
import { RefreshGlyph, TagGlyph } from "@/components/icons/glyphs";
import { useLanguage } from "@/components/language-provider";
import type { BadgeTone } from "@/components/ui/badge";
import { useConfirmDialog } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { IconButton } from "@/components/ui/icon-button";
import { Panel, PanelHeader, PanelScroll } from "@/components/ui/panel";
import { ActivityCenter } from "@/features/dashboard/components/activity-center";
import {
    type ActivityActionState,
    type ActivityItem,
    buildActivityItems,
    countPendingActivityItems,
    getActivityPanelState,
    getExpiredActivityDismissals,
    hasActivityProblem,
    isActivityWorkerDown,
    sourceSyncFailedActivityId,
} from "@/features/dashboard/components/activity-items";
import { DetailActions } from "@/features/dashboard/components/detail-actions";
import {
    LibrarySearch,
    type LibrarySearchFilter,
} from "@/features/dashboard/components/library-search";
import {
    RecordingList,
    RecordingListControls,
    type RecordingListGroup,
    RecordingListPagination,
    type RecordingListTagOption,
} from "@/features/dashboard/components/recording-list";
import {
    type RecordingListEmptyKind,
    RecordingListState,
} from "@/features/dashboard/components/recording-list-state";
import { SourceReportView } from "@/features/dashboard/components/source-report-view";
import { SystemBanner } from "@/features/dashboard/components/system-banner";
import { TranscriptionPanel } from "@/features/dashboard/components/transcription-panel";
import {
    DASHBOARD_FILTER_STATE_STORAGE_KEY,
    type DashboardFavoriteFilter,
    type DashboardFilterAction,
    type DashboardListMode,
    type DashboardTagFilter,
    DEFAULT_DASHBOARD_FILTER_STATE,
    dashboardFilterStateUrl,
    reduceDashboardFilterState,
    resolveSelectedTagFilterAvailability,
    restoreDashboardFilterState,
    serializeDashboardFilterState,
} from "@/features/dashboard/filter-state";
import {
    adaptRecordingListFacets,
    applyRecordingTagAssignmentToFacets,
    applyRecordingTagCatalogToFacets,
    buildRecordingListQueryParams,
    getRecordingTimelineFilter,
    hasRecordingListFilter,
    type RecordingListFacets,
    type RecordingListTimelineFilter,
    reconcileRecordingSelection,
} from "@/features/dashboard/recording-list-controller";
import {
    isRecordingListUrlCurrent,
    readRecordingListUrlState,
    recordingListUrl,
} from "@/features/dashboard/recording-list-url-state";
import {
    DISMISSED_TRANSCRIPTION_RUNS_STORAGE_KEY,
    type DismissedTranscriptionRuns,
    dismissTranscriptionRun,
    isTranscriptionRunDismissed,
    parseDismissedTranscriptionRuns,
} from "@/features/dashboard/retranscription-dismissals";
import {
    DASHBOARD_SOURCE_FILTER_STORAGE_KEY,
    type DashboardSourceFilter,
    parseDashboardSourceFilter,
    resolveConnectedSourceStatus,
} from "@/features/dashboard/source-filter-state";
import {
    type AiRenameState,
    aiRenameApplyStep,
    aiRenameFailureFromResponse,
    isSameAiRenameSession,
    nextTitleGenerationConfigured,
} from "@/features/recordings/ai-rename-flow";
import { AiRenamePreviewCard as AiRenamePreview } from "@/features/recordings/components/ai-rename-preview-card";
import { RecordingPlayer } from "@/features/recordings/components/recording-player";
import { RecordingTagManager } from "@/features/recordings/components/recording-tag-manager";
import { useDeleteLocalRecording } from "@/features/recordings/use-delete-local-recording";
import { SettingsDialog } from "@/features/settings/components/settings-dialog";
import { useDisplaySettingsStore } from "@/features/settings/display-settings-store";
import { usePlaybackSettingsStore } from "@/features/settings/playback-settings-store";
import {
    type SourceRepullSnapshot,
    useSourceRepull,
} from "@/features/source-report/use-source-repull";
import { type SyncWorkerErrorReason, useAutoSync } from "@/hooks/use-auto-sync";
import {
    type DataSourceDisplayState,
    getSourceProviderLabel,
} from "@/lib/data-sources/presentation";
import {
    formatRecordingDuration,
    formatTimeAgo,
    formatTimeUntil,
} from "@/lib/format-date";
import type { UiLanguage } from "@/lib/i18n";
import {
    refreshBrowserRoute,
    useBrowserRouteController,
} from "@/lib/platform/browser-router";
import {
    readBrowserStorage,
    writeBrowserStorage,
} from "@/lib/platform/browser-shell";
import { writeBrowserClipboardText } from "@/lib/platform/clipboard";
import { hasBrowserWindow } from "@/lib/platform/runtime";
import {
    applyRecordingTagCatalog,
    type RecordingTag,
} from "@/lib/recording-tags";
import {
    getTranscriptionFailureText,
    getTranscriptionJobDisplayState,
    getTranscriptionJobStateLabelKey,
    isActiveTranscriptionJob,
} from "@/lib/transcription/job-display";
import {
    arePublicTranscriptionJobsEqual,
    type PublicTranscriptionJob,
} from "@/lib/transcription/job-state";
import { applySpeakerMap } from "@/lib/transcription/voice-transcribe-metadata";
import { cn } from "@/lib/utils";
import { getDataSources } from "@/services/data-sources";
import {
    pollRecordingTranscription,
    queueRecordingTranscription,
} from "@/services/transcription";
import type { Recording } from "@/types/recording";
import type { CanonicalSettingsSection } from "@/types/settings";

type TranscriptionData = {
    hasTranscript?: boolean;
    text?: string | null;
    language?: string | null;
    speakerMap?: Record<string, string> | null;
    segments?: TranscriptSegmentData[] | null;
};

type TranscriptSegmentData = {
    text?: string | null;
    speakerLabel?: string | null;
    displaySpeaker?: string | null;
    startMs?: number | null;
    endMs?: number | null;
};

type TranscriptTurn = {
    text: string;
    speakerName?: string | null;
    startMs?: number | null;
    endMs?: number | null;
};

type TranscriptionPollTranscriptData = {
    text?: string | null;
    detectedLanguage?: string | null;
    speakerMap?: Record<string, string> | null;
    segments?: TranscriptSegmentData[] | null;
};

type TranscriptionJobData = {
    status: string;
    remoteStatus?: string | null;
    requestedAt?: string;
    completedAt?: string;
    failureReason?: string;
};

type QueriedRecording = Recording & {
    transcript?: {
        rawText?: string | null;
        detectedLanguage?: string | null;
        speakerMap?: Record<string, string> | null;
    } | null;
    transcriptionJob?: TranscriptionJobData | null;
};

type RecordingQueryResponse = {
    anchorPage: number | null;
    facets?: unknown;
    recordings: QueriedRecording[];
    pagination: {
        page: number;
        pageSize: number;
        total: number;
    };
};

type WorkstationProps = {
    recordings: Recording[];
    transcriptions: Map<string, TranscriptionData>;
    transcriptionJobs: Map<string, TranscriptionJobData>;
    pagination?: RecordingQueryResponse["pagination"];
    user?: {
        email?: string | null;
        name?: string | null;
    };
};

function buildPagedRecordingMaps(recordings: QueriedRecording[]) {
    const transcriptions = new Map<string, TranscriptionData>();
    const transcriptionJobs = new Map<string, TranscriptionJobData>();

    for (const recording of recordings) {
        if (recording.transcript) {
            transcriptions.set(recording.id, {
                hasTranscript: Boolean(recording.transcript.rawText?.trim()),
                text: recording.transcript.rawText ?? null,
                language: recording.transcript.detectedLanguage ?? null,
                speakerMap: recording.transcript.speakerMap ?? null,
            });
        }
        if (recording.transcriptionJob) {
            transcriptionJobs.set(recording.id, recording.transcriptionJob);
        }
    }

    return { transcriptions, transcriptionJobs };
}

function mergeTranscriptionData(
    current: TranscriptionData | undefined,
    incoming: TranscriptionData,
) {
    if (!current) {
        return incoming;
    }

    const textChanged =
        incoming.text !== undefined && incoming.text !== current.text;

    return {
        ...current,
        ...incoming,
        text: incoming.text === undefined ? current.text : incoming.text,
        language:
            incoming.language === undefined
                ? current.language
                : incoming.language,
        speakerMap:
            incoming.speakerMap === undefined
                ? current.speakerMap
                : incoming.speakerMap,
        segments:
            incoming.segments === undefined
                ? textChanged
                    ? undefined
                    : current.segments
                : incoming.segments,
    };
}

function areSpeakerMapsEqual(
    left: Record<string, string> | null | undefined,
    right: Record<string, string> | null | undefined,
) {
    if (left === right) {
        return true;
    }

    const leftEntries = Object.entries(left ?? {});
    const rightEntries = Object.entries(right ?? {});
    return (
        leftEntries.length === rightEntries.length &&
        leftEntries.every(([key, value]) => right?.[key] === value)
    );
}

function areTranscriptSegmentsEqual(
    left: TranscriptSegmentData[] | null | undefined,
    right: TranscriptSegmentData[] | null | undefined,
) {
    if (left === right) {
        return true;
    }
    if (!left || !right || left.length !== right.length) {
        return false;
    }

    return left.every((segment, index) => {
        const candidate = right[index];
        return (
            candidate?.text === segment.text &&
            candidate.speakerLabel === segment.speakerLabel &&
            candidate.displaySpeaker === segment.displaySpeaker &&
            candidate.startMs === segment.startMs &&
            candidate.endMs === segment.endMs
        );
    });
}

function areTranscriptionsEqual(
    left: TranscriptionData | undefined,
    right: TranscriptionData | undefined,
) {
    return (
        left === right ||
        (left?.hasTranscript === right?.hasTranscript &&
            left?.text === right?.text &&
            left?.language === right?.language &&
            areSpeakerMapsEqual(left?.speakerMap, right?.speakerMap) &&
            areTranscriptSegmentsEqual(left?.segments, right?.segments))
    );
}

function reconcileTranscriptionMaps(
    current: Map<string, TranscriptionData>,
    incoming: Map<string, TranscriptionData>,
) {
    const next = new Map(
        Array.from(incoming, ([recordingId, transcription]) => [
            recordingId,
            mergeTranscriptionData(current.get(recordingId), transcription),
        ]),
    );

    if (
        current.size === next.size &&
        Array.from(next).every(([recordingId, transcription]) =>
            areTranscriptionsEqual(current.get(recordingId), transcription),
        )
    ) {
        return current;
    }

    return next;
}

type DetailTab = "transcript" | "speakers" | "source";
type TimelineFilter = RecordingListTimelineFilter;
type RecordingListViewState = "loading" | "ready" | RecordingListEmptyKind;
type RetxState =
    | "idle"
    | "queued"
    | "running"
    | "failed"
    | "submit-failed"
    | "completed"
    | "unavailable";
type DashboardCopyAction =
    | "local-transcript"
    | "source-transcript"
    | "source-report"
    | null;
type DashboardCopyFeedback = {
    action: Exclude<DashboardCopyAction, null>;
    state: "ok" | "err";
} | null;
type SourceReportViewState = "idle" | "loading" | "loaded" | "error";
type SourceReportCopyState = "ready" | "missing" | "loading" | "error";
type SourceReportSegmentData = {
    speaker?: string | null;
    startMs?: number | null;
    endMs?: number | null;
    text?: string | null;
};
type SourceActionAvailability = {
    available?: boolean;
    reason?: string | null;
};
type SourceOpenAction = SourceActionAvailability & {
    url?: string | null;
};
type SourceReportData = {
    sourceProvider?: string;
    filename?: string;
    transcriptReady?: boolean | string;
    summaryReady?: boolean | string;
    transcript?: {
        text?: string | null;
        segmentCount?: number | null;
        segments?: SourceReportSegmentData[];
    } | null;
    summaryMarkdown?: string | null;
    detail?: Record<string, unknown> | null;
    sourceActions?: {
        openSource?: SourceOpenAction | null;
        repullSource?: SourceActionAvailability | null;
    } | null;
    repull?: SourceRepullSnapshot | null;
    sourceUpdatedAt?: string | null;
};
type SourceReportSnapshot = {
    recordingId: string | null;
    state: SourceReportViewState;
    data: SourceReportData | null;
    error: string;
};
type SourceStatus =
    | "loading"
    | "connected"
    | "connected-empty"
    | "syncing"
    | "sync-error"
    | "no-results"
    | "needs-setup"
    | "expired"
    | "paused"
    | "planned";
type SyncButtonState = "idle" | "queued" | "running" | "success" | "error";

type Translator = (
    key: string,
    replacements?: Record<string, string | number>,
) => string;

const SETTINGS_DATA_SOURCE_PROVIDER_STORAGE_KEY =
    "settings-data-source-provider";
const DASHBOARD_SIDEBAR_COLLAPSED_STORAGE_KEY = "dashboard-sidebar-collapsed";
const SOURCE_DRAWER_FOCUSABLE_SELECTOR =
    'button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
const DETAIL_FOCUSABLE_SELECTOR =
    'button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[contenteditable="true"],[tabindex]:not([tabindex="-1"])';
// Below this the sidebar folds to its icons so that list and detail keep a
// readable width; page zoom counts as a narrower window.
const NARROW_WORKSPACE_MEDIA_QUERY = "(width < 1024px)";
// The same condition Tailwind emits for `max-[861px]`, so the script and the
// styles switch together at every width, fractional ones included.
const MOBILE_DETAIL_MEDIA_QUERY = "(width < 861px)";
const FAVORITES: {
    value: DashboardFavoriteFilter;
    icon: ComponentType<{ "aria-hidden": "true" }>;
}[] = [
    { value: "all", icon: Mic },
    { value: "transcribed", icon: MessageSquare },
    { value: "tags", icon: TagGlyph },
];
function tagFilterValue(tagId: string): DashboardTagFilter {
    return `tag:${tagId}`;
}

function tagIdFromFilter(value: DashboardTagFilter) {
    return value.startsWith("tag:") ? value.slice(4) : null;
}

function providerLabel(provider: string, language: UiLanguage) {
    return (
        getSourceProviderLabel(provider, language) ??
        SOURCE_PROVIDER_MARKS.find((source) => source.key === provider)
            ?.label ??
        provider
    );
}

function sourceOpenLabel(
    provider: string | null | undefined,
    language: UiLanguage,
    t: Translator,
) {
    if (!provider) {
        return t("sourceReport.openSource");
    }

    const label = providerLabel(provider, language);
    return t("sourceReport.openInProvider", { provider: label });
}

function sourceReportDetailText(
    detail: Record<string, unknown> | null | undefined,
    keys: string[],
) {
    for (const key of keys) {
        const value = detail?.[key];
        if (typeof value === "string" && value.trim()) {
            return value.trim();
        }
        if (typeof value === "number" && Number.isFinite(value)) {
            return String(value);
        }
    }
    return null;
}

function sourceReportSummaryLines(markdown: string) {
    return markdown
        .split(/\r?\n/)
        .map((line) =>
            line
                .trim()
                .replace(/^#{1,6}\s+/, "")
                .replace(/^[-*]\s+/, ""),
        )
        .filter(Boolean);
}

function formatSourceReportDate(value: string | null | undefined) {
    if (!value) return "--";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")} ${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

function formatAbsoluteDate(value: string, language: UiLanguage) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return new Intl.DateTimeFormat(language, {
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
    }).format(date);
}

function formatRelativeDate(
    value: string,
    language: UiLanguage,
    t: Translator,
) {
    const date = new Date(value);
    const diff = Date.now() - date.getTime();
    if (Number.isNaN(date.getTime()) || diff < 0) {
        return t("recordingDetail.relativeJustNow");
    }
    const hours = Math.floor(diff / 3_600_000);
    if (hours < 1) return t("recordingDetail.relativeWithinHour");
    if (hours < 24) {
        return t("recordingDetail.relativeHoursAgo", { count: hours });
    }
    const days = Math.floor(hours / 24);
    if (days < 7) {
        return t("recordingDetail.relativeDaysAgo", { count: days });
    }
    return formatAbsoluteDate(value, language);
}

function getDayBucket(value: string, t: Translator) {
    const bucket = getTimelineFilter(value);
    return t(`recordingList.timeline.${bucket}`);
}

function getTimelineFilter(value: string): TimelineFilter {
    return getRecordingTimelineFilter(value);
}

function transcriptTurns(
    transcription: TranscriptionData | null | undefined,
): TranscriptTurn[] {
    const segmentTurns =
        transcription?.segments?.flatMap((segment) => {
            const text = segment.text?.trim();
            if (!text) {
                return [];
            }

            return [
                {
                    text,
                    speakerName:
                        segment.displaySpeaker?.trim() ||
                        segment.speakerLabel?.trim() ||
                        null,
                    startMs: segment.startMs,
                    endMs: segment.endMs,
                },
            ];
        }) ?? [];
    if (segmentTurns.length > 0) {
        return segmentTurns;
    }

    const trimmed = applySpeakerMap(
        transcription?.text ?? "",
        transcription?.speakerMap,
    ).trim();
    if (!trimmed) return [];
    const paragraphs = trimmed
        .split(/\n{2,}/)
        .map((part) => part.trim())
        .filter(Boolean);
    const turns = paragraphs.length > 0 ? paragraphs : [trimmed];
    return turns.map((text) => ({ text }));
}

function formatSourceTimestamp(valueMs: number | null | undefined) {
    if (valueMs == null || !Number.isFinite(valueMs)) {
        return null;
    }

    const totalSeconds = Math.max(0, Math.floor(valueMs / 1000));
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;

    if (hours > 0) {
        return `${hours}:${minutes.toString().padStart(2, "0")}:${seconds
            .toString()
            .padStart(2, "0")}`;
    }

    return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

function formatSourceReportTimestamp(valueMs: number | null | undefined) {
    const timestamp = formatSourceTimestamp(valueMs);
    if (!timestamp) return null;
    const parts = timestamp.split(":");
    if (parts.length === 2) {
        return `${parts[0].padStart(2, "0")}:${parts[1]}`;
    }
    return timestamp;
}

function buildSourceTranscriptCopyText(report: SourceReportData | null) {
    const transcript = report?.transcript;
    if (!transcript) {
        return "";
    }

    const segments = transcript.segments ?? [];
    if (segments.length === 0) {
        return transcript.text ?? "";
    }

    return segments
        .map((segment) => {
            const start = formatSourceTimestamp(segment.startMs);
            const end = formatSourceTimestamp(segment.endMs);
            const timeRange =
                start && end ? `${start} - ${end}` : (start ?? end);
            const heading = [timeRange, segment.speaker]
                .filter(Boolean)
                .join(" · ");
            const body = segment.text ?? "";
            return heading ? `${heading}\n${body}`.trim() : body;
        })
        .filter((segment) => segment.trim())
        .join("\n\n");
}

function getSourceReportSubState(
    transcriptAvailable: boolean,
    reportAvailable: boolean,
) {
    if (transcriptAvailable && reportAvailable) return "complete";
    if (!transcriptAvailable && !reportAvailable) return "both-missing";
    if (!transcriptAvailable) return "transcript-missing";
    return "summary-missing";
}

type SourceReportReadinessState =
    | "ready"
    | "failed"
    | "generating"
    | "missing"
    | "unknown";

function sourceReportReadinessState(
    readiness: boolean | string | null | undefined,
    hasReadableContent: boolean,
): SourceReportReadinessState {
    if (readiness === true || hasReadableContent) {
        return "ready";
    }
    if (readiness === false || readiness == null) {
        return "missing";
    }

    const normalized = readiness.trim().toLowerCase();
    if (
        /^(?:ready|completed|complete|succeeded|success|已就绪|已生成)$/.test(
            normalized,
        )
    ) {
        return "ready";
    }
    if (/^(?:failed|failure|error|失败)$/.test(normalized)) {
        return "failed";
    }
    if (
        /^(?:pending|queued|running|processing|generating|生成中|处理中|待处理)$/.test(
            normalized,
        )
    ) {
        return "generating";
    }
    if (
        /^(?:missing|none|unavailable|not[-_ ]?generated|未生成|缺失)$/.test(
            normalized,
        )
    ) {
        return "missing";
    }
    return "unknown";
}

function sourceReportReadinessLabel(
    state: SourceReportReadinessState,
    t: Translator,
) {
    switch (state) {
        case "ready":
            return t("sourceReport.generated");
        case "failed":
            return t("sourceReport.failed");
        case "generating":
            return t("sourceReport.generating");
        case "missing":
            return t("sourceReport.notGenerated");
        case "unknown":
            return t("sourceReport.unknown");
    }
}

function sourceReportReadinessTone(
    state: SourceReportReadinessState,
): SourceReportTone {
    if (state === "ready") return "ok";
    if (state === "failed") return "err";
    if (state === "generating" || state === "missing") return "warn";
    return "neu";
}

type SourceReportSyncState =
    | "synced"
    | "syncing"
    | "pending"
    | "failed"
    | "unknown";

function sourceReportSyncState(
    detail: Record<string, unknown> | null | undefined,
): SourceReportSyncState {
    const rawState = sourceReportDetailText(detail, [
        "status",
        "syncStatus",
        "sourceStatus",
    ]);
    if (!rawState) return "synced";
    const normalized = rawState.trim().toLowerCase();
    if (
        /^(?:synced|ready|completed|complete|success|succeeded)$/.test(
            normalized,
        )
    ) {
        return "synced";
    }
    if (/^(?:syncing|running|processing|updating)$/.test(normalized)) {
        return "syncing";
    }
    if (/^(?:pending|queued|waiting)$/.test(normalized)) {
        return "pending";
    }
    if (/^(?:failed|failure|error)$/.test(normalized)) {
        return "failed";
    }
    return "unknown";
}

function sourceReportSyncLabel(state: SourceReportSyncState, t: Translator) {
    switch (state) {
        case "synced":
            return t("sourceReport.synced");
        case "syncing":
            return t("sourceReport.syncing");
        case "pending":
            return t("sourceReport.syncPending");
        case "failed":
            return t("sourceReport.syncFailed");
        case "unknown":
            return t("sourceReport.unknown");
    }
}

function sourceReportSyncTone(state: SourceReportSyncState): SourceReportTone {
    if (state === "synced") return "ok";
    if (state === "failed") return "err";
    if (state === "syncing" || state === "pending") return "warn";
    return "neu";
}

function getSourceCopyState(
    sourceState: SourceReportViewState,
    available: boolean,
): SourceReportCopyState {
    if (sourceState === "error") return "error";
    if (sourceState === "loaded") {
        return available ? "ready" : "missing";
    }
    return "loading";
}

function getUserDisplayName(user: WorkstationProps["user"]) {
    return user?.name?.trim() || user?.email?.split("@")[0] || "BetterAINote";
}

function hasTranscriptContent(
    transcription: TranscriptionData | null | undefined,
) {
    return Boolean(
        transcription?.text?.trim() ||
            transcription?.segments?.some((segment) =>
                Boolean(segment.text?.trim()),
            ),
    );
}

type RecordingListStatus = {
    label: string;
    tone: BadgeTone;
};

function getRecordingListStatus(
    recording: Recording,
    transcription: TranscriptionData | null | undefined,
    job: TranscriptionJobData | null | undefined,
    t: Translator,
): RecordingListStatus {
    if (job?.status === "failed") {
        return {
            label: t("recordingList.status.failed"),
            tone: "err",
        };
    }
    const activeStateKey = getTranscriptionJobStateLabelKey(job);
    if (activeStateKey) {
        return {
            label: t(activeStateKey),
            tone: "warn",
        };
    }
    if (hasTranscriptContent(transcription) || transcription?.hasTranscript) {
        return {
            label: t("recordingList.status.updated"),
            tone: "ok",
        };
    }
    if (recording.upstreamDeleted) {
        return {
            label: t("recordingList.status.localOnly"),
            tone: "info",
        };
    }
    return {
        label: t("recordingList.status.pending"),
        tone: "neu",
    };
}

function getRetxStateFromActiveJob(
    job: TranscriptionJobData | null | undefined,
): Extract<RetxState, "queued" | "running"> | null {
    const displayState = getTranscriptionJobDisplayState(job);
    if (!displayState) {
        return null;
    }

    return displayState === "queuedLocal" || displayState === "queuedRemote"
        ? "queued"
        : "running";
}

function getSourceRowState(
    status: SourceStatus,
    active: boolean,
): SourceRowState {
    if (status === "syncing" || status === "loading") {
        return "syncing";
    }
    if (status === "sync-error") {
        return "sync-error";
    }
    if (status === "expired") {
        return "expired";
    }
    if (status === "no-results") {
        return "no-results";
    }
    if (status === "planned" || status === "paused") {
        return "disabled";
    }
    if (status === "needs-setup") {
        return "needs-setup";
    }
    return active ? "connected-active" : "connected-idle";
}

function sourceRowDisabled(status: SourceStatus) {
    return status === "planned" || status === "paused";
}

function sourceActionKind(status: SourceStatus) {
    if (status === "sync-error") return "retry";
    if (status === "needs-setup") return "connect";
    if (status === "expired") return "reauth";
    return null;
}

function getFavoriteLabel(value: DashboardFavoriteFilter, t: Translator) {
    switch (value) {
        case "all":
            return t("dashboardFavorites.allRecordings");
        case "transcribed":
            return t("dashboardFavorites.transcribed");
        case "tags":
            return t("dashboardFavorites.tags");
    }
}

function getSourceStatusLabel(status: SourceStatus, t: Translator) {
    switch (status) {
        case "loading":
            return t("sourceProviderRows.status.loading");
        case "connected":
            return t("sourceProviderRows.status.connected");
        case "connected-empty":
            return t("sourceProviderRows.status.connectedEmpty");
        case "syncing":
            return t("sourceProviderRows.status.syncing");
        case "sync-error":
            return t("sourceProviderRows.status.syncError");
        case "no-results":
            return t("sourceProviderRows.status.noResults");
        case "expired":
            return t("sourceProviderRows.status.expired");
        case "paused":
            return t("sourceProviderRows.status.paused");
        case "planned":
            return t("sourceProviderRows.status.planned");
        case "needs-setup":
            return t("sourceProviderRows.status.needsSetup");
    }
}

function sourceNeedsSettings(status: SourceStatus) {
    return status === "needs-setup" || status === "expired";
}

function syncStateLabel(state: SyncButtonState, t: Translator) {
    switch (state) {
        case "queued":
            return t("activityOverlay.actions.queued");
        case "running":
            return t("activityOverlay.actions.updatingShort");
        case "success":
            return t("activityOverlay.actions.done");
        case "error":
            return t("activityOverlay.actions.retry");
        case "idle":
            return t("activityOverlay.actions.update");
    }
}

function syncSystemBannerState(
    reason: SyncWorkerErrorReason | null | undefined,
    error: string | null | undefined,
) {
    if (reason === "database-locked") return "db-locked" as const;
    if (reason === "permission-denied") return "permission-denied" as const;
    if (reason === "runtime-unavailable") {
        return "runtime-unavailable" as const;
    }
    if (!error) return null;
    const normalized = error.toLowerCase();
    if (
        normalized.includes("sqlite_busy") ||
        normalized.includes("database is locked") ||
        normalized.includes("database locked") ||
        normalized.includes("db locked") ||
        normalized.includes("数据库") ||
        normalized.includes("占用")
    ) {
        return "db-locked" as const;
    }
    if (
        normalized.includes("eacces") ||
        normalized.includes("eperm") ||
        normalized.includes("permission denied") ||
        normalized.includes("permission") ||
        normalized.includes("denied") ||
        normalized.includes("权限") ||
        normalized.includes("未授权") ||
        normalized.includes("完全磁盘访问")
    ) {
        return "permission-denied" as const;
    }
    return null;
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

export function Workstation({
    recordings,
    transcriptions,
    transcriptionJobs,
    pagination,
    user,
}: WorkstationProps) {
    const confirm = useConfirmDialog();
    const deleteLocalRecording = useDeleteLocalRecording();
    const { language, t } = useLanguage();
    const router = useBrowserRouteController();
    const { hasLoaded: displaySettingsLoaded, settings: displaySettings } =
        useDisplaySettingsStore();
    const { hasLoaded: playbackSettingsLoaded, settings: playbackSettings } =
        usePlaybackSettingsStore();
    const itemsPerPage = Math.max(1, displaySettings.itemsPerPage || 50);
    const [hydrated, setHydrated] = useState(false);
    const [liveRecordings, setLiveRecordings] = useState(recordings);
    const [liveTranscriptions, setLiveTranscriptions] = useState(
        () => new Map(transcriptions),
    );
    const loadingTranscriptIdsRef = useRef<Set<string>>(new Set());
    const [loadingTranscriptIds, setLoadingTranscriptIds] = useState<
        Set<string>
    >(() => new Set());
    const [transcriptLoadErrors, setTranscriptLoadErrors] = useState<
        Map<string, string>
    >(() => new Map());
    const [liveJobs, setLiveJobs] = useState(transcriptionJobs);
    const [dashboardFilterState, setDashboardFilterState] = useState(
        DEFAULT_DASHBOARD_FILTER_STATE,
    );
    const { favorite, listMode, selectedTagFilter } = dashboardFilterState;
    const [source, setSource] = useState<DashboardSourceFilter>("all");
    const [selectedId, setSelectedId] = useState(recordings[0]?.id ?? "");
    const selectedIdRef = useRef(selectedId);
    selectedIdRef.current = selectedId;
    const firstListedIdRef = useRef("");
    const [requestedRecordingId, setRequestedRecordingId] = useState<
        string | null
    >(null);
    const [missingRequestedRecordingId, setMissingRequestedRecordingId] =
        useState<string | null>(null);
    const [detailOpen, setDetailOpen] = useState(false);
    const [detailMobileViewport, setDetailMobileViewport] = useState(false);
    const [collapsed, setCollapsed] = useState(false);
    const [narrowViewport, setNarrowViewport] = useState(false);
    const [drawerOpen, setDrawerOpen] = useState(false);
    const [searchOpen, setSearchOpen] = useState(false);
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [timelineFilter, setTimelineFilter] = useState<TimelineFilter>("all");
    const [tagFilterOpen, setTagFilterOpen] = useState(false);
    const [listPage, setListPage] = useState(1);
    const [recordingPage, setRecordingPage] = useState({
        page: pagination?.page ?? 1,
        pageSize: itemsPerPage,
        total: pagination?.total ?? recordings.length,
    });
    const [recordingListLoading, setRecordingListLoading] = useState(false);
    const [recordingListError, setRecordingListError] = useState(false);
    const recordingListPendingRef = useRef(false);
    const quietRecordingListReloadRef = useRef(false);
    const loadedRecordingListQueryRef = useRef<string | null>(null);
    const [recordingListRequestVersion, setRecordingListRequestVersion] =
        useState(0);
    // Re-reads the page and its totals in place, without the loading skeleton.
    const reloadRecordingListQuietly = useCallback(() => {
        quietRecordingListReloadRef.current = true;
        setRecordingListRequestVersion((version) => version + 1);
    }, []);
    const [recordingFacets, setRecordingFacets] =
        useState<RecordingListFacets | null>(null);
    const [detailTab, setDetailTab] = useState<DetailTab>("transcript");
    const [librarySearchFilter, setLibrarySearchFilter] =
        useState<LibrarySearchFilter | null>(null);
    const [editingTitle, setEditingTitle] = useState(false);
    const [draftTitle, setDraftTitle] = useState(recordings[0]?.filename ?? "");
    const [renaming, setRenaming] = useState(false);
    const [renameError, setRenameError] = useState<string | null>(null);
    const [moreOpen, setMoreOpen] = useState(false);
    const [tagOpen, setTagOpen] = useState(false);
    const [availableTags, setAvailableTags] = useState<RecordingTag[]>([]);
    const [tagCatalog, setTagCatalog] = useState<{
        selectedTagFilter: DashboardTagFilter;
        tags: RecordingTag[];
    } | null>(null);
    const [tagLoadError, setTagLoadError] = useState("");
    const [aiOpen, setAiOpen] = useState(false);
    const [aiState, setAiState] = useState<AiRenameState>("loading");
    const [aiPreviewTitle, setAiPreviewTitle] = useState("");
    const [aiError, setAiError] = useState("");
    const aiRequestIdRef = useRef(0);
    const aiServerUnavailableRef = useRef(false);
    const [aiApplying, setAiApplying] = useState(false);
    const [titleGenerationConfigured, setTitleGenerationConfigured] = useState<
        boolean | null
    >(null);
    const [retxStates, setRetxStates] = useState<Map<string, RetxState>>(
        () => new Map(),
    );
    const [dismissedTranscriptionRuns, setDismissedTranscriptionRuns] =
        useState<DismissedTranscriptionRuns>({});
    const [copyingAction, setCopyingAction] =
        useState<DashboardCopyAction>(null);
    const [copyFeedback, setCopyFeedback] =
        useState<DashboardCopyFeedback>(null);
    const [sourceReport, setSourceReport] = useState<SourceReportSnapshot>({
        recordingId: recordings[0]?.id ?? null,
        state: "idle",
        data: null,
        error: "",
    });
    const [dataSources, setDataSources] = useState<DataSourceDisplayState[]>(
        [],
    );
    const [dataSourcesLoading, setDataSourcesLoading] = useState(true);
    const [dataSourcesError, setDataSourcesError] = useState("");
    const [activityOpen, setActivityOpen] = useState(false);
    const [dismissedActivityIds, setDismissedActivityIds] = useState<
        Set<string>
    >(() => new Set());
    const [activityItemActionStates, setActivityItemActionStates] = useState<
        ReadonlyMap<string, ActivityActionState>
    >(() => new Map());
    // Recordings whose transcription finished while this page was open; they
    // surface as "transcription-resolved" Activity Center items.
    const [resolvedTranscriptionIds, setResolvedTranscriptionIds] = useState<
        ReadonlySet<string>
    >(() => new Set());
    const [activitySyncActionState, setActivitySyncActionState] = useState<
        "idle" | "busy" | "done" | "error"
    >("idle");
    const sourceDrawerRef = useRef<HTMLElement | null>(null);
    const drawerTriggerRef = useRef<HTMLButtonElement | null>(null);
    const activityTriggerRef = useRef<HTMLButtonElement | null>(null);
    const settingsTriggerRef = useRef<HTMLButtonElement | null>(null);
    const renameTriggerRef = useRef<HTMLButtonElement | null>(null);
    const moreTriggerRef = useRef<HTMLButtonElement | null>(null);
    const activityOverlayRef = useRef<HTMLDivElement | null>(null);
    const activityPanelRef = useRef<HTMLDivElement | null>(null);
    const tagFilterRef = useRef<HTMLDivElement | null>(null);
    const detailPanelRef = useRef<HTMLElement | null>(null);
    const detailBackRef = useRef<HTMLButtonElement | null>(null);
    const detailWasSheetRef = useRef(false);
    const recordingRowRefs = useRef(new Map<string, HTMLButtonElement>());
    const restoreActivityFocusRef = useRef(false);
    const activityFocusRestoreTimerRefs = useRef<number[]>([]);
    const copyFeedbackTimerRef = useRef<number | null>(null);
    const sourceReportRequestRef = useRef<{
        controller: AbortController;
        id: number;
        recordingId: string;
    } | null>(null);
    const sourceReportRequestIdRef = useRef(0);
    const previousRecordingQueryResetKeyRef = useRef<string | null>(null);
    const requestedRecordingIdRef = useRef<string | null>(null);
    const selectedRecordingIdRef = useRef<string | null>(
        recordings[0]?.id ?? null,
    );
    const transcriptionOperationVersionRef = useRef(0);
    const transcriptionPollsRef = useRef(
        new Map<
            string,
            { controller: AbortController; operationVersion: number }
        >(),
    );
    const transcriptionRequestsRef = useRef(
        new Map<
            string,
            { controller: AbortController; operationVersion: number }
        >(),
    );

    const setRecordingRetxState = useCallback(
        (recordingId: string, state: RetxState) => {
            setRetxStates((current) => {
                if ((current.get(recordingId) ?? "idle") === state) {
                    return current;
                }
                const next = new Map(current);
                if (state === "idle") {
                    next.delete(recordingId);
                } else {
                    next.set(recordingId, state);
                }
                return next;
            });
        },
        [],
    );

    useEffect(
        () => () => {
            for (const request of transcriptionRequestsRef.current.values()) {
                request.controller.abort();
            }
            transcriptionRequestsRef.current.clear();
        },
        [],
    );

    const searchResultRecordingIdRef = useRef<string | null>(null);
    const updateRequestedRecordingId = useCallback(
        (recordingId: string | null) => {
            searchResultRecordingIdRef.current = null;
            requestedRecordingIdRef.current = recordingId;
            setRequestedRecordingId(recordingId);
            setMissingRequestedRecordingId(null);
        },
        [],
    );

    const settleMissingRequestedRecordingId = useCallback(
        (recordingId: string) => {
            requestedRecordingIdRef.current = null;
            setRequestedRecordingId(null);
            setMissingRequestedRecordingId(recordingId);
        },
        [],
    );

    const loadDataSources = useCallback(async () => {
        setDataSourcesLoading(true);
        setDataSourcesError("");
        try {
            const data = await getDataSources();
            setDataSources(data.sources);
        } catch {
            setDataSources([]);
            setDataSourcesError(t("recordingDetail.dataSourcesLoadFailed"));
        } finally {
            setDataSourcesLoading(false);
        }
    }, [t]);

    const clearActivityFocusRestoreTimers = useCallback(() => {
        for (const timer of activityFocusRestoreTimerRefs.current) {
            window.clearTimeout(timer);
        }
        activityFocusRestoreTimerRefs.current = [];
    }, []);

    const restoreActivityTriggerFocus = useCallback(() => {
        clearActivityFocusRestoreTimers();
        restoreActivityFocusRef.current = true;

        const focusTrigger = () => {
            if (!restoreActivityFocusRef.current) return;
            const activeElement = document.activeElement;
            const activeHTMLElement =
                activeElement instanceof HTMLElement ? activeElement : null;
            const shouldRestoreFocus =
                !activeHTMLElement ||
                activeElement === document.body ||
                activeElement === document.documentElement ||
                activityPanelRef.current?.contains(activeElement) ||
                activeElement === activityTriggerRef.current ||
                activeElement === settingsTriggerRef.current;

            if (shouldRestoreFocus) {
                activityTriggerRef.current?.focus({ preventScroll: true });
            }
        };

        focusTrigger();
        const restoreDelays = [0, 50, 250, 750, 1250, 2000, 2100];
        activityFocusRestoreTimerRefs.current = restoreDelays.map(
            (delay, index) =>
                window.setTimeout(() => {
                    focusTrigger();
                    if (index === restoreDelays.length - 1) {
                        restoreActivityFocusRef.current = false;
                        activityFocusRestoreTimerRefs.current = [];
                    }
                }, delay),
        );
    }, [clearActivityFocusRestoreTimers]);

    const closeActivityOverlay = useCallback(
        (options: { restoreFocus?: boolean } = {}) => {
            if (options.restoreFocus) {
                restoreActivityTriggerFocus();
            } else {
                clearActivityFocusRestoreTimers();
                restoreActivityFocusRef.current = false;
            }
            setActivityOpen(false);
        },
        [clearActivityFocusRestoreTimers, restoreActivityTriggerFocus],
    );

    const selectSource = useCallback((nextSource: DashboardSourceFilter) => {
        setSource(nextSource);
        writeBrowserStorage(DASHBOARD_SOURCE_FILTER_STORAGE_KEY, nextSource);
    }, []);

    const updateDashboardFilterState = useCallback(
        (action: DashboardFilterAction) => {
            setDashboardFilterState((current) =>
                reduceDashboardFilterState(current, action),
            );
        },
        [],
    );

    const selectFavorite = useCallback(
        (nextFavorite: DashboardFavoriteFilter) => {
            updateDashboardFilterState({
                type: "favorite",
                value: nextFavorite,
            });
        },
        [updateDashboardFilterState],
    );

    const selectTagFilter = useCallback(
        (nextTagFilter: DashboardTagFilter) => {
            updateDashboardFilterState({
                type: "tag-filter",
                value: nextTagFilter,
            });
        },
        [updateDashboardFilterState],
    );

    const clearRecordingListFilters = useCallback(() => {
        selectFavorite("all");
        selectSource("all");
        setLibrarySearchFilter(null);
        setTimelineFilter("all");
        selectTagFilter("all");
    }, [selectFavorite, selectSource, selectTagFilter]);

    useEffect(() => {
        const urlState = readRecordingListUrlState(window.location.search);
        updateRequestedRecordingId(urlState.recordingId);
        setListPage(urlState.page);
        setDetailOpen(urlState.detailOpen);
        if (urlState.recordingId) {
            setSelectedId(urlState.recordingId);
        }
        setHydrated(true);
        setDismissedTranscriptionRuns(
            parseDismissedTranscriptionRuns(
                readBrowserStorage(DISMISSED_TRANSCRIPTION_RUNS_STORAGE_KEY),
            ),
        );
        setCollapsed(
            readBrowserStorage(DASHBOARD_SIDEBAR_COLLAPSED_STORAGE_KEY) ===
                "true",
        );
        setSource(
            parseDashboardSourceFilter(
                readBrowserStorage(DASHBOARD_SOURCE_FILTER_STORAGE_KEY),
            ),
        );
        setDashboardFilterState(
            restoreDashboardFilterState({
                search: window.location.search,
                storedValue: readBrowserStorage(
                    DASHBOARD_FILTER_STATE_STORAGE_KEY,
                ),
            }),
        );
    }, [updateRequestedRecordingId]);

    useEffect(() => {
        if (!hydrated) return;

        const handlePopState = () => {
            const urlState = readRecordingListUrlState(window.location.search);
            updateRequestedRecordingId(urlState.recordingId);
            setListPage(urlState.page);
            setDetailOpen(urlState.detailOpen);
            // Without a recording in the URL the list shows its default
            // selection; a phone returns to the row it came from.
            setSelectedId(
                (currentId) =>
                    urlState.recordingId ??
                    (window.matchMedia(MOBILE_DETAIL_MEDIA_QUERY).matches
                        ? currentId
                        : firstListedIdRef.current),
            );
        };

        window.addEventListener("popstate", handlePopState);
        return () => window.removeEventListener("popstate", handlePopState);
    }, [hydrated, updateRequestedRecordingId]);

    useEffect(() => {
        if (!hydrated || !hasBrowserWindow()) {
            return;
        }

        writeBrowserStorage(
            DASHBOARD_FILTER_STATE_STORAGE_KEY,
            serializeDashboardFilterState(dashboardFilterState),
        );
        const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
        const nextUrl = dashboardFilterStateUrl(
            window.location.href,
            dashboardFilterState,
        );
        if (nextUrl !== currentUrl) {
            window.history.replaceState(null, "", nextUrl);
        }
    }, [dashboardFilterState, hydrated]);

    useEffect(
        () => () => {
            clearActivityFocusRestoreTimers();
        },
        [clearActivityFocusRestoreTimers],
    );

    const {
        autoSyncEnabled,
        isAutoSyncing,
        lastSyncTime,
        nextSyncTime,
        lastSyncResult,
        manualSync,
        workerStatus,
        refreshStatus,
    } = useAutoSync({
        onSuccess: ({ queued, newRecordings }) => {
            if (queued) {
                toast.success(t("recordingDetail.syncQueued"));
                return;
            }
            if (newRecordings) reloadRecordingListQuietly();
            toast.success(
                newRecordings && newRecordings > 0
                    ? t("recordingDetail.syncNewRecordings", {
                          count: newRecordings,
                      })
                    : t("recordingDetail.syncCompleteNoNew"),
            );
        },
        onError: (error) => {
            toast.error(error || t("recordingDetail.syncFailed"));
        },
    });
    const syncFinishedAt = workerStatus?.lastFinishedAt?.getTime() ?? null;
    const observedSyncFinishedAtRef = useRef<number | null | undefined>(
        undefined,
    );
    useEffect(() => {
        if (!workerStatus) return;
        const previous = observedSyncFinishedAtRef.current;
        observedSyncFinishedAtRef.current = syncFinishedAt;
        if (
            previous !== undefined &&
            previous !== syncFinishedAt &&
            syncFinishedAt !== null
        ) {
            reloadRecordingListQuietly();
        }
    }, [reloadRecordingListQuietly, syncFinishedAt, workerStatus]);
    const syncSystemBannerKind = syncSystemBannerState(
        workerStatus?.lastErrorReason ?? lastSyncResult?.reason,
        workerStatus?.lastError ?? lastSyncResult?.error,
    );

    useEffect(() => {
        if (!hasBrowserWindow()) {
            return;
        }

        window.dispatchEvent(
            new CustomEvent("betterainote:system-banner", {
                detail: {
                    id: "source-sync-system",
                    state: syncSystemBannerKind,
                },
            }),
        );
    }, [syncSystemBannerKind]);

    useEffect(() => {
        void loadDataSources();
    }, [loadDataSources]);

    useEffect(() => {
        setLiveRecordings(recordings);
        const requestedId = requestedRecordingIdRef.current;
        const recordingIds = recordings.map((recording) => recording.id);
        setSelectedId(
            (currentId) =>
                reconcileRecordingSelection({
                    currentId,
                    recordingIds,
                    requestedId,
                }) ?? "",
        );
    }, [recordings]);

    useEffect(() => {
        setLiveTranscriptions((current) =>
            reconcileTranscriptionMaps(current, transcriptions),
        );
    }, [transcriptions]);

    useEffect(() => {
        setLiveJobs(transcriptionJobs);
    }, [transcriptionJobs]);

    const recordingQueryResetKey = useMemo(
        () =>
            [
                favorite,
                source,
                librarySearchFilter?.type ?? "",
                librarySearchFilter?.label ?? "",
                listMode,
                selectedTagFilter,
                timelineFilter,
                itemsPerPage,
                displaySettings.recordingListSortOrder,
            ].join("\u0001"),
        [
            favorite,
            itemsPerPage,
            librarySearchFilter,
            listMode,
            selectedTagFilter,
            source,
            timelineFilter,
            displaySettings.recordingListSortOrder,
        ],
    );

    useEffect(() => {
        if (!hydrated || !displaySettingsLoaded) return;
        if (previousRecordingQueryResetKeyRef.current === null) {
            previousRecordingQueryResetKeyRef.current = recordingQueryResetKey;
            return;
        }
        if (
            previousRecordingQueryResetKeyRef.current === recordingQueryResetKey
        ) {
            return;
        }
        previousRecordingQueryResetKeyRef.current = recordingQueryResetKey;
        setListPage(1);
    }, [displaySettingsLoaded, hydrated, recordingQueryResetKey]);

    useEffect(() => {
        if (!hydrated || !displaySettingsLoaded) return;

        const controller = new AbortController();
        const params = buildRecordingListQueryParams({
            anchorRecordingId: requestedRecordingId,
            favorite,
            libraryFilter: librarySearchFilter,
            listMode,
            page: listPage,
            pageSize: itemsPerPage,
            selectedTagFilter,
            sort: displaySettings.recordingListSortOrder,
            source,
            timeline: timelineFilter,
        });

        const listQuery = params.toString();
        const quiet =
            quietRecordingListReloadRef.current &&
            !recordingListPendingRef.current &&
            loadedRecordingListQueryRef.current === listQuery;
        quietRecordingListReloadRef.current = false;
        loadedRecordingListQueryRef.current = listQuery;
        // A quiet reload must not swap the open recording for another one.
        const heldRecordingId =
            quiet && !requestedRecordingId ? selectedIdRef.current : "";
        if (heldRecordingId) params.set("anchorRecordingId", heldRecordingId);
        if (!quiet) {
            recordingListPendingRef.current = true;
            setRecordingListLoading(true);
            setRecordingListError(false);
        }
        void (async () => {
            try {
                const response = await fetch(
                    `/api/recordings/query?${params.toString()}`,
                    {
                        signal: controller.signal,
                        cache:
                            recordingListRequestVersion > 0
                                ? "no-store"
                                : "default",
                    },
                );
                if (!response.ok) {
                    throw new Error("Failed to load recordings");
                }
                const payload =
                    (await response.json()) as RecordingQueryResponse;
                if (controller.signal.aborted) return;
                const openRecordingId = selectedIdRef.current;
                if (
                    heldRecordingId &&
                    typeof payload.anchorPage === "number" &&
                    (payload.anchorPage !== listPage ||
                        !payload.recordings.some(
                            (recording) => recording.id === openRecordingId,
                        ))
                ) {
                    // It moved to another page: keep the rows, refresh totals.
                    setRecordingListError(false);
                    setRecordingPage({ ...payload.pagination, page: listPage });
                    setRecordingFacets(
                        adaptRecordingListFacets(payload.facets),
                    );
                    return;
                }
                const {
                    transcriptions: nextTranscriptions,
                    transcriptionJobs: nextJobs,
                } = buildPagedRecordingMaps(payload.recordings);
                setLiveRecordings(payload.recordings);
                setLiveTranscriptions((current) =>
                    reconcileTranscriptionMaps(current, nextTranscriptions),
                );
                setLiveJobs(nextJobs);
                setRecordingListError(false);
                setRecordingPage(payload.pagination);
                setRecordingFacets(adaptRecordingListFacets(payload.facets));
                setListPage(payload.pagination.page);
                const requestedId = requestedRecordingIdRef.current;
                const recordingIds = payload.recordings.map(
                    (recording) => recording.id,
                );
                const requestedIdFound = Boolean(
                    requestedId && recordingIds.includes(requestedId),
                );
                if (requestedId && requestedIdFound) {
                    updateRequestedRecordingId(null);
                } else if (requestedId && payload.anchorPage === null) {
                    if (
                        searchResultRecordingIdRef.current === requestedId &&
                        hasRecordingListFilter(params)
                    ) {
                        // Search covers the whole library, so the filters hide
                        // this result: drop them and look for it again.
                        searchResultRecordingIdRef.current = null;
                        clearRecordingListFilters();
                    } else {
                        settleMissingRequestedRecordingId(requestedId);
                    }
                }
                setSelectedId((currentId) =>
                    requestedId && !requestedIdFound
                        ? currentId
                        : (reconcileRecordingSelection({
                              currentId,
                              recordingIds,
                              requestedId,
                          }) ?? ""),
                );
            } catch {
                if (controller.signal.aborted || quiet) return;
                setRecordingListError(true);
            } finally {
                if (!controller.signal.aborted && !quiet) {
                    recordingListPendingRef.current = false;
                    setRecordingListLoading(false);
                }
            }
        })();

        return () => controller.abort();
    }, [
        clearRecordingListFilters,
        displaySettingsLoaded,
        favorite,
        hydrated,
        itemsPerPage,
        librarySearchFilter,
        listMode,
        listPage,
        selectedTagFilter,
        source,
        timelineFilter,
        recordingListRequestVersion,
        requestedRecordingId,
        displaySettings.recordingListSortOrder,
        settleMissingRequestedRecordingId,
        updateRequestedRecordingId,
    ]);

    const sourceCounts = useMemo(() => {
        const counts = new Map<string, number>();
        if (recordingFacets?.sources) {
            for (const [provider, total] of Object.entries(
                recordingFacets.sources,
            )) {
                counts.set(provider, total);
            }
            return counts;
        }
        for (const recording of liveRecordings) {
            counts.set(
                recording.sourceProvider,
                (counts.get(recording.sourceProvider) ?? 0) + 1,
            );
        }
        return counts;
    }, [liveRecordings, recordingFacets]);

    const libraryRecordingTotal = recordingFacets?.sources
        ? Object.values(recordingFacets.sources).reduce(
              (total, value) => total + value,
              0,
          )
        : liveRecordings.length;

    const filteredRecordings = useMemo(
        () =>
            source === "all"
                ? liveRecordings
                : liveRecordings.filter(
                      (recording) => recording.sourceProvider === source,
                  ),
        [liveRecordings, source],
    );
    const timelineCounts = useMemo(() => {
        const counts: Record<TimelineFilter, number> = {
            all: filteredRecordings.length,
            today: 0,
            yesterday: 0,
            last7: 0,
            earlier: 0,
        };
        for (const recording of filteredRecordings) {
            const bucket = getTimelineFilter(recording.startTime);
            counts[bucket] += 1;
        }
        return recordingFacets?.timeline ?? counts;
    }, [filteredRecordings, recordingFacets]);
    const listedTagFilterOptions = useMemo(() => {
        const tags = new Map<
            string,
            { id: string; name: string; count: number }
        >();
        let untagged = 0;
        for (const recording of filteredRecordings) {
            if (recording.tags.length === 0) {
                untagged += 1;
                continue;
            }
            for (const tag of recording.tags) {
                const existing = tags.get(tag.id);
                if (existing) {
                    existing.count += 1;
                } else {
                    tags.set(tag.id, {
                        id: tag.id,
                        name: tag.name,
                        count: 1,
                    });
                }
            }
        }
        if (recordingFacets) {
            const options: RecordingListTagOption[] = [
                {
                    value: "all",
                    label: t("recordingList.timeline.all"),
                    count: recordingFacets.tags.all,
                },
                ...recordingFacets.tags.items.map((tag) => ({
                    value: tagFilterValue(tag.id),
                    label: tag.name,
                    count: tag.count,
                })),
            ];
            if (
                recordingFacets.tags.untagged > 0 ||
                selectedTagFilter === "untagged"
            ) {
                options.push({
                    value: "untagged",
                    label: t("recordingList.untagged"),
                    count: recordingFacets.tags.untagged,
                });
            }
            return options;
        }
        const options: RecordingListTagOption[] = [
            {
                value: "all",
                label: t("recordingList.timeline.all"),
                count: filteredRecordings.length,
            },
        ];
        Array.from(tags.values())
            .sort((a, b) =>
                a.name.localeCompare(
                    b.name,
                    language === "zh-CN" ? "zh-CN" : "en",
                ),
            )
            .forEach((tag) => {
                options.push({
                    value: tagFilterValue(tag.id),
                    label: tag.name,
                    count: tag.count,
                });
            });
        if (untagged > 0 || selectedTagFilter === "untagged") {
            options.push({
                value: "untagged",
                label: t("recordingList.untagged"),
                count: untagged,
            });
        }
        return options;
    }, [filteredRecordings, language, recordingFacets, selectedTagFilter, t]);
    const selectedTagAvailability = resolveSelectedTagFilterAvailability(
        selectedTagFilter,
        listedTagFilterOptions.map((option) => option.value),
        // Only trust a catalog fetched for the current selection.
        tagCatalog?.selectedTagFilter === selectedTagFilter
            ? tagCatalog.tags
            : null,
    );
    const selectedTagEmptyLabel =
        selectedTagAvailability.kind === "empty"
            ? selectedTagAvailability.label
            : null;
    const tagFilterOptions = useMemo(() => {
        if (selectedTagEmptyLabel === null) return listedTagFilterOptions;
        const options = listedTagFilterOptions.filter(
            (option) => option.value !== "untagged",
        );
        options.push({
            value: selectedTagFilter,
            label: selectedTagEmptyLabel,
            count: 0,
        });
        return [
            ...options,
            ...listedTagFilterOptions.filter(
                (option) => option.value === "untagged",
            ),
        ];
    }, [listedTagFilterOptions, selectedTagEmptyLabel, selectedTagFilter]);
    const selectedTagUnlisted = selectedTagAvailability.kind !== "listed";

    // biome-ignore lint/correctness/useExhaustiveDependencies: refresh the tag catalog whenever facets or the selected tag change while it is unlisted.
    useEffect(() => {
        if (!selectedTagUnlisted) return;
        let active = true;
        fetch("/api/recording-tags")
            .then((response) => (response.ok ? response.json() : null))
            .then((data: { tags?: RecordingTag[] } | null) => {
                if (active) {
                    setTagCatalog({
                        selectedTagFilter,
                        tags: data?.tags ?? [],
                    });
                }
            })
            .catch(() => {
                // An unreadable catalog degrades to the "all" fallback.
                if (active) setTagCatalog({ selectedTagFilter, tags: [] });
            });
        return () => {
            active = false;
        };
    }, [recordingFacets, selectedTagFilter, selectedTagUnlisted]);
    const listEntries = useMemo(() => {
        const entries: {
            groupId: string;
            groupLabel: string;
            recording: Recording;
            displayTag?: RecordingTag;
        }[] = [];

        if (listMode === "tags") {
            for (const recording of filteredRecordings) {
                if (selectedTagFilter === "untagged") {
                    if (recording.tags.length === 0) {
                        entries.push({
                            groupId: "untagged",
                            groupLabel: t("recordingList.untagged"),
                            recording,
                        });
                    }
                    continue;
                }

                const selectedTagId = tagIdFromFilter(selectedTagFilter);
                const matchingTags = selectedTagId
                    ? recording.tags.filter((tag) => tag.id === selectedTagId)
                    : recording.tags;

                if (matchingTags.length === 0) {
                    if (selectedTagFilter === "all") {
                        entries.push({
                            groupId: "untagged",
                            groupLabel: t("recordingList.untagged"),
                            recording,
                        });
                    }
                    continue;
                }

                for (const tag of matchingTags) {
                    entries.push({
                        displayTag: tag,
                        groupId: tag.id,
                        groupLabel: tag.name,
                        recording,
                    });
                }
            }
            return entries;
        }

        for (const recording of filteredRecordings) {
            const bucket = getTimelineFilter(recording.startTime);
            entries.push({
                groupId: bucket,
                groupLabel: getDayBucket(recording.startTime, t),
                recording,
            });
        }
        return entries;
    }, [filteredRecordings, listMode, selectedTagFilter, t]);
    const listHasExternalFilter =
        source !== "all" ||
        librarySearchFilter !== null ||
        favorite === "transcribed";
    const listHasSelectedTagFilter =
        listMode === "tags" && selectedTagFilter !== "all";
    const listHasTimelineFilter =
        listMode === "timeline" && timelineFilter !== "all";
    const listHasTagFavorite = favorite === "tags";
    const listState: RecordingListViewState =
        !displaySettingsLoaded || recordingListLoading
            ? "loading"
            : recordingListError
              ? "error"
              : listEntries.length > 0
                ? "ready"
                : listHasExternalFilter
                  ? "no-match"
                  : listHasSelectedTagFilter
                    ? "tag-empty"
                    : listHasTimelineFilter
                      ? "timeline-empty"
                      : listHasTagFavorite
                        ? "tag-empty"
                        : liveRecordings.length === 0
                          ? "empty"
                          : "no-match";
    const listTotalPages = Math.max(
        1,
        Math.ceil(recordingPage.total / recordingPage.pageSize),
    );
    const currentListPage = listPage;
    const pagedListEntries = listState === "ready" ? listEntries : [];
    const listLoadedCount = Math.min(
        recordingPage.total,
        Math.max(0, (currentListPage - 1) * recordingPage.pageSize) +
            liveRecordings.length,
    );
    const groupedListEntries = useMemo(() => {
        const groups: {
            id: string;
            label: string;
            entries: typeof pagedListEntries;
        }[] = [];
        for (const entry of pagedListEntries) {
            const existing = groups.find((group) => group.id === entry.groupId);
            if (existing) {
                existing.entries.push(entry);
            } else {
                groups.push({
                    entries: [entry],
                    id: entry.groupId,
                    label: entry.groupLabel,
                });
            }
        }
        return groups;
    }, [pagedListEntries]);
    const recordingListGroups = useMemo<RecordingListGroup[]>(
        () =>
            groupedListEntries.map((group) => ({
                id: group.id,
                label: group.label,
                entries: group.entries.map((entry) => {
                    return {
                        durationLabel: formatRecordingDuration(
                            entry.recording.duration,
                        ),
                        filename: entry.recording.filename,
                        id: entry.recording.id,
                        source: {
                            label: providerLabel(
                                entry.recording.sourceProvider,
                                language,
                            ),
                            provider: entry.recording.sourceProvider,
                        },
                        startTime: entry.recording.startTime,
                        status: getRecordingListStatus(
                            entry.recording,
                            liveTranscriptions.get(entry.recording.id),
                            liveJobs.get(entry.recording.id),
                            t,
                        ),
                        tag: entry.displayTag ?? entry.recording.tags[0],
                        tagOverflow: Math.max(
                            0,
                            entry.recording.tags.length - 1,
                        ),
                    };
                }),
            })),
        [groupedListEntries, language, liveJobs, liveTranscriptions, t],
    );

    const listEligibleRecordings = useMemo(() => {
        const seen = new Set<string>();
        const recordings: Recording[] = [];
        for (const entry of listEntries) {
            if (seen.has(entry.recording.id)) continue;
            seen.add(entry.recording.id);
            recordings.push(entry.recording);
        }
        return recordings;
    }, [listEntries]);

    useEffect(() => {
        if (
            selectedTagAvailability.kind === "pending" ||
            tagFilterOptions.some(
                (option) => option.value === selectedTagFilter,
            )
        ) {
            return;
        }
        updateDashboardFilterState({
            available: tagFilterOptions.map((option) => option.value),
            type: "reconcile-tags",
        });
    }, [
        selectedTagAvailability.kind,
        selectedTagFilter,
        tagFilterOptions,
        updateDashboardFilterState,
    ]);
    const dataSourceByProvider = useMemo(
        () =>
            new Map(
                dataSources.map((dataSource) => [
                    dataSource.provider,
                    dataSource,
                ]),
            ),
        [dataSources],
    );
    const hasSyncError = Boolean(
        lastSyncResult?.success === false ||
            workerStatus?.lastError ||
            (workerStatus?.lastSummary?.errorCount ?? 0) > 0,
    );
    const failedSourcesKnown = dataSources.some(
        (dataSource) => dataSource.lastSyncError,
    );
    const hasSourceNarrowingFilter =
        favorite !== "all" ||
        librarySearchFilter !== null ||
        (listMode === "tags" && selectedTagFilter !== "all") ||
        (listMode === "timeline" && timelineFilter !== "all");
    const sourceRows = useMemo(
        () =>
            SOURCE_PROVIDER_MARKS.map((item) => {
                const dataSource = dataSourceByProvider.get(item.key);
                const count = sourceCounts.get(item.key) ?? 0;
                const active = source === item.key;
                const connected = Boolean(dataSource?.connected);
                const enabled = dataSource?.enabled ?? false;
                const hasSavedCredentials = Boolean(
                    dataSource &&
                        Object.values(dataSource.secretsConfigured).some(
                            Boolean,
                        ),
                );
                const planned = dataSource?.runtimeStatus === "planned";
                const status: SourceStatus =
                    dataSourcesLoading && !dataSource
                        ? "loading"
                        : planned
                          ? "planned"
                          : !enabled && hasSavedCredentials
                            ? "paused"
                            : !connected
                              ? "needs-setup"
                              : dataSource?.connectionStatus === "expired"
                                ? "expired"
                                : isAutoSyncing
                                  ? "syncing"
                                  : (
                                          failedSourcesKnown
                                              ? dataSource?.lastSyncError
                                              : hasSyncError
                                      )
                                    ? "sync-error"
                                    : resolveConnectedSourceStatus({
                                          active,
                                          currentResultCount:
                                              filteredRecordings.length,
                                          hasNarrowingFilter:
                                              hasSourceNarrowingFilter,
                                          providerCount: count,
                                          settled:
                                              !recordingListLoading &&
                                              !recordingListError,
                                      });

                return {
                    ...item,
                    active,
                    connected,
                    count,
                    label: providerLabel(item.key, language),
                    status,
                    statusLabel: getSourceStatusLabel(status, t),
                };
            }),
        [
            dataSourceByProvider,
            dataSourcesLoading,
            failedSourcesKnown,
            filteredRecordings.length,
            hasSyncError,
            hasSourceNarrowingFilter,
            isAutoSyncing,
            language,
            recordingListError,
            recordingListLoading,
            source,
            sourceCounts,
            t,
        ],
    );
    const selectedSourceRow = useMemo(
        () => sourceRows.find((row) => row.key === source) ?? null,
        [source, sourceRows],
    );
    const sourceFilterStackState =
        source === "all"
            ? "idle"
            : selectedSourceRow?.status === "sync-error"
              ? "sync-error"
              : selectedSourceRow?.status === "no-results"
                ? "no-results"
                : sourceNeedsSettings(selectedSourceRow?.status ?? "connected")
                  ? (selectedSourceRow?.status ?? "needs-setup")
                  : "active";
    const sourceFilterStackMessage = selectedSourceRow
        ? selectedSourceRow.status === "sync-error"
            ? t("sourceFilterStack.syncErrorMessage", {
                  provider: selectedSourceRow.label,
              })
            : selectedSourceRow.status === "no-results"
              ? t("sourceFilterStack.noResultsMessage", {
                    count: selectedSourceRow.count,
                    provider: selectedSourceRow.label,
                })
              : selectedSourceRow.status === "paused"
                ? t("sourceFilterStack.pausedMessage", {
                      provider: selectedSourceRow.label,
                  })
                : selectedSourceRow.status === "expired"
                  ? t("sourceFilterStack.expiredMessage", {
                        provider: selectedSourceRow.label,
                    })
                  : selectedSourceRow.status === "planned"
                    ? t("sourceFilterStack.plannedMessage", {
                          provider: selectedSourceRow.label,
                      })
                    : selectedSourceRow.status === "needs-setup"
                      ? t("sourceFilterStack.needsSetupMessage", {
                            provider: selectedSourceRow.label,
                        })
                      : ""
        : "";
    const syncButtonState: SyncButtonState = isAutoSyncing
        ? workerStatus?.manualTriggerRequestedAt && !workerStatus.isRunning
            ? "queued"
            : "running"
        : hasSyncError
          ? "error"
          : lastSyncResult?.success
            ? "success"
            : "idle";
    const syncButtonBusy =
        syncButtonState === "queued" || syncButtonState === "running";
    const partialSyncErrorCount = workerStatus?.lastSummary?.errorCount ?? 0;
    const syncStatusLabel =
        syncButtonState === "error" && partialSyncErrorCount > 0
            ? t("activityOverlay.status.partialUpdateFailedTitle")
            : syncButtonState === "error"
              ? t("activityOverlay.status.lastUpdateFailed")
              : syncButtonState === "idle"
                ? t(
                      autoSyncEnabled
                          ? "activityOverlay.status.autoUpdate"
                          : "activityOverlay.status.autoUpdatePaused",
                  )
                : syncStateLabel(syncButtonState, t);
    const syncSummary =
        syncButtonState === "error"
            ? partialSyncErrorCount > 0
                ? t("activityOverlay.status.partialUpdateFailed", {
                      count: partialSyncErrorCount,
                  })
                : workerStatus?.lastError ||
                  lastSyncResult?.error ||
                  t("activityOverlay.status.updateRequestFailed")
            : syncButtonState === "success"
              ? t("activityOverlay.items.sourceUpdateCompleteTitle")
              : lastSyncTime
                ? t("activityOverlay.status.lastUpdatedAt", {
                      time: formatRelativeDate(
                          lastSyncTime.toISOString(),
                          language,
                          t,
                      ),
                  })
                : autoSyncEnabled
                  ? nextSyncTime
                      ? t("activityOverlay.status.nextUpdateAt", {
                            time: formatRelativeDate(
                                nextSyncTime.toISOString(),
                                language,
                                t,
                            ),
                        })
                      : t("activityOverlay.status.waitingForAutoUpdate")
                  : t("activityOverlay.status.manualCheckAvailable");

    const syncPillTitle = syncButtonBusy
        ? syncStateLabel(syncButtonState, t)
        : syncButtonState === "error"
          ? syncStatusLabel
          : [
                t(
                    autoSyncEnabled
                        ? "activityOverlay.status.autoUpdate"
                        : "activityOverlay.status.autoUpdatePaused",
                ),
                lastSyncTime
                    ? formatTimeAgo(
                          lastSyncTime,
                          language,
                          t("activityOverlay.justNow"),
                      )
                    : null,
            ]
                .filter(Boolean)
                .join(" · ");
    const nextSyncLabel =
        autoSyncEnabled && nextSyncTime
            ? formatTimeUntil(nextSyncTime, language)
            : "";
    const syncPillDetail =
        syncButtonState === "error"
            ? partialSyncErrorCount > 0
                ? t("activityOverlay.status.partialUpdateRetry", {
                      count: partialSyncErrorCount,
                  })
                : syncSummary
            : nextSyncLabel
              ? t("activityOverlay.status.nextUpdateAt", {
                    time: nextSyncLabel,
                })
              : t(
                    autoSyncEnabled
                        ? "activityOverlay.status.waitingForAutoUpdate"
                        : "activityOverlay.status.manualCheckAvailable",
                );

    firstListedIdRef.current = listEligibleRecordings[0]?.id ?? "";
    const requestedRecordingMissing = Boolean(
        detailOpen &&
            (missingRequestedRecordingId ||
                (requestedRecordingId &&
                    (!displaySettingsLoaded ||
                        recordingListLoading ||
                        recordingListError ||
                        !listEligibleRecordings.some(
                            (recording) =>
                                recording.id === requestedRecordingId,
                        )))),
    );
    const selectedRecording = requestedRecordingMissing
        ? null
        : (listEligibleRecordings.find(
              (recording) => recording.id === selectedId,
          ) ??
          listEligibleRecordings[0] ??
          null);
    const selectedRecordingId = selectedRecording?.id ?? null;
    useEffect(() => {
        if (!hydrated || !hasBrowserWindow()) return;
        const nextUrl = recordingListUrl({
            currentUrl: window.location.href,
            detailOpen,
            page: currentListPage,
            recordingId: detailOpen
                ? (requestedRecordingId ??
                  missingRequestedRecordingId ??
                  selectedRecordingId)
                : null,
        });
        if (!isRecordingListUrlCurrent(window.location.href, nextUrl)) {
            window.history.replaceState(null, "", nextUrl);
        }
    }, [
        currentListPage,
        detailOpen,
        hydrated,
        missingRequestedRecordingId,
        requestedRecordingId,
        selectedRecordingId,
    ]);
    const selectedTranscription = selectedRecording
        ? liveTranscriptions.get(selectedRecording.id)
        : undefined;
    const selectedJob = selectedRecording
        ? liveJobs.get(selectedRecording.id)
        : undefined;
    const selectedRecordingHasAudio = Boolean(selectedRecording?.audioUrl);
    const selectedRecordingHasSource = Boolean(
        selectedRecording?.sourceProvider,
    );
    const handleRepulledSourceReport = useCallback(
        (report: SourceReportData) => {
            setSourceReport({
                recordingId: selectedRecordingIdRef.current,
                state: "loaded",
                data: report,
                error: "",
            });
            refreshBrowserRoute(router);
        },
        [router],
    );
    const {
        state: sourceRepullState,
        failureReason: sourceRepullFailureReason,
        failureMessage: sourceRepullFailureMessage,
        run: runSourceRepull,
        resume: resumeSourceRepull,
    } = useSourceRepull<SourceReportData>({
        recordingId: selectedRecordingHasSource ? selectedRecordingId : null,
        onReport: handleRepulledSourceReport,
    });
    const selectedPlayerStatus = selectedRecording
        ? getRecordingListStatus(
              selectedRecording,
              selectedTranscription,
              selectedJob,
              t,
          )
        : null;

    // Dismissals are only known in the browser, so outcomes wait for them.
    const retxDismissed =
        !hydrated ||
        (selectedRecording
            ? isTranscriptionRunDismissed(
                  dismissedTranscriptionRuns,
                  selectedRecording.id,
                  selectedJob,
              )
            : false);
    const selectedExplicitRetxState = selectedRecording
        ? (retxStates.get(selectedRecording.id) ?? "idle")
        : "idle";
    const dashboardRetxState: Exclude<RetxState, "submit-failed"> =
        selectedExplicitRetxState !== "idle"
            ? selectedExplicitRetxState === "submit-failed"
                ? "failed"
                : selectedExplicitRetxState
            : !selectedRecording || !selectedRecordingHasAudio
              ? "unavailable"
              : selectedJob
                ? isActiveTranscriptionJob(selectedJob)
                    ? (getRetxStateFromActiveJob(selectedJob) ?? "running")
                    : retxDismissed
                      ? "idle"
                      : selectedJob.status === "failed"
                        ? "failed"
                        : selectedJob.status === "succeeded"
                          ? "completed"
                          : "idle"
                : "idle";
    const dashboardRetxTitle =
        dashboardRetxState === "completed"
            ? t("recordingDetail.retx.completedTitle")
            : dashboardRetxState === "failed"
              ? t("recordingDetail.retx.failedTitle")
              : dashboardRetxState === "running"
                ? t("recordingDetail.retx.runningTitle")
                : dashboardRetxState === "queued"
                  ? t("recordingDetail.retx.queuedTitle")
                  : t("recordingDetail.retx.idleTitle");
    const dashboardRetxSub =
        dashboardRetxState === "completed"
            ? t("recordingDetail.retx.completedDescription")
            : dashboardRetxState === "failed"
              ? getTranscriptionFailureText(
                    t,
                    selectedExplicitRetxState === "submit-failed"
                        ? "not-submitted"
                        : selectedJob?.failureReason,
                    Boolean(selectedTranscription?.hasTranscript),
                )
              : dashboardRetxState === "running"
                ? t("recordingDetail.retx.runningDescription", {
                      stage: t(
                          getTranscriptionJobStateLabelKey(selectedJob) ??
                              "transcriptionJobState.processing",
                      ),
                  })
                : dashboardRetxState === "queued"
                  ? t("recordingDetail.retx.queuedDescription")
                  : t("recordingDetail.retx.idleDescription");
    const turns = useMemo(
        () => transcriptTurns(selectedTranscription),
        [selectedTranscription],
    );
    const localTranscriptText =
        applySpeakerMap(
            selectedTranscription?.text ?? "",
            selectedTranscription?.speakerMap,
        ).trim() || turns.map((turn) => turn.text).join("\n\n");
    const isTranscriptLoading = selectedRecordingId
        ? loadingTranscriptIds.has(selectedRecordingId)
        : false;
    const transcriptLoadError = selectedRecordingId
        ? (transcriptLoadErrors.get(selectedRecordingId) ?? null)
        : null;
    const activeTranscriptionRecordingIdsKey = Array.from(liveJobs)
        .filter(([, job]) => isActiveTranscriptionJob(job))
        .map(([recordingId]) => recordingId)
        .sort()
        .join("\n");
    const sourceReportState =
        sourceReport.recordingId === selectedRecordingId
            ? sourceReport.state
            : "idle";
    const sourceReportVisualState =
        sourceReportState === "idle" ? "empty" : sourceReportState;
    const sourceReportData =
        sourceReport.recordingId === selectedRecordingId
            ? sourceReport.data
            : null;
    const sourceTranscriptCopyText =
        buildSourceTranscriptCopyText(sourceReportData);
    const sourceTranscriptAvailable = Boolean(sourceTranscriptCopyText.trim());
    const sourceSummaryText = sourceReportData?.summaryMarkdown?.trim() ?? "";
    const sourceSummaryLines = sourceReportSummaryLines(sourceSummaryText);
    const sourceSummaryAvailable =
        Boolean(sourceSummaryText) || sourceReportData?.summaryReady === true;
    const sourceTranscriptStatus = sourceReportReadinessState(
        sourceReportData?.transcriptReady,
        sourceTranscriptAvailable,
    );
    const sourceSummaryStatus = sourceReportReadinessState(
        sourceReportData?.summaryReady,
        sourceSummaryAvailable,
    );
    const sourceTranscriptStatusLabel = sourceReportReadinessLabel(
        sourceTranscriptStatus,
        t,
    );
    const sourceSummaryStatusLabel = sourceReportReadinessLabel(
        sourceSummaryStatus,
        t,
    );
    const sourceReportSubState = getSourceReportSubState(
        sourceTranscriptAvailable,
        sourceSummaryAvailable,
    );
    const sourceTranscriptCopyState = getSourceCopyState(
        sourceReportState,
        sourceTranscriptAvailable,
    );
    const localTranscriptCopyState: SourceReportCopyState = isTranscriptLoading
        ? "loading"
        : transcriptLoadError && !localTranscriptText.trim()
          ? "error"
          : localTranscriptText.trim()
            ? "ready"
            : "missing";
    const sourceTranscriptCopyDisabled =
        copyingAction === "source-transcript" ||
        sourceTranscriptCopyState !== "ready";
    const showCopyFeedback = useCallback(
        (action: Exclude<DashboardCopyAction, null>, state: "ok" | "err") => {
            if (copyFeedbackTimerRef.current) {
                window.clearTimeout(copyFeedbackTimerRef.current);
            }
            setCopyFeedback({ action, state });
            copyFeedbackTimerRef.current = window.setTimeout(() => {
                setCopyFeedback((current) =>
                    current?.action === action ? null : current,
                );
                copyFeedbackTimerRef.current = null;
            }, 1500);
        },
        [],
    );
    const sourceOpenAction = sourceReportData?.sourceActions?.openSource;
    const sourceOpenUrl =
        sourceOpenAction?.available && sourceOpenAction.url
            ? sourceOpenAction.url
            : null;
    const _sourceOpenControlState = sourceReportData
        ? sourceOpenUrl
            ? "ready"
            : "unavailable"
        : sourceReportState === "loading"
          ? "loading"
          : "unavailable";
    const sourceRepullAction = sourceReportData?.sourceActions?.repullSource;
    const sourceRepullAvailable = Boolean(sourceRepullAction?.available);
    const _sourceRepullControlState =
        sourceRepullState === "loading"
            ? "loading"
            : sourceRepullState === "error"
              ? "error"
              : sourceRepullAvailable
                ? "ready"
                : sourceReportData
                  ? "unavailable"
                  : sourceReportState === "loading"
                    ? "loading"
                    : "unavailable";
    const sourceRepullDisabled =
        sourceRepullState === "loading" ||
        syncButtonBusy ||
        !sourceRepullAvailable;
    const sourceReportProvider =
        sourceReportData?.sourceProvider ?? selectedRecording?.sourceProvider;
    const sourceReportMetadata = sourceReportData?.detail ?? null;
    const sourceReportProviderName =
        sourceReportDetailText(sourceReportMetadata, [
            "providerName",
            "sourceName",
            "sourceProviderName",
        ]) ??
        (sourceReportProvider
            ? providerLabel(sourceReportProvider, language)
            : "--");
    const sourceReportProviderSentenceName =
        sourceReportDetailText(sourceReportMetadata, [
            "providerSentenceName",
            "sourceSentenceName",
        ]) ?? sourceReportProviderName.replace(/\s+/g, "");
    const sourceReportTitle =
        sourceReportDetailText(sourceReportMetadata, [
            "sourceTitle",
            "title",
        ]) ??
        sourceReportData?.filename ??
        selectedRecording?.filename ??
        "--";
    const sourceReportRecordedAt =
        sourceReportDetailText(sourceReportMetadata, [
            "recordedAt",
            "startTime",
            "createdAt",
        ]) ?? selectedRecording?.startTime;
    const sourceReportUpdatedAt =
        sourceReportDetailText(sourceReportMetadata, [
            "updatedAt",
            "syncedAt",
            "modifiedAt",
        ]) ??
        sourceReportData?.sourceUpdatedAt ??
        sourceReportRecordedAt;
    const sourceReportLanguage =
        sourceReportDetailText(sourceReportMetadata, [
            "language",
            "locale",
            "lang",
        ]) ?? t("sourceReport.defaultLanguage");
    const sourceReportReadable =
        sourceReportDetailText(sourceReportMetadata, [
            "readableContent",
            "assets",
            "availableContent",
        ]) ?? t("sourceReport.defaultReadableContent");
    const sourceReportSyncStatus = sourceReportSyncState(sourceReportMetadata);
    const sourceReportSyncStatusLabel = sourceReportSyncLabel(
        sourceReportSyncStatus,
        t,
    );
    const sourceReportRawSegments =
        sourceReportData?.transcript?.segments ?? [];
    const sourceReportTranscriptText =
        sourceReportData?.transcript?.text?.trim() ?? "";
    const sourceReportDisplaySegments: SourceReportSegmentData[] =
        sourceReportRawSegments.length > 0
            ? sourceReportRawSegments
            : sourceReportTranscriptText
              ? [
                    {
                        speaker: sourceReportProviderName,
                        startMs: null,
                        endMs: null,
                        text: sourceReportTranscriptText,
                    },
                ]
              : [];
    const sourceReportSegmentCount =
        sourceReportData?.transcript?.segmentCount ??
        sourceReportDisplaySegments.length;
    const sourceReportCopyField = (label: string, value: string | number) =>
        `${label}${t("sourceReport.copyFieldSeparator")}${value}`;
    const sourceReportCopyText = sourceReportData
        ? [
              sourceReportCopyField(
                  t("recording.source"),
                  sourceReportProviderName,
              ),
              sourceReportCopyField(
                  t("sourceReport.transcriptStatus"),
                  sourceTranscriptStatusLabel,
              ),
              sourceReportCopyField(
                  t("sourceReport.summaryStatus"),
                  sourceSummaryStatusLabel,
              ),
              sourceReportCopyField(
                  t("sourceReport.segmentCount"),
                  sourceReportSegmentCount,
              ),
              "",
              t("sourceReport.sourceInformation"),
              sourceReportCopyField(
                  t("recording.source"),
                  sourceReportProviderName,
              ),
              sourceReportCopyField(
                  t("sourceReport.status"),
                  sourceReportSyncStatusLabel,
              ),
              sourceReportCopyField(
                  t("sourceReport.recordedAt"),
                  formatSourceReportDate(sourceReportRecordedAt),
              ),
              sourceReportCopyField(
                  t("sourceReport.updatedAt"),
                  formatSourceReportDate(sourceReportUpdatedAt),
              ),
              sourceReportCopyField(
                  t("sourceReport.readableContent"),
                  sourceReportReadable,
              ),
              sourceReportCopyField(
                  t("sourceReport.sourceTitle"),
                  sourceReportTitle,
              ),
              sourceReportCopyField(
                  t("sourceReport.language"),
                  sourceReportLanguage,
              ),
              sourceReportCopyField(
                  t("sourceReport.duration"),
                  selectedRecording
                      ? formatRecordingDuration(selectedRecording.duration)
                      : "--",
              ),
              sourceSummaryText ? "" : null,
              sourceSummaryText || null,
          ]
              .filter((line): line is string => line !== null)
              .join("\n")
              .trim()
        : "";
    const sourceReportCopyState = getSourceCopyState(
        sourceReportState,
        Boolean(sourceReportCopyText.trim()),
    );
    const sourceReportCopyDisabled =
        copyingAction === "source-report" || sourceReportCopyState !== "ready";
    const localDeleteAvailable = Boolean(
        selectedRecording &&
            (!selectedRecording.sourceProvider ||
                selectedRecording.upstreamDeleted),
    );
    const moreActionsState = !selectedRecording
        ? "empty"
        : !selectedRecording.sourceProvider
          ? "local-only"
          : selectedRecording.upstreamDeleted
            ? "upstream-deleted"
            : "upstream";
    const moreActionsShowRetranscribe =
        moreActionsState === "local-only" || moreActionsState === "upstream";
    const _moreActionsShowSeparator =
        moreActionsState === "local-only" ||
        moreActionsState === "upstream-deleted";
    const _moreActionsShowPrimaryIcons = moreActionsState === "local-only";
    const _moreActionsShowDeleteIcon =
        moreActionsState === "local-only" ||
        moreActionsState === "upstream-deleted";
    const hasSelectedTranscript = Boolean(selectedTranscription?.hasTranscript);
    const aiUnavailableIsService = Boolean(
        selectedRecording &&
            titleGenerationConfigured === false &&
            hasSelectedTranscript,
    );
    const aiUnavailableReason = selectedRecording
        ? titleGenerationConfigured === true && !hasSelectedTranscript
            ? t("recordingDetail.ai.needsTranscript")
            : aiUnavailableIsService
              ? t("recordingDetail.ai.serviceUnavailable")
              : ""
        : t("recordingDetail.ai.selectRecording");
    const liveRecordingsRef = useRef(liveRecordings);
    liveRecordingsRef.current = liveRecordings;
    const availableTagsRef = useRef(availableTags);
    availableTagsRef.current = availableTags;
    const applyDashboardRecordingTags = useCallback(
        (recordingId: string, tags: RecordingTag[]) => {
            const previousTags =
                liveRecordingsRef.current.find(
                    (item) => item.id === recordingId,
                )?.tags ?? [];
            liveRecordingsRef.current = liveRecordingsRef.current.map((item) =>
                item.id === recordingId ? { ...item, tags } : item,
            );
            setLiveRecordings((items) =>
                items.map((item) =>
                    item.id === recordingId ? { ...item, tags } : item,
                ),
            );
            const membershipChanged =
                previousTags.length !== tags.length ||
                previousTags.some(
                    (tag) => !tags.some((next) => next.id === tag.id),
                );
            if (!membershipChanged) return;
            if (
                favorite === "tags" ||
                (listMode === "tags" && selectedTagFilter !== "all")
            ) {
                setRecordingListRequestVersion((version) => version + 1);
                return;
            }
            setRecordingFacets((facets) =>
                applyRecordingTagAssignmentToFacets(facets, previousTags, tags),
            );
            reloadRecordingListQuietly();
        },
        [favorite, listMode, reloadRecordingListQuietly, selectedTagFilter],
    );
    const applyDashboardTagCatalog = useCallback((catalog: RecordingTag[]) => {
        const removedTag = availableTagsRef.current.some(
            (tag) => !catalog.some((next) => next.id === tag.id),
        );
        availableTagsRef.current = catalog;
        setAvailableTags(catalog);
        setLiveRecordings((items) =>
            items.map((item) =>
                item.tags.length === 0
                    ? item
                    : {
                          ...item,
                          tags: applyRecordingTagCatalog(item.tags, catalog),
                      },
            ),
        );
        if (removedTag) {
            setRecordingListRequestVersion((version) => version + 1);
            return;
        }
        setRecordingFacets((facets) =>
            applyRecordingTagCatalogToFacets(facets, catalog),
        );
    }, []);
    const recordingNameById = useMemo(
        () =>
            new Map(
                liveRecordings.map((recording) => [
                    recording.id,
                    recording.filename,
                ]),
            ),
        [liveRecordings],
    );
    const activityItems = useMemo(
        () =>
            buildActivityItems({
                failedSources: dataSources.flatMap((dataSource) =>
                    dataSource.lastSyncError
                        ? [
                              {
                                  finishedAt: dataSource.lastSyncFinishedAt,
                                  name: getSourceProviderLabel(
                                      dataSource.provider,
                                      language,
                                  ),
                                  permissionDenied:
                                      dataSource.lastSyncError ===
                                      "permission-denied",
                                  provider: dataSource.provider,
                              },
                          ]
                        : [],
                ),
                isAutoSyncing,
                lastSyncResult,
                workerStatus,
                liveJobs: liveJobs as ReadonlyMap<
                    string,
                    PublicTranscriptionJob
                >,
                resolvedRecordingIds: resolvedTranscriptionIds,
                recordingNameById,
                t,
            }),
        [
            dataSources,
            isAutoSyncing,
            language,
            lastSyncResult,
            liveJobs,
            recordingNameById,
            resolvedTranscriptionIds,
            t,
            workerStatus,
        ],
    );
    const visibleActivityItems = activityItems.filter(
        (item) => !dismissedActivityIds.has(item.id),
    );
    const activityBadgeCount = countPendingActivityItems(visibleActivityItems);
    const activityItemIdsKey = activityItems.map((item) => item.id).join("\n");
    useEffect(() => {
        // A retried failure leaves the list while the job runs; if it fails
        // again later, its item must start from a fresh retry action.
        const currentIds = new Set(activityItemIdsKey.split("\n"));
        setActivityItemActionStates((states) => {
            const stale = [...states.keys()].filter(
                (id) => !currentIds.has(id),
            );
            if (stale.length === 0) return states;
            const next = new Map(states);
            for (const id of stale) next.delete(id);
            return next;
        });
    }, [activityItemIdsKey]);
    const activityIsSyncing = Boolean(
        isAutoSyncing ||
            workerStatus?.isRunning ||
            workerStatus?.manualTriggerRequestedAt,
    );
    // A key instead of `liveJobs`: that map can be rebuilt on every render, and
    // an effect that sets state on each new one would never settle.
    const expiredActivityDismissalsKey = getExpiredActivityDismissals(
        dismissedActivityIds,
        {
            isSyncing: activityIsSyncing,
            workerHealthy: workerStatus?.healthy === true,
            liveJobs: liveJobs as ReadonlyMap<string, PublicTranscriptionJob>,
        },
    ).join("\n");
    useEffect(() => {
        if (!expiredActivityDismissalsKey) return;
        setDismissedActivityIds((current) => {
            const next = new Set(current);
            for (const id of expiredActivityDismissalsKey.split("\n")) {
                next.delete(id);
            }
            return next;
        });
    }, [expiredActivityDismissalsKey]);
    const restoreDismissedActivity = useCallback((ids: readonly string[]) => {
        setDismissedActivityIds((current) => {
            if (!ids.some((id) => current.has(id))) return current;
            const next = new Set(current);
            for (const id of ids) next.delete(id);
            return next;
        });
    }, []);
    // Dismissing a sync outcome covers that outcome only, so each new result
    // notifies again. Results are compared by identity and finish time because
    // a short background sync can fall between two status polls.
    // biome-ignore lint/correctness/useExhaustiveDependencies: a new result is the trigger
    useEffect(() => {
        restoreDismissedActivity(["source-sync-error", "source-sync-success"]);
    }, [lastSyncResult, restoreDismissedActivity]);
    const lastSyncFinishedAt = workerStatus?.lastFinishedAt?.getTime();
    // biome-ignore lint/correctness/useExhaustiveDependencies: a finished sync is the trigger
    useEffect(() => {
        restoreDismissedActivity([
            "source-sync-summary",
            ...SOURCE_PROVIDER_MARKS.map(({ key }) =>
                sourceSyncFailedActivityId(key),
            ),
        ]);
    }, [lastSyncFinishedAt, restoreDismissedActivity]);
    const settledSyncRef = useRef(lastSyncFinishedAt);
    // A sync in the background can change which sources failed. Keep what is
    // shown if that cannot be read right now.
    useEffect(() => {
        const previous = settledSyncRef.current;
        settledSyncRef.current = lastSyncFinishedAt;
        // The first status only tells when the last sync ended; the sources
        // are loaded on their own.
        if (previous === undefined || previous === lastSyncFinishedAt) return;
        let active = true;
        getDataSources()
            .then((data) => {
                if (active) setDataSources(data.sources);
            })
            .catch(() => {});
        return () => {
            active = false;
        };
    }, [lastSyncFinishedAt]);

    const loadSourceReport = useCallback(async () => {
        if (!selectedRecordingId || !selectedRecordingHasSource) {
            setSourceReport({
                recordingId: selectedRecordingId,
                state: "idle",
                data: null,
                error: "",
            });
            return;
        }

        sourceReportRequestRef.current?.controller.abort();
        const requestId = sourceReportRequestIdRef.current + 1;
        sourceReportRequestIdRef.current = requestId;
        const controller = new AbortController();
        sourceReportRequestRef.current = {
            controller,
            id: requestId,
            recordingId: selectedRecordingId,
        };

        setSourceReport({
            recordingId: selectedRecordingId,
            state: "loading",
            data: null,
            error: "",
        });

        try {
            const response = await fetch(
                `/api/recordings/${selectedRecordingId}/source-report`,
                { cache: "no-store", signal: controller.signal },
            );
            const payload = (await response.json().catch(() => ({}))) as
                | (SourceReportData & { error?: string })
                | { error?: string };

            if (
                controller.signal.aborted ||
                sourceReportRequestRef.current?.id !== requestId ||
                selectedRecordingIdRef.current !== selectedRecordingId
            ) {
                return;
            }

            if (!response.ok) {
                setSourceReport({
                    recordingId: selectedRecordingId,
                    state: "error",
                    data: null,
                    error: payload.error ?? t("sourceReport.failedFetch"),
                });
                return;
            }

            const report = payload as SourceReportData;
            setSourceReport({
                recordingId: selectedRecordingId,
                state: "loaded",
                data: report,
                error: "",
            });
            resumeSourceRepull(report.repull);
        } catch (error) {
            if (
                controller.signal.aborted ||
                sourceReportRequestRef.current?.id !== requestId ||
                selectedRecordingIdRef.current !== selectedRecordingId
            ) {
                return;
            }

            if (error instanceof DOMException && error.name === "AbortError") {
                return;
            }

            setSourceReport({
                recordingId: selectedRecordingId,
                state: "error",
                data: null,
                error: t("sourceReport.failedFetch"),
            });
        } finally {
            if (sourceReportRequestRef.current?.id === requestId) {
                sourceReportRequestRef.current = null;
            }
        }
    }, [
        resumeSourceRepull,
        selectedRecordingHasSource,
        selectedRecordingId,
        t,
    ]);

    const handleCopyLocalTranscript = useCallback(async () => {
        if (!localTranscriptText.trim()) {
            toast.error(t("transcription.noTranscript"));
            return;
        }

        setCopyingAction("local-transcript");
        try {
            await writeBrowserClipboardText(localTranscriptText);
            showCopyFeedback("local-transcript", "ok");
            toast.success(t("transcription.transcriptCopied"));
        } catch {
            showCopyFeedback("local-transcript", "err");
            toast.error(t("transcription.copyTranscriptFailed"));
        } finally {
            setCopyingAction(null);
        }
    }, [localTranscriptText, showCopyFeedback, t]);

    const handleCopySourceMaterial = useCallback(
        async (kind: "source-transcript" | "source-report") => {
            const copyText =
                kind === "source-transcript"
                    ? sourceTranscriptCopyText
                    : sourceReportCopyText;

            if (!copyText.trim()) {
                toast.error(
                    kind === "source-transcript"
                        ? t("sourceReport.missingSourceTranscript")
                        : t("sourceReport.missingSourceReport"),
                );
                return;
            }

            setCopyingAction(kind);
            try {
                await writeBrowserClipboardText(copyText);
                showCopyFeedback(kind, "ok");
                toast.success(
                    kind === "source-transcript"
                        ? t("sourceReport.sourceTranscriptCopied")
                        : t("sourceReport.sourceReportCopied"),
                );
            } catch {
                showCopyFeedback(kind, "err");
                toast.error(t("sourceReport.copyFailed"));
            } finally {
                setCopyingAction(null);
            }
        },
        [showCopyFeedback, sourceReportCopyText, sourceTranscriptCopyText, t],
    );

    const handleOpenSourceRecord = useCallback(() => {
        if (!sourceOpenUrl) {
            toast.error(t("sourceReport.openSourceUnavailable"));
            return;
        }

        window.open(sourceOpenUrl, "_blank", "noopener,noreferrer");
    }, [sourceOpenUrl, t]);

    const handleRepullSource = useCallback(async () => {
        if (!selectedRecordingId || sourceRepullDisabled) {
            if (!sourceRepullAvailable) {
                toast.error(t("sourceReport.repullUnavailable"));
            }
            return;
        }

        await runSourceRepull();
    }, [
        runSourceRepull,
        selectedRecordingId,
        sourceRepullAvailable,
        sourceRepullDisabled,
        t,
    ]);

    const markTranscriptLoading = useCallback((recordingId: string) => {
        setLoadingTranscriptIds((previous) => {
            if (previous.has(recordingId)) {
                return previous;
            }
            const next = new Set(previous);
            next.add(recordingId);
            return next;
        });
    }, []);

    const clearTranscriptLoading = useCallback((recordingId: string) => {
        setLoadingTranscriptIds((previous) => {
            if (!previous.has(recordingId)) {
                return previous;
            }
            const next = new Set(previous);
            next.delete(recordingId);
            return next;
        });
    }, []);

    const loadRecordingTranscription = useCallback(
        async (recordingId: string) => {
            if (loadingTranscriptIdsRef.current.has(recordingId)) {
                return null;
            }

            loadingTranscriptIdsRef.current.add(recordingId);
            markTranscriptLoading(recordingId);
            setTranscriptLoadErrors((previous) => {
                if (!previous.has(recordingId)) {
                    return previous;
                }
                const next = new Map(previous);
                next.delete(recordingId);
                return next;
            });

            try {
                const response = await fetch(`/api/recordings/${recordingId}`, {
                    cache: "no-store",
                    headers: { Accept: "application/json" },
                });
                if (!response.ok) {
                    throw new Error(
                        await readResponseError(
                            response,
                            t("recordingDetail.transcriptReadFailed"),
                        ),
                    );
                }

                const data = (await response.json()) as {
                    transcription?: TranscriptionPollTranscriptData | null;
                };
                const transcription = data.transcription;
                if (!transcription) {
                    setLiveTranscriptions((previous) => {
                        const current = previous.get(recordingId);
                        if (hasTranscriptContent(current)) {
                            return previous;
                        }
                        const next = new Map(previous);
                        next.set(recordingId, {
                            ...current,
                            hasTranscript: false,
                            text: null,
                            segments: null,
                        });
                        return next;
                    });
                    return null;
                }

                setLiveTranscriptions((previous) => {
                    const current = previous.get(recordingId);
                    const merged = mergeTranscriptionData(current, {
                        hasTranscript:
                            hasTranscriptContent({
                                text: transcription.text,
                                segments: transcription.segments,
                            }) || Boolean(current?.hasTranscript),
                        text: transcription.text ?? null,
                        language: transcription.detectedLanguage ?? null,
                        speakerMap: transcription.speakerMap ?? null,
                        segments: transcription.segments ?? null,
                    });
                    if (areTranscriptionsEqual(current, merged)) {
                        return previous;
                    }
                    const next = new Map(previous);
                    next.set(recordingId, merged);
                    return next;
                });
                return transcription;
            } catch (error) {
                const message =
                    error instanceof Error && error.message.trim()
                        ? error.message
                        : t("recordingDetail.transcriptReadFailed");
                setTranscriptLoadErrors((previous) => {
                    const next = new Map(previous);
                    next.set(recordingId, message);
                    return next;
                });
                return null;
            } finally {
                loadingTranscriptIdsRef.current.delete(recordingId);
                clearTranscriptLoading(recordingId);
            }
        },
        [clearTranscriptLoading, markTranscriptLoading, t],
    );

    useEffect(() => {
        const recordingId = selectedRecordingId;
        if (
            !recordingId ||
            !selectedTranscription?.hasTranscript ||
            selectedTranscription.segments !== undefined
        ) {
            return;
        }

        void loadRecordingTranscription(recordingId);
    }, [
        loadRecordingTranscription,
        selectedRecordingId,
        selectedTranscription,
    ]);

    useEffect(() => {
        const activeRecordingIds = activeTranscriptionRecordingIdsKey
            ? activeTranscriptionRecordingIdsKey.split("\n")
            : [];
        const activeRecordingIdSet = new Set(activeRecordingIds);

        for (const [recordingId, poll] of transcriptionPollsRef.current) {
            if (!activeRecordingIdSet.has(recordingId)) {
                poll.controller.abort();
                transcriptionPollsRef.current.delete(recordingId);
            }
        }

        for (const recordingId of activeRecordingIds) {
            if (transcriptionPollsRef.current.has(recordingId)) {
                continue;
            }

            const controller = new AbortController();
            const operationVersion =
                transcriptionOperationVersionRef.current + 1;
            transcriptionOperationVersionRef.current = operationVersion;
            transcriptionPollsRef.current.set(recordingId, {
                controller,
                operationVersion,
            });

            void pollRecordingTranscription(recordingId, {
                signal: controller.signal,
                onSnapshot: (snapshot) => {
                    const currentPoll =
                        transcriptionPollsRef.current.get(recordingId);
                    if (
                        controller.signal.aborted ||
                        currentPoll?.operationVersion !== operationVersion
                    ) {
                        return;
                    }

                    if (snapshot.transcript) {
                        setLiveTranscriptions((previous) => {
                            const current = previous.get(recordingId);
                            const merged = mergeTranscriptionData(current, {
                                hasTranscript: Boolean(
                                    snapshot.transcript?.text.trim(),
                                ),
                                text: snapshot.transcript?.text ?? null,
                                language:
                                    snapshot.transcript?.detectedLanguage ??
                                    null,
                                speakerMap:
                                    snapshot.transcript?.speakerMap ?? null,
                                segments: snapshot.transcript?.segments ?? null,
                            });
                            if (areTranscriptionsEqual(current, merged)) {
                                return previous;
                            }
                            const next = new Map(previous);
                            next.set(recordingId, merged);
                            return next;
                        });
                    }

                    setLiveJobs((previous) => {
                        const current = previous.get(recordingId);
                        if (!snapshot.job) {
                            if (!current) return previous;
                            const next = new Map(previous);
                            next.delete(recordingId);
                            return next;
                        }
                        if (
                            arePublicTranscriptionJobsEqual(
                                current as PublicTranscriptionJob | undefined,
                                snapshot.job,
                            )
                        ) {
                            return previous;
                        }
                        const next = new Map(previous);
                        next.set(recordingId, snapshot.job);
                        return next;
                    });

                    if (snapshot.state === "completed") {
                        // This poll only runs for active jobs, so reaching
                        // "completed" here means it finished during this visit.
                        setResolvedTranscriptionIds((ids) =>
                            ids.has(recordingId)
                                ? ids
                                : new Set(ids).add(recordingId),
                        );
                    }
                    setRecordingRetxState(
                        recordingId,
                        snapshot.state === "active"
                            ? (getRetxStateFromActiveJob(snapshot.job) ??
                                  "running")
                            : snapshot.state === "completed"
                              ? "completed"
                              : snapshot.state === "failed"
                                ? "failed"
                                : "idle",
                    );
                    if (snapshot.state === "completed") {
                        reloadRecordingListQuietly();
                    }
                },
            })
                .catch(() => {
                    if (!controller.signal.aborted) {
                        // The status request failed, not the job: drop the
                        // stale snapshot instead of reporting a failed job, so
                        // a later submission can resubscribe.
                        setLiveJobs((previous) => {
                            if (!previous.has(recordingId)) return previous;
                            const next = new Map(previous);
                            next.delete(recordingId);
                            return next;
                        });
                        setRecordingRetxState(recordingId, "idle");
                        toast.error(t("transcription.statusUnavailable"));
                    }
                })
                .finally(() => {
                    const currentPoll =
                        transcriptionPollsRef.current.get(recordingId);
                    if (currentPoll?.operationVersion === operationVersion) {
                        transcriptionPollsRef.current.delete(recordingId);
                    }
                });
        }
    }, [
        activeTranscriptionRecordingIdsKey,
        reloadRecordingListQuietly,
        setRecordingRetxState,
        t,
    ]);

    useEffect(() => {
        const polls = transcriptionPollsRef.current;
        return () => {
            for (const poll of polls.values()) {
                poll.controller.abort();
            }
            polls.clear();
        };
    }, []);

    const handleSpeakersChanged = useCallback(
        (recordingId: string, speakerMap: Record<string, string>) => {
            // Keyed by the saved recording, which may no longer be selected.
            setLiveTranscriptions((previous) => {
                const current = previous.get(recordingId);
                if (!current) {
                    return previous;
                }
                const next = new Map(previous);
                next.set(recordingId, {
                    ...current,
                    speakerMap,
                    segments: current.segments?.map((segment) => ({
                        ...segment,
                        displaySpeaker:
                            speakerMap[segment.speakerLabel ?? ""]?.trim() ||
                            segment.speakerLabel,
                    })),
                });
                return next;
            });
        },
        [],
    );

    useEffect(() => {
        if (!selectedRecording) {
            selectedRecordingIdRef.current = null;
            setRenameError(null);
            sourceReportRequestRef.current?.controller.abort();
            sourceReportRequestRef.current = null;
            sourceReportRequestIdRef.current += 1;
            setSourceReport({
                recordingId: null,
                state: "idle",
                data: null,
                error: "",
            });
            return;
        }
        if (selectedRecordingIdRef.current === selectedRecording.id) {
            return;
        }
        selectedRecordingIdRef.current = selectedRecording.id;
        setSelectedId(selectedRecording.id);
        setDraftTitle(selectedRecording.filename);
        setRenameError(null);
        sourceReportRequestRef.current?.controller.abort();
        sourceReportRequestRef.current = null;
        sourceReportRequestIdRef.current += 1;
        setSourceReport({
            recordingId: selectedRecording.id,
            state: "idle",
            data: null,
            error: "",
        });
        setCopyingAction(null);
        setCopyFeedback(null);
        if (copyFeedbackTimerRef.current) {
            window.clearTimeout(copyFeedbackTimerRef.current);
            copyFeedbackTimerRef.current = null;
        }
        aiRequestIdRef.current += 1;
        setAiOpen(false);
        setAiState("loading");
        setAiPreviewTitle("");
        setAiError("");
        setAiApplying(false);
    }, [selectedRecording]);

    useEffect(() => {
        return () => {
            if (copyFeedbackTimerRef.current) {
                window.clearTimeout(copyFeedbackTimerRef.current);
            }
        };
    }, []);

    useEffect(() => {
        if (
            detailTab !== "source" ||
            !selectedRecordingId ||
            !selectedRecordingHasSource ||
            (sourceReport.recordingId === selectedRecordingId &&
                sourceReport.state !== "idle")
        ) {
            return;
        }

        void loadSourceReport();
    }, [
        detailTab,
        loadSourceReport,
        selectedRecordingId,
        selectedRecordingHasSource,
        sourceReport.recordingId,
        sourceReport.state,
    ]);

    useEffect(() => {
        if (settingsOpen) {
            setSearchOpen(false);
            closeActivityOverlay();
            setDrawerOpen(false);
            setMoreOpen(false);
            setTagOpen(false);
            setTagFilterOpen(false);
        }
    }, [closeActivityOverlay, settingsOpen]);

    useEffect(() => {
        if (activityOpen || !restoreActivityFocusRef.current) return;
        const frame = window.requestAnimationFrame(() => {
            const activeElement = document.activeElement;
            if (
                activeElement === document.body ||
                activeElement === document.documentElement ||
                activityPanelRef.current?.contains(activeElement) ||
                activeElement === activityTriggerRef.current ||
                activeElement === settingsTriggerRef.current
            ) {
                activityTriggerRef.current?.focus({ preventScroll: true });
            }
        });
        return () => window.cancelAnimationFrame(frame);
    }, [activityOpen]);

    useEffect(() => {
        if (!drawerOpen && !activityOpen) return;

        const handleKeyDown = (event: KeyboardEvent) => {
            if (drawerOpen && event.key === "Tab") {
                const drawer = sourceDrawerRef.current;
                const focusable = Array.from(
                    drawer?.querySelectorAll<HTMLElement>(
                        SOURCE_DRAWER_FOCUSABLE_SELECTOR,
                    ) ?? [],
                ).filter(
                    (element) =>
                        !element.hasAttribute("disabled") &&
                        element.offsetParent !== null,
                );
                const first = focusable[0] ?? drawer;
                const last = focusable.at(-1) ?? drawer;
                const active = document.activeElement;

                if (!drawer || !first || !last) return;
                if (!drawer.contains(active)) {
                    event.preventDefault();
                    first.focus({ preventScroll: true });
                    return;
                }
                if (event.shiftKey && active === first) {
                    event.preventDefault();
                    last.focus({ preventScroll: true });
                    return;
                }
                if (!event.shiftKey && active === last) {
                    event.preventDefault();
                    first.focus({ preventScroll: true });
                    return;
                }
            }

            if (event.key !== "Escape") return;
            event.preventDefault();
            if (activityOpen) {
                closeActivityOverlay({ restoreFocus: true });
            }
            if (drawerOpen) {
                setDrawerOpen(false);
                window.setTimeout(() => {
                    drawerTriggerRef.current?.focus({ preventScroll: true });
                }, 180);
            }
        };

        const handlePointerDown = (event: PointerEvent) => {
            const target = event.target;
            if (!(target instanceof Node)) return;
            if (
                activityOpen &&
                activityOverlayRef.current &&
                !activityOverlayRef.current.contains(target) &&
                !activityPanelRef.current?.contains(target)
            ) {
                closeActivityOverlay();
            }
            if (
                drawerOpen &&
                sourceDrawerRef.current &&
                !sourceDrawerRef.current.contains(target) &&
                !drawerTriggerRef.current?.contains(target)
            ) {
                setDrawerOpen(false);
            }
        };

        document.addEventListener("keydown", handleKeyDown);
        document.addEventListener("pointerdown", handlePointerDown);
        return () => {
            document.removeEventListener("keydown", handleKeyDown);
            document.removeEventListener("pointerdown", handlePointerDown);
        };
    }, [activityOpen, closeActivityOverlay, drawerOpen]);

    useEffect(() => {
        if (!drawerOpen) return;
        window.setTimeout(() => {
            const drawer = sourceDrawerRef.current;
            const firstFocusable = drawer?.querySelector<HTMLElement>(
                SOURCE_DRAWER_FOCUSABLE_SELECTOR,
            );
            (firstFocusable ?? drawer)?.focus({ preventScroll: true });
        }, 0);
    }, [drawerOpen]);

    useEffect(() => {
        if (!tagFilterOpen) return;

        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key !== "Escape") return;
            event.preventDefault();
            setTagFilterOpen(false);
        };

        const handlePointerDown = (event: PointerEvent) => {
            const target = event.target;
            if (!(target instanceof Node)) return;
            if (!tagFilterRef.current?.contains(target)) {
                setTagFilterOpen(false);
            }
        };

        document.addEventListener("keydown", handleKeyDown);
        document.addEventListener("pointerdown", handlePointerDown);
        return () => {
            document.removeEventListener("keydown", handleKeyDown);
            document.removeEventListener("pointerdown", handlePointerDown);
        };
    }, [tagFilterOpen]);

    useEffect(() => {
        const media = window.matchMedia(NARROW_WORKSPACE_MEDIA_QUERY);
        const update = () => setNarrowViewport(media.matches);
        update();
        media.addEventListener("change", update);
        return () => media.removeEventListener("change", update);
    }, []);

    useEffect(() => {
        const media = window.matchMedia(MOBILE_DETAIL_MEDIA_QUERY);
        const updateDetailViewport = () =>
            setDetailMobileViewport(media.matches);

        updateDetailViewport();
        media.addEventListener("change", updateDetailViewport);
        return () => media.removeEventListener("change", updateDetailViewport);
    }, []);

    useEffect(() => {
        if (!detailOpen || !detailMobileViewport) return;

        detailWasSheetRef.current = true;
        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        const focusFrame = window.requestAnimationFrame(() => {
            (detailBackRef.current ?? detailPanelRef.current)?.focus({
                preventScroll: true,
            });
        });

        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                // An open popover inside the sheet already consumed this key.
                if (event.defaultPrevented) return;
                event.preventDefault();
                detailBackRef.current?.click();
                return;
            }
            if (event.key !== "Tab") return;

            const panel = detailPanelRef.current;
            const focusable = Array.from(
                panel?.querySelectorAll<HTMLElement>(
                    DETAIL_FOCUSABLE_SELECTOR,
                ) ?? [],
            ).filter(
                (element) =>
                    !element.hasAttribute("disabled") &&
                    element.offsetParent !== null,
            );
            const first = focusable[0] ?? panel;
            const last = focusable.at(-1) ?? panel;
            if (!panel || !first || !last) return;

            if (!panel.contains(document.activeElement)) {
                event.preventDefault();
                first.focus({ preventScroll: true });
            } else if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last.focus({ preventScroll: true });
            } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus({ preventScroll: true });
            }
        };

        document.addEventListener("keydown", handleKeyDown);
        return () => {
            window.cancelAnimationFrame(focusFrame);
            document.body.style.overflow = previousOverflow;
            document.removeEventListener("keydown", handleKeyDown);
        };
    }, [detailMobileViewport, detailOpen]);

    useEffect(() => {
        if (detailMobileViewport) return;
        const wasSheet = detailWasSheetRef.current;
        detailWasSheetRef.current = false;
        // Widening the window hides the back button. The browser may already
        // have dropped its focus to the body by now.
        if (
            detailOpen &&
            wasSheet &&
            (document.activeElement === detailBackRef.current ||
                document.activeElement === document.body)
        ) {
            detailPanelRef.current?.focus({ preventScroll: true });
        }
    }, [detailMobileViewport, detailOpen]);

    // Runs on mount and again whenever the settings dialog closes, so a service
    // configured there is usable without a reload.
    useEffect(() => {
        if (settingsOpen) return;
        let active = true;
        fetch("/api/settings/title-generation", { cache: "no-store" })
            .then((response) => (response.ok ? response.json() : null))
            .then((data: { titleGenerationApiKeySet?: boolean } | null) => {
                if (!active) return;
                setTitleGenerationConfigured((current) =>
                    nextTitleGenerationConfigured(current, data),
                );
            })
            .catch(() => {
                if (active) {
                    setTitleGenerationConfigured((current) =>
                        nextTitleGenerationConfigured(current, null),
                    );
                }
            });
        return () => {
            active = false;
        };
    }, [settingsOpen]);

    useEffect(() => {
        if (!selectedRecordingId || titleGenerationConfigured === null) return;
        if (aiUnavailableReason) {
            if (aiOpen) {
                setAiState("unavailable");
                setAiError(aiUnavailableReason);
            }
            return;
        }
        // Keep the panel open when the server itself reported the gap.
        if (aiState === "unavailable" && !aiServerUnavailableRef.current) {
            setAiOpen(false);
            setAiState("loading");
            setAiError("");
        }
    }, [
        aiOpen,
        aiState,
        aiUnavailableReason,
        selectedRecordingId,
        titleGenerationConfigured,
    ]);

    useEffect(() => {
        if (!tagOpen) return;
        let active = true;
        fetch("/api/recording-tags", { cache: "no-store" })
            .then((response) => {
                if (!response.ok) throw new Error("Failed to load tags");
                return response.json();
            })
            .then((data: { tags?: RecordingTag[] }) => {
                if (!active) return;
                setAvailableTags(data.tags ?? []);
                setTagLoadError("");
            })
            .catch(() => {
                if (active) {
                    setTagLoadError(t("recordingDetail.tagLoadFailed"));
                }
            });
        return () => {
            active = false;
        };
    }, [tagOpen, t]);

    function openSettings(section: CanonicalSettingsSection) {
        setSearchOpen(false);
        setActivityOpen(false);
        setDrawerOpen(false);
        setMoreOpen(false);
        setTagOpen(false);
        setTagFilterOpen(false);
        setAiOpen(false);
        setAiApplying(false);
        window.history.replaceState(null, "", `/dashboard#${section}`);
        setSettingsOpen(true);
    }

    function applyListMode(mode: DashboardListMode) {
        if (listMode !== mode) {
            updateDashboardFilterState({ type: "list-mode", value: mode });
        }
        setTagFilterOpen(false);
    }

    function writeRecordingListHistory(
        next: { detailOpen: boolean; page: number; recordingId: string | null },
        mode: "push" | "replace",
    ) {
        const nextUrl = recordingListUrl({
            currentUrl: window.location.href,
            ...next,
        });
        if (isRecordingListUrlCurrent(window.location.href, nextUrl)) return;
        window.history[mode === "push" ? "pushState" : "replaceState"](
            null,
            "",
            nextUrl,
        );
    }

    function closeRecordingDetail({ restoreFocus = true } = {}) {
        const closingId = selectedRecordingId;
        updateRequestedRecordingId(null);
        setDetailOpen(false);
        writeRecordingListHistory(
            { detailOpen: false, page: currentListPage, recordingId: null },
            "push",
        );
        if (restoreFocus && closingId) {
            window.requestAnimationFrame(() => {
                recordingRowRefs.current
                    .get(closingId)
                    ?.focus({ preventScroll: true });
            });
        }
    }

    function selectListPage(nextPage: number) {
        const bounded = Math.min(Math.max(1, nextPage), listTotalPages);
        setListPage(bounded);
        updateRequestedRecordingId(null);
        setDetailOpen(false);
        writeRecordingListHistory(
            { detailOpen: false, page: bounded, recordingId: null },
            "push",
        );
    }

    function selectRecording(recordingId: string) {
        updateRequestedRecordingId(null);
        setSelectedId(recordingId);
        setDetailOpen(true);
        writeRecordingListHistory(
            { detailOpen: true, page: currentListPage, recordingId },
            "push",
        );
        if (recordingId === selectedRecordingId) return;
        setRenameError(null);
        setEditingTitle(false);
        setMoreOpen(false);
        setTagOpen(false);
        setTagFilterOpen(false);
        setAiOpen(false);
        setAiState("loading");
        setAiPreviewTitle("");
        setAiError("");
        setAiApplying(false);
    }

    const runManualSync = useCallback(async () => {
        if (syncButtonBusy) return;
        setActivitySyncActionState("busy");
        const syncSucceeded = await manualSync();

        if (syncSucceeded) {
            await Promise.all([refreshStatus(), loadDataSources()]);
            refreshBrowserRoute(router);
            setActivitySyncActionState("done");
            return;
        }

        setActivitySyncActionState("error");
    }, [loadDataSources, manualSync, refreshStatus, router, syncButtonBusy]);

    useEffect(() => {
        if (!hasBrowserWindow()) {
            return;
        }

        const handleSystemBannerAction = (event: Event) => {
            const detail = (
                event as CustomEvent<{ action?: string; id?: string }>
            ).detail;
            if (detail?.id !== "source-sync-system") return;
            if (detail.action === "retry-sync") void runManualSync();
        };

        window.addEventListener(
            "betterainote:system-banner-action",
            handleSystemBannerAction,
        );
        return () =>
            window.removeEventListener(
                "betterainote:system-banner-action",
                handleSystemBannerAction,
            );
    }, [runManualSync]);

    function handleLibrarySearchOpenChange(open: boolean) {
        if (open) {
            setActivityOpen(false);
            setMoreOpen(false);
            setTagOpen(false);
            setAiOpen(false);
            setDrawerOpen(false);
        }
        setSearchOpen(open);
    }

    function applyLibrarySearchFilter(filter: LibrarySearchFilter) {
        setLibrarySearchFilter(filter);
        selectFavorite("all");
        applyListMode("timeline");
    }

    function openSearchResultRecording(recordingId: string) {
        selectRecording(recordingId);
        // The result can sit on another page: load the page that contains it.
        updateRequestedRecordingId(recordingId);
        searchResultRecordingIdRef.current = recordingId;
    }

    function dismissActivityItem(item: ActivityItem) {
        setDismissedActivityIds((current) => {
            if (current.has(item.id)) return current;
            const next = new Set(current);
            next.add(item.id);
            return next;
        });
    }

    function openActivityItem(item: ActivityItem) {
        if (!item.recordingId) return;
        if (item.dismissOnOpen) {
            dismissActivityItem(item);
        }
        selectRecording(item.recordingId);
        setActivityOpen(false);
    }

    async function retryActivityTranscription(
        item: ActivityItem,
        recordingId: string,
    ) {
        const recording = liveRecordings.find(
            (candidate) => candidate.id === recordingId,
        );
        if (!recording?.audioUrl) {
            setRecordingRetxState(recordingId, "unavailable");
            toast.error(t("recordingDetail.retx.noAudio"));
            return;
        }
        setActivityItemActionStates((states) =>
            new Map(states).set(item.id, "busy"),
        );
        const queued = await runRecordingTranscription(recordingId);
        setActivityItemActionStates((states) =>
            new Map(states).set(item.id, queued ? "done" : "error"),
        );
    }

    async function runActivityAction(item: ActivityItem) {
        if (item.action === "sync") {
            await runManualSync();
            return;
        }
        if (item.action === "settings") {
            openSettings("data-sources");
            return;
        }
        if (item.action === "retry-transcription" && item.recordingId) {
            await retryActivityTranscription(item, item.recordingId);
            return;
        }
        openActivityItem(item);
    }

    function restoreRenameTriggerFocus() {
        window.requestAnimationFrame(() => {
            renameTriggerRef.current?.focus({ preventScroll: true });
        });
    }

    function startRenamingRecording() {
        if (!selectedRecording) return;
        setRenameError(null);
        setDraftTitle(selectedRecording.filename);
        setEditingTitle(true);
    }

    function cancelRenamingRecording() {
        setRenameError(null);
        setEditingTitle(false);
        setDraftTitle(selectedRecording?.filename ?? "");
        restoreRenameTriggerFocus();
    }

    async function renameRecording() {
        if (!selectedRecording || renaming) return;
        const filename = draftTitle.trim();
        if (!filename || filename === selectedRecording.filename) {
            cancelRenamingRecording();
            return;
        }
        setRenameError(null);
        setRenaming(true);
        try {
            const response = await fetch(
                `/api/recordings/${selectedRecording.id}/rename`,
                {
                    method: "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ filename }),
                },
            );
            if (!response.ok) {
                const message = t("recordingDetail.rename.failed");
                setRenameError(message);
                toast.error(message);
                return;
            }
            setLiveRecordings((items) =>
                items.map((item) =>
                    item.id === selectedRecording.id
                        ? { ...item, filename }
                        : item,
                ),
            );
            setDraftTitle(filename);
            setRenameError(null);
            setEditingTitle(false);
            restoreRenameTriggerFocus();
            toast.success(t("recordingDetail.rename.success"));
        } catch {
            const message = t("recordingDetail.rename.failed");
            setRenameError(message);
            toast.error(message);
        } finally {
            setRenaming(false);
        }
    }

    async function previewAutoRename() {
        if (!selectedRecording) return;
        if (aiUnavailableReason) {
            setAiOpen(true);
            setAiState("unavailable");
            setAiError(aiUnavailableReason);
            setAiApplying(false);
            return;
        }
        const recordingId = selectedRecording.id;
        const requestId = aiRequestIdRef.current + 1;
        aiRequestIdRef.current = requestId;
        aiServerUnavailableRef.current = false;
        const isStale = () =>
            aiRequestIdRef.current !== requestId ||
            selectedRecordingIdRef.current !== recordingId;
        setAiOpen(true);
        setAiState("loading");
        setAiPreviewTitle("");
        setAiError("");
        setAiApplying(false);
        const fail = (code: string | null) => {
            if (isStale()) return;
            const failure = aiRenameFailureFromResponse(code);
            setAiError(
                failure.state === "error"
                    ? t("recordingDetail.ai.noResult")
                    : failure.reason === "transcript"
                      ? t("recordingDetail.ai.needsTranscript")
                      : t("recordingDetail.ai.serviceUnavailable"),
            );
            aiServerUnavailableRef.current = failure.state === "unavailable";
            setAiState(failure.state);
        };
        try {
            const response = await fetch(
                `/api/recordings/${recordingId}/rename/auto`,
                {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ mode: "preview" }),
                },
            );
            const data = (await response.json().catch(() => null)) as {
                filename?: string;
                code?: string;
            } | null;
            if (isStale()) return;
            if (!response.ok || !data?.filename?.trim()) {
                fail(data?.code ?? null);
                return;
            }
            setAiPreviewTitle(data.filename.trim());
            setAiState("preview");
        } catch {
            fail(null);
        }
    }

    async function applyAiRename() {
        if (!selectedRecording || !aiPreviewTitle.trim()) return;
        const recordingId = selectedRecording.id;
        const session = { recordingId, requestId: aiRequestIdRef.current };
        const isCurrent = () =>
            isSameAiRenameSession(session, {
                recordingId: selectedRecordingIdRef.current,
                requestId: aiRequestIdRef.current,
            });
        const step = aiRenameApplyStep(aiState);
        if (step === "review") {
            setAiState("review");
            return;
        }
        if (step !== "commit") return;
        const filename = aiPreviewTitle.trim();
        setAiApplying(true);
        try {
            const response = await fetch(
                `/api/recordings/${recordingId}/rename`,
                {
                    method: "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ filename }),
                },
            );
            if (!response.ok) {
                const error = await readResponseError(
                    response,
                    t("recordingDetail.ai.writebackFailed"),
                );
                toast.error(error);
                return;
            }
            setLiveRecordings((items) =>
                items.map((item) =>
                    item.id === recordingId ? { ...item, filename } : item,
                ),
            );
            toast.success(t("recordingDetail.ai.applied"));
            // The user may have moved on while this was saving.
            if (!isCurrent()) return;
            setDraftTitle(filename);
            setAiOpen(false);
            setAiState("loading");
            setAiPreviewTitle("");
            setAiError("");
        } catch {
            toast.error(t("recordingDetail.ai.writebackFailed"));
        } finally {
            if (isCurrent()) setAiApplying(false);
        }
    }

    async function deleteRecording() {
        if (!selectedRecording || !localDeleteAvailable) return;
        moreTriggerRef.current?.focus({ preventScroll: true });
        setMoreOpen(false);
        setTagOpen(false);
        setAiOpen(false);
        if (!(await deleteLocalRecording(selectedRecording))) return;
        const deletedId = selectedRecording.id;
        setLiveRecordings((items) =>
            items.filter((item) => item.id !== deletedId),
        );
        setLiveTranscriptions((items) => {
            const next = new Map(items);
            next.delete(deletedId);
            return next;
        });
        setLiveJobs((items) => {
            const next = new Map(items);
            next.delete(deletedId);
            return next;
        });
        // Continue with the next recording, or the previous one at the end.
        const position = listEligibleRecordings.findIndex(
            (item) => item.id === deletedId,
        );
        const neighbour =
            listEligibleRecordings[position + 1] ??
            listEligibleRecordings[position - 1];
        setSelectedId(neighbour?.id ?? "");
        reloadRecordingListQuietly();
    }

    /** Returns whether a transcription job is now queued or running. */
    async function runRecordingTranscription(
        recordingId: string,
    ): Promise<boolean> {
        transcriptionRequestsRef.current.get(recordingId)?.controller.abort();
        const controller = new AbortController();
        const operationVersion = transcriptionOperationVersionRef.current + 1;
        transcriptionOperationVersionRef.current = operationVersion;
        transcriptionRequestsRef.current.set(recordingId, {
            controller,
            operationVersion,
        });
        setRecordingRetxState(recordingId, "queued");

        try {
            const data = await queueRecordingTranscription(recordingId, {
                force: true,
                signal: controller.signal,
            });
            const currentRequest =
                transcriptionRequestsRef.current.get(recordingId);
            if (
                controller.signal.aborted ||
                currentRequest?.operationVersion !== operationVersion
            ) {
                return false;
            }

            if (data.transcript) {
                setLiveTranscriptions((previous) => {
                    const current = previous.get(recordingId);
                    const merged = mergeTranscriptionData(current, {
                        hasTranscript: Boolean(data.transcript?.text.trim()),
                        text: data.transcript?.text ?? null,
                        language: data.transcript?.detectedLanguage ?? null,
                        speakerMap: data.transcript?.speakerMap ?? null,
                        segments: data.transcript?.segments ?? null,
                    });
                    if (areTranscriptionsEqual(current, merged)) {
                        return previous;
                    }
                    const next = new Map(previous);
                    next.set(recordingId, merged);
                    return next;
                });
                reloadRecordingListQuietly();
            }

            const nextJob = data.job;
            if (nextJob) {
                setLiveJobs((jobs) => {
                    if (
                        arePublicTranscriptionJobsEqual(
                            jobs.get(recordingId) as
                                | PublicTranscriptionJob
                                | undefined,
                            nextJob,
                        )
                    ) {
                        return jobs;
                    }
                    const next = new Map(jobs);
                    next.set(recordingId, nextJob);
                    return next;
                });
            }
            setRecordingRetxState(
                recordingId,
                getRetxStateFromActiveJob(data.job ?? undefined) ??
                    (data.transcript ? "completed" : "idle"),
            );
            if (data.queued) {
                toast.info(t("recordingDetail.retx.queuedToast"));
            } else if (
                !isActiveTranscriptionJob(data.job) &&
                !data.transcript
            ) {
                setRecordingRetxState(recordingId, "submit-failed");
                toast.error(t("recordingDetail.retx.submitFailed"));
            }
            return Boolean(data.queued || isActiveTranscriptionJob(data.job));
        } catch {
            const currentRequest =
                transcriptionRequestsRef.current.get(recordingId);
            if (
                !controller.signal.aborted &&
                currentRequest?.operationVersion === operationVersion
            ) {
                setRecordingRetxState(recordingId, "submit-failed");
                toast.error(t("recordingDetail.retx.submitFailed"));
            }
            return false;
        } finally {
            const currentRequest =
                transcriptionRequestsRef.current.get(recordingId);
            if (currentRequest?.operationVersion === operationVersion) {
                transcriptionRequestsRef.current.delete(recordingId);
            }
        }
    }

    function dismissRetranscriptionOutcome(recordingId: string) {
        const runs = dismissTranscriptionRun(
            dismissedTranscriptionRuns,
            recordingId,
            liveJobs.get(recordingId),
        );
        setDismissedTranscriptionRuns(runs);
        writeBrowserStorage(
            DISMISSED_TRANSCRIPTION_RUNS_STORAGE_KEY,
            JSON.stringify(runs),
        );
        setRecordingRetxState(recordingId, "idle");
    }

    async function retranscribe() {
        if (!selectedRecording) return;
        const recordingId = selectedRecording.id;
        if (!selectedRecording.audioUrl) {
            setRecordingRetxState(recordingId, "unavailable");
            toast.error(t("recordingDetail.retx.noAudio"));
            return;
        }
        const ok = await confirm({
            title: t("transcription.retranscribeConfirmTitle"),
            description: t("transcription.retranscribeConfirmDescription"),
            details: [
                t("transcription.retranscribeConfirmDetailSpeakers"),
                t("transcription.retranscribeConfirmDetailTitle"),
                t("transcription.retranscribeConfirmDetailSource"),
            ],
            confirmLabel: t("transcription.retranscribeConfirmLabel"),
            cancelLabel: t("common.cancel"),
        });
        if (!ok) return;
        await runRecordingTranscription(recordingId);
    }

    function handleAudioEnded() {
        if (!playbackSettings.autoPlayNext || !selectedRecording) return;
        const currentIndex = filteredRecordings.findIndex(
            (recording) => recording.id === selectedRecording.id,
        );
        const nextRecording =
            currentIndex >= 0
                ? filteredRecordings[currentIndex + 1]
                : undefined;
        if (!nextRecording) return;
        selectRecording(nextRecording.id);
    }

    function cancelAiRename() {
        aiRequestIdRef.current += 1;
        setAiOpen(false);
        setAiApplying(false);
    }

    const aiRenamePanel = selectedRecording ? (
        <AiRenamePreview
            open={aiOpen}
            applyLabel={t("transcription.aiRenameApply")}
            bodyLabel={t("transcription.aiRenameSuggestedTitle")}
            cancelLabel={t("common.cancel")}
            closeLabel={t("transcription.aiRenameClosePreview")}
            filename={aiPreviewTitle}
            hint={
                aiState === "unavailable" &&
                aiError === t("recordingDetail.ai.serviceUnavailable")
                    ? t("recordingDetail.ai.serviceHint")
                    : null
            }
            isApplying={aiApplying}
            isRegenerating={aiState === "loading"}
            message={
                aiState === "loading"
                    ? t("recordingDetail.ai.generating")
                    : aiState === "review"
                      ? t("recordingDetail.ai.reviewHint")
                      : aiState === "preview"
                        ? t("recordingDetail.ai.previewHint")
                        : aiError
            }
            onApply={applyAiRename}
            onCancel={cancelAiRename}
            onRegenerate={previewAutoRename}
            originalFilename={selectedRecording.filename}
            regenerateLabel={
                aiState === "error"
                    ? t("common.retry")
                    : aiState === "loading"
                      ? t("recordingDetail.ai.generatingShort")
                      : t("transcription.aiRenameRegenerate")
            }
            state={aiState}
            subtitle={t("recordingDetail.ai.previewOnly")}
            title={t("transcription.aiRenamePreview")}
        />
    ) : null;
    const sidebarCollapsed = (collapsed || narrowViewport) && !drawerOpen;
    const listMessageAction: Record<RecordingListEmptyKind, () => void> = {
        empty: () => openSettings("data-sources"),
        error: () => setRecordingListRequestVersion((version) => version + 1),
        "no-match": clearRecordingListFilters,
        "tag-empty": () => {
            selectFavorite("all");
            selectTagFilter("all");
        },
        "timeline-empty": () => setTimelineFilter("all"),
    };
    const openSourceSettings = (provider: string) => {
        window.localStorage.setItem(
            SETTINGS_DATA_SOURCE_PROVIDER_STORAGE_KEY,
            provider,
        );
        openSettings("data-sources");
    };
    const sourceNotice: FilterStackNotice | null = !sourceFilterStackMessage
        ? null
        : sourceFilterStackState === "sync-error"
          ? {
                actionLabel: t("sourceFilterStack.retrySync"),
                control: "source-filter-retry-sync",
                kind: "sync-error",
                message: sourceFilterStackMessage,
                onAction: () => void runManualSync(),
            }
          : sourceFilterStackState === "no-results"
            ? {
                  actionLabel: t("sourceFilterStack.widenFilter"),
                  control: "source-filter-widen",
                  kind: "no-results",
                  message: sourceFilterStackMessage,
                  onAction: () => {
                      selectFavorite("all");
                      applyListMode("timeline");
                      setLibrarySearchFilter(null);
                  },
              }
            : {
                  ...(selectedSourceRow &&
                  sourceNeedsSettings(selectedSourceRow.status)
                      ? {
                            actionLabel: t("sourceFilterStack.openSettings"),
                            control: "source-filter-open-settings",
                            onAction: () =>
                                openSourceSettings(selectedSourceRow.key),
                        }
                      : {}),
                  kind:
                      sourceFilterStackState === "expired"
                          ? "expired"
                          : "needs-setup",
                  message: sourceFilterStackMessage,
              };
    const closeOverlays = () => {
        setSearchOpen(false);
        setActivityOpen(false);
        setMoreOpen(false);
        setTagOpen(false);
        setAiOpen(false);
    };
    const detailBackButton = (
        <IconButton
            aria-label={t("recordingDetail.shell.backToList")}
            className="hidden max-[861px]:inline-flex"
            data-control="dashboard-detail-back"
            onClick={() => closeRecordingDetail()}
            ref={detailBackRef}
        >
            <X aria-hidden="true" />
        </IconButton>
    );
    const copyFeedbackFor = (action: Exclude<DashboardCopyAction, null>) =>
        copyFeedback?.action === action ? copyFeedback.state : null;

    return (
        <div
            className="group/dashboard-workstation isolate flex h-screen min-h-[600px] flex-col max-[861px]:h-auto max-[861px]:min-h-svh max-[861px]:overflow-x-clip"
            data-detail-state={detailOpen ? "open" : "closed"}
            data-drawer-state={drawerOpen ? "open" : "closed"}
            data-hydrated={hydrated ? "true" : "false"}
            data-playback-auto-next={
                playbackSettings.autoPlayNext ? "true" : "false"
            }
            data-playback-settings-loaded={
                playbackSettingsLoaded ? "true" : "false"
            }
            data-shell="dashboard-workstation"
            data-sidebar-collapsed={sidebarCollapsed ? "true" : "false"}
            data-source-filter-active={source === "all" ? "false" : "true"}
            data-source-filter-provider={source === "all" ? undefined : source}
            data-source-filter-state={sourceFilterStackState}
            data-source-status={selectedSourceRow?.status ?? undefined}
            data-state={hydrated ? "ready" : "loading"}
            data-surface="dashboard-workstation"
        >
            <WindowTitlebar data-panel="dashboard-titlebar">
                <LibrarySearch
                    onApplyFilter={applyLibrarySearchFilter}
                    onOpenChange={handleLibrarySearchOpenChange}
                    onOpenRecording={openSearchResultRecording}
                    open={searchOpen}
                />
                <IconButton
                    aria-busy={syncButtonBusy}
                    aria-label={t("recordingDetail.shell.sync")}
                    data-control="dashboard-titlebar-sync"
                    disabled={syncButtonBusy}
                    onClick={() => void runManualSync()}
                    size="titlebar"
                    title={t("recordingDetail.shell.sync")}
                >
                    <RefreshGlyph />
                </IconButton>
                <ActivityCenter
                    anchorRef={activityOverlayRef}
                    hasProblem={hasActivityProblem(activityItems)}
                    itemActionStates={activityItemActionStates}
                    items={visibleActivityItems}
                    language={language}
                    onClose={() => closeActivityOverlay({ restoreFocus: true })}
                    onDismissItem={dismissActivityItem}
                    onItemAction={(item) => void runActivityAction(item)}
                    onOpenItem={openActivityItem}
                    onSync={() => void runManualSync()}
                    onToggle={() => {
                        clearActivityFocusRestoreTimers();
                        restoreActivityFocusRef.current = false;
                        setSearchOpen(false);
                        setMoreOpen(false);
                        setTagOpen(false);
                        setAiOpen(false);
                        setActivityOpen((open) => !open);
                    }}
                    open={activityOpen}
                    panelRef={activityPanelRef}
                    panelState={getActivityPanelState(
                        visibleActivityItems,
                        syncButtonState,
                        isActivityWorkerDown(activityItems),
                    )}
                    pendingCount={activityBadgeCount}
                    status={{
                        line: syncPillTitle,
                        state: syncButtonState,
                        sub:
                            syncButtonState === "error"
                                ? syncSummary
                                : syncPillDetail,
                    }}
                    syncActionState={activitySyncActionState}
                    syncBusy={syncButtonBusy}
                    t={t}
                    triggerRef={activityTriggerRef}
                />
                <SettingsDialog
                    onOpenChange={setSettingsOpen}
                    open={settingsOpen}
                    trigger={
                        <TitlebarAvatarButton
                            aria-label={t("recordingDetail.shell.openSettings")}
                            data-control="dashboard-settings"
                            name={getUserDisplayName(user)}
                            onClick={() => openSettings("data-sources")}
                            ref={settingsTriggerRef}
                        />
                    }
                    user={user}
                />
            </WindowTitlebar>

            <div
                className={cn(
                    "grid min-h-0 flex-1 transition-[grid-template-columns] duration-320 ease-(--ease-out) max-[861px]:grid-cols-[minmax(0,1fr)]",
                    sidebarCollapsed
                        ? "grid-cols-[56px_minmax(0,1fr)]"
                        : "grid-cols-[var(--sidebar-w)_minmax(0,1fr)]",
                )}
            >
                <Sidebar
                    className="max-[861px]:hidden max-[861px]:group-data-[drawer-state=open]/dashboard-workstation:fixed max-[861px]:group-data-[drawer-state=open]/dashboard-workstation:inset-y-0 max-[861px]:group-data-[drawer-state=open]/dashboard-workstation:left-0 max-[861px]:group-data-[drawer-state=open]/dashboard-workstation:z-(--z-drawer) max-[861px]:group-data-[drawer-state=open]/dashboard-workstation:flex max-[861px]:group-data-[drawer-state=open]/dashboard-workstation:w-[min(320px,calc(100vw-32px))]"
                    collapsed={sidebarCollapsed}
                    data-panel="dashboard-sidebar"
                    footer={
                        <SyncPill
                            actionLabel={t("recordingDetail.shell.sync")}
                            busy={syncButtonBusy}
                            collapsed={sidebarCollapsed}
                            detail={syncPillDetail}
                            onSync={() => void runManualSync()}
                            state={
                                syncButtonBusy
                                    ? "syncing"
                                    : syncButtonState === "error"
                                      ? "error"
                                      : autoSyncEnabled
                                        ? "ok"
                                        : "paused"
                            }
                            title={syncPillTitle}
                        />
                    }
                    navLabel={t("recordingDetail.shell.recordingFilters")}
                    ref={sourceDrawerRef}
                    subtitle={t("recordingDetail.shell.privateWorkspace")}
                >
                    <SidebarSection
                        collapsed={sidebarCollapsed}
                        label={t("recordingDetail.shell.favorites")}
                    >
                        {FAVORITES.map(({ icon: Icon, value }) => (
                            <FavoriteNavItem
                                collapsed={sidebarCollapsed}
                                count={recordingFacets?.favorites?.[value]}
                                data-control="dashboard-favorite"
                                data-favorite={value}
                                icon={<Icon aria-hidden="true" />}
                                key={value}
                                label={getFavoriteLabel(value, t)}
                                onClick={() => {
                                    selectFavorite(value);
                                    if (
                                        value === "all" &&
                                        listMode === "timeline"
                                    ) {
                                        selectSource("all");
                                    }
                                }}
                                selected={favorite === value}
                                title={
                                    sidebarCollapsed
                                        ? getFavoriteLabel(value, t)
                                        : undefined
                                }
                            />
                        ))}
                    </SidebarSection>
                    <SidebarSection
                        collapsed={sidebarCollapsed}
                        data-list="dashboard-sources"
                        error={dataSourcesError}
                        label={t("sourceProviderRows.heading")}
                    >
                        {sourceRows.map((item) => {
                            const disabled = sourceRowDisabled(item.status);
                            const kind = sourceActionKind(item.status);
                            const actionLabel = t(
                                kind === "retry"
                                    ? "activityOverlay.actions.retry"
                                    : kind === "reauth"
                                      ? "sourceProviderRows.badge.expired"
                                      : "sourceProviderRows.badge.connect",
                            );
                            const description = `${item.label} · ${item.statusLabel}`;
                            return (
                                <SourceRow
                                    action={
                                        kind
                                            ? {
                                                  ariaLabel:
                                                      kind === "retry"
                                                          ? t(
                                                                "sourceFilterStack.retrySync",
                                                            )
                                                          : actionLabel,
                                                  kind,
                                                  label: actionLabel,
                                                  onRun: () =>
                                                      kind === "retry"
                                                          ? void runManualSync()
                                                          : openSourceSettings(
                                                                item.key,
                                                            ),
                                              }
                                            : null
                                    }
                                    aria-label={description}
                                    collapsed={sidebarCollapsed}
                                    count={
                                        item.status === "no-results" || disabled
                                            ? 0
                                            : item.count
                                    }
                                    data-control="dashboard-source-provider"
                                    data-status={item.status}
                                    disabled={disabled}
                                    key={item.key}
                                    label={item.label}
                                    onClick={() => {
                                        // Every row selects, setup and re-auth
                                        // included; its pill opens Settings and
                                        // the filter strip clears the source.
                                        selectSource(item.key);
                                        setDrawerOpen(false);
                                    }}
                                    provider={item.key}
                                    selected={item.active}
                                    state={getSourceRowState(
                                        item.status,
                                        item.active,
                                    )}
                                    title={
                                        sidebarCollapsed
                                            ? description
                                            : undefined
                                    }
                                />
                            );
                        })}
                    </SidebarSection>
                </Sidebar>

                <div
                    aria-hidden="true"
                    className="pointer-events-none fixed inset-0 z-(--z-drawer-scrim) hidden max-[861px]:block max-[861px]:group-data-[drawer-state=open]/dashboard-workstation:pointer-events-auto"
                    data-panel="dashboard-drawer-scrim"
                />

                <main
                    className="flex min-h-0 min-w-0 flex-col"
                    data-panel="dashboard-main"
                >
                    <Topbar data-panel="dashboard-topbar">
                        <IconButton
                            aria-label={t("recordingDetail.shell.openFilters")}
                            className="hidden max-[861px]:inline-flex"
                            data-control="dashboard-drawer-trigger"
                            onClick={() => {
                                setSearchOpen(false);
                                setActivityOpen(false);
                                setDrawerOpen(true);
                            }}
                            ref={drawerTriggerRef}
                        >
                            <Menu aria-hidden="true" />
                        </IconButton>
                        <IconButton
                            aria-expanded={!sidebarCollapsed}
                            aria-label={t(
                                "recordingDetail.shell.toggleSidebar",
                            )}
                            className="max-[1024px]:hidden"
                            data-control="sidebar-collapse"
                            data-state={collapsed ? "collapsed" : "expanded"}
                            onClick={() => {
                                const nextCollapsed = !collapsed;
                                setCollapsed(nextCollapsed);
                                writeBrowserStorage(
                                    DASHBOARD_SIDEBAR_COLLAPSED_STORAGE_KEY,
                                    String(nextCollapsed),
                                );
                            }}
                            raised
                            title={t("recordingDetail.shell.toggleSidebar")}
                        >
                            <PanelLeft aria-hidden="true" />
                        </IconButton>
                        <Breadcrumbs
                            current={
                                selectedRecording?.filename ??
                                t("recordingDetail.shell.noSelection")
                            }
                            data-part="dashboard-crumbs"
                            label={t("recordingDetail.shell.recordingFilters")}
                            trail={[
                                getFavoriteLabel(favorite, t),
                                ...(source === "all"
                                    ? []
                                    : [providerLabel(source, language)]),
                            ]}
                        />
                    </Topbar>

                    <SystemBanner />

                    <div
                        className="grid min-h-0 flex-1 grid-cols-[min(var(--list-w),42%)_minmax(0,1fr)] gap-(--workspace-gap) p-(--workspace-pad) max-[861px]:grid-cols-[minmax(0,1fr)]"
                        data-panel="dashboard-workspace"
                    >
                        <Panel
                            data-current-page={String(currentListPage)}
                            data-list-mode={listMode}
                            data-list-state={listState}
                            data-surface="dashboard-recording-list"
                            data-total-pages={String(listTotalPages)}
                            data-visible-count={String(
                                filteredRecordings.length,
                            )}
                            variant="list"
                        >
                            <PanelHeader className="px-3 pt-3 pb-2.5">
                                <ListTitle
                                    count={
                                        <>
                                            {t("recordingList.totalCount", {
                                                count: filteredRecordings.length,
                                            })}
                                            {source === "all"
                                                ? null
                                                : ` · ${providerLabel(source, language)}`}
                                        </>
                                    }
                                >
                                    {getFavoriteLabel(favorite, t)}
                                </ListTitle>
                                {source === "all" ? null : (
                                    <FilterStack
                                        className="-mx-3 mt-2"
                                        clearLabel={t(
                                            "sourceFilterStack.clearSourceFilter",
                                        )}
                                        data-panel="dashboard-source-filter-stack"
                                        data-provider={source}
                                        data-state={sourceFilterStackState}
                                        filterLabel={t(
                                            "sourceFilterStack.filter",
                                        )}
                                        from={getFavoriteLabel(favorite, t)}
                                        notice={sourceNotice}
                                        onClear={() => selectSource("all")}
                                        shown={{
                                            label: t(
                                                "sourceFilterStack.showing",
                                            ),
                                            total: libraryRecordingTotal,
                                            visible: recordingPage.total,
                                        }}
                                        value={{
                                            label: providerLabel(
                                                source,
                                                language,
                                            ),
                                            provider: source,
                                        }}
                                    />
                                )}
                                {librarySearchFilter ? (
                                    <FilterStack
                                        className="-mx-3 mt-2"
                                        clearLabel={t("dashboardChrome.clear")}
                                        data-filter={librarySearchFilter.type}
                                        data-panel="dashboard-library-search-filter"
                                        filterLabel={t(
                                            "sourceFilterStack.filter",
                                        )}
                                        from={t(
                                            librarySearchFilter.type === "tag"
                                                ? "dashboardFavorites.tagFilter"
                                                : "dashboardFavorites.speakerFilter",
                                        )}
                                        onClear={() =>
                                            setLibrarySearchFilter(null)
                                        }
                                        value={{
                                            label: librarySearchFilter.label,
                                        }}
                                    />
                                ) : null}
                                <RecordingListControls
                                    language={language}
                                    listMode={listMode}
                                    onListModeChange={applyListMode}
                                    onTagFilterChange={selectTagFilter}
                                    onTagFilterOpenChange={setTagFilterOpen}
                                    onTimelineFilterChange={setTimelineFilter}
                                    selectedTagFilter={selectedTagFilter}
                                    tagFilterOpen={tagFilterOpen}
                                    tagFilterOptions={tagFilterOptions}
                                    tagFilterRef={tagFilterRef}
                                    timelineCounts={timelineCounts}
                                    timelineFilter={timelineFilter}
                                    visibleCount={filteredRecordings.length}
                                />
                            </PanelHeader>
                            <PanelScroll
                                className="p-1"
                                data-list="dashboard-recording-list-scroll"
                            >
                                {listState === "loading" ? (
                                    <RecordingListSkeleton />
                                ) : listState === "ready" ? (
                                    <RecordingList
                                        dateTimeFormat={
                                            displaySettings.dateTimeFormat
                                        }
                                        groups={recordingListGroups}
                                        language={language}
                                        onRowRef={(recordingId, node) => {
                                            if (node) {
                                                recordingRowRefs.current.set(
                                                    recordingId,
                                                    node,
                                                );
                                            } else {
                                                recordingRowRefs.current.delete(
                                                    recordingId,
                                                );
                                            }
                                        }}
                                        onSelect={selectRecording}
                                        selectedId={selectedRecordingId}
                                    />
                                ) : (
                                    <RecordingListState
                                        kind={listState}
                                        onAction={listMessageAction[listState]}
                                    />
                                )}
                                {listState === "ready" && listTotalPages > 1 ? (
                                    <RecordingListPagination
                                        currentPage={currentListPage}
                                        language={language}
                                        loaded={listLoadedCount}
                                        onNext={() =>
                                            selectListPage(currentListPage + 1)
                                        }
                                        onPrevious={() =>
                                            selectListPage(currentListPage - 1)
                                        }
                                        total={recordingPage.total}
                                        totalPages={listTotalPages}
                                    />
                                ) : null}
                            </PanelScroll>
                        </Panel>

                        <button
                            aria-label={t("recordingDetail.shell.closeDetail")}
                            className="pointer-events-none fixed inset-0 z-[320] hidden max-[861px]:group-data-[detail-state=open]/dashboard-workstation:pointer-events-auto max-[861px]:group-data-[detail-state=open]/dashboard-workstation:block"
                            data-control="dashboard-detail-scrim"
                            onClick={() => closeRecordingDetail()}
                            tabIndex={-1}
                            type="button"
                        />
                        <section
                            className="flex min-h-0 min-w-0 flex-col gap-(--workspace-gap) outline-none max-[861px]:fixed max-[861px]:inset-2 max-[861px]:z-[330] max-[861px]:hidden max-[861px]:overflow-y-auto max-[861px]:bg-(--bg-canvas) max-[861px]:p-4 max-[861px]:group-data-[detail-state=open]/dashboard-workstation:flex"
                            data-empty={selectedRecording ? "false" : "true"}
                            data-panel="dashboard-detail"
                            ref={detailPanelRef}
                            tabIndex={-1}
                        >
                            {selectedRecording ? (
                                <>
                                    {editingTitle ? (
                                        <RenameEditor
                                            error={renameError}
                                            labels={{
                                                cancel: t("common.cancel"),
                                                input: t(
                                                    "recordingDetail.rename.titleLabel",
                                                ),
                                                retry: t("common.retry"),
                                                save: t("common.save"),
                                                saving: t(
                                                    "recordingDetail.rename.saving",
                                                ),
                                            }}
                                            leading={detailBackButton}
                                            onCancel={cancelRenamingRecording}
                                            onChange={(value) => {
                                                setRenameError(null);
                                                setDraftTitle(value);
                                            }}
                                            onSubmit={() =>
                                                void renameRecording()
                                            }
                                            saving={renaming}
                                            value={draftTitle}
                                        />
                                    ) : (
                                        <DetailHeader
                                            actions={
                                                <DetailActions
                                                    aiRename={{
                                                        onRun: () => {
                                                            if (aiOpen) {
                                                                cancelAiRename();
                                                            } else {
                                                                void previewAutoRename();
                                                            }
                                                        },
                                                        open: aiOpen,
                                                        panel: aiRenamePanel,
                                                        unavailableReason:
                                                            aiUnavailableReason,
                                                    }}
                                                    deleteLocal={{
                                                        available:
                                                            localDeleteAvailable,
                                                        hint: selectedRecording.sourceProvider
                                                            ? t(
                                                                  selectedRecording.upstreamDeleted
                                                                      ? "recordingDetail.shell.upstreamDeleted"
                                                                      : "recordingDetail.shell.sourceOwnsOriginal",
                                                              )
                                                            : undefined,
                                                        onRun: () =>
                                                            void deleteRecording(),
                                                    }}
                                                    menuOpen={moreOpen}
                                                    menuTriggerRef={
                                                        moreTriggerRef
                                                    }
                                                    onMenuOpenChange={(
                                                        open,
                                                    ) => {
                                                        if (open)
                                                            closeOverlays();
                                                        setMoreOpen(open);
                                                    }}
                                                    onRename={() => {
                                                        setAiOpen(false);
                                                        setTagOpen(false);
                                                        startRenamingRecording();
                                                    }}
                                                    renameTriggerRef={
                                                        renameTriggerRef
                                                    }
                                                    retranscribe={
                                                        moreActionsShowRetranscribe
                                                            ? {
                                                                  disabled:
                                                                      dashboardRetxState ===
                                                                          "queued" ||
                                                                      dashboardRetxState ===
                                                                          "running",
                                                                  onRun: () =>
                                                                      void retranscribe(),
                                                              }
                                                            : null
                                                    }
                                                />
                                            }
                                            data-panel="dashboard-detail-header"
                                            leading={detailBackButton}
                                            localBadge={
                                                localDeleteAvailable
                                                    ? {
                                                          description: t(
                                                              "recordingDetail.shell.localCopyOnly",
                                                          ),
                                                          label: t(
                                                              "recordingDetail.shell.localCopy",
                                                          ),
                                                      }
                                                    : null
                                            }
                                            title={selectedRecording.filename}
                                        />
                                    )}

                                    <RecordingPlayer
                                        isTagManagerOpen={tagOpen}
                                        onEnded={handleAudioEnded}
                                        onToggleTagManager={() => {
                                            const nextOpen = !tagOpen;
                                            closeOverlays();
                                            setTagOpen(nextOpen);
                                        }}
                                        recording={selectedRecording}
                                        status={selectedPlayerStatus}
                                        tagManagerPanel={
                                            <RecordingTagManager
                                                open={tagOpen}
                                                availableTags={availableTags}
                                                loadError={tagLoadError || null}
                                                onAvailableTagsChange={
                                                    applyDashboardTagCatalog
                                                }
                                                onClose={() =>
                                                    setTagOpen(false)
                                                }
                                                onRecordingTagsChange={
                                                    applyDashboardRecordingTags
                                                }
                                                recording={selectedRecording}
                                            />
                                        }
                                    />

                                    <TranscriptionPanel
                                        activeTab={detailTab}
                                        isCopyingLocal={
                                            copyingAction === "local-transcript"
                                        }
                                        isTranscriptLoading={
                                            isTranscriptLoading
                                        }
                                        key={selectedRecording.id}
                                        localCopyFeedback={copyFeedbackFor(
                                            "local-transcript",
                                        )}
                                        localCopyState={
                                            localTranscriptCopyState
                                        }
                                        onActiveTabChange={(value) => {
                                            setDetailTab(value);
                                            closeOverlays();
                                        }}
                                        onCopyLocal={handleCopyLocalTranscript}
                                        onRetryTranscript={async () => {
                                            await loadRecordingTranscription(
                                                selectedRecording.id,
                                            );
                                        }}
                                        onSpeakersChanged={
                                            handleSpeakersChanged
                                        }
                                        recording={selectedRecording}
                                        retranscription={{
                                            description: dashboardRetxSub,
                                            disabled:
                                                !selectedRecording.audioUrl ||
                                                dashboardRetxState ===
                                                    "queued" ||
                                                dashboardRetxState ===
                                                    "running",
                                            disabledReason: t(
                                                "recordingDetail.retx.unavailable",
                                            ),
                                            onDismiss: () =>
                                                dismissRetranscriptionOutcome(
                                                    selectedRecording.id,
                                                ),
                                            onRequest: retranscribe,
                                            onRetry: retranscribe,
                                            refreshedLabel:
                                                selectedJob?.completedAt
                                                    ? t(
                                                          "transcriptionPanel.refreshedAt",
                                                          {
                                                              time: formatTimeAgo(
                                                                  selectedJob.completedAt,
                                                                  language,
                                                                  t(
                                                                      "transcriptionPanel.refreshedJustNow",
                                                                  ),
                                                              ),
                                                          },
                                                      )
                                                    : null,
                                            state: dashboardRetxState,
                                            title: dashboardRetxTitle,
                                        }}
                                        sourceActions={
                                            detailTab === "source" ? (
                                                <>
                                                    <CopyButton
                                                        busy={
                                                            copyingAction ===
                                                            "source-transcript"
                                                        }
                                                        data-testid="source-report-copy-source-transcript"
                                                        disabled={
                                                            sourceTranscriptCopyDisabled
                                                        }
                                                        failedLabel={t(
                                                            "common.copyFailedShort",
                                                        )}
                                                        feedback={copyFeedbackFor(
                                                            "source-transcript",
                                                        )}
                                                        onClick={() =>
                                                            void handleCopySourceMaterial(
                                                                "source-transcript",
                                                            )
                                                        }
                                                        successLabel={t(
                                                            "common.copied",
                                                        )}
                                                    >
                                                        {t(
                                                            "sourceReport.copySourceTranscript",
                                                        )}
                                                    </CopyButton>
                                                    <CopyButton
                                                        busy={
                                                            copyingAction ===
                                                            "source-report"
                                                        }
                                                        data-testid="source-report-copy-source-report"
                                                        disabled={
                                                            sourceReportCopyDisabled
                                                        }
                                                        failedLabel={t(
                                                            "common.copyFailedShort",
                                                        )}
                                                        feedback={copyFeedbackFor(
                                                            "source-report",
                                                        )}
                                                        onClick={() =>
                                                            void handleCopySourceMaterial(
                                                                "source-report",
                                                            )
                                                        }
                                                        successLabel={t(
                                                            "common.copied",
                                                        )}
                                                    >
                                                        {t(
                                                            "sourceReport.copySourceReport",
                                                        )}
                                                    </CopyButton>
                                                </>
                                            ) : null
                                        }
                                        sourcePane={
                                            <SourceReportView
                                                durationLabel={formatRecordingDuration(
                                                    selectedRecording.duration,
                                                )}
                                                hasAudio={
                                                    selectedRecording.hasAudio
                                                }
                                                hidden={detailTab !== "source"}
                                                language={sourceReportLanguage}
                                                onOpenSource={
                                                    handleOpenSourceRecord
                                                }
                                                onRefresh={() =>
                                                    void loadSourceReport()
                                                }
                                                onRepull={() =>
                                                    void handleRepullSource()
                                                }
                                                onViewLog={() => {
                                                    closeOverlays();
                                                    setActivityOpen(true);
                                                }}
                                                openAvailable={Boolean(
                                                    sourceOpenUrl,
                                                )}
                                                openLabel={sourceOpenLabel(
                                                    sourceReportProvider,
                                                    language,
                                                    t,
                                                )}
                                                provider={{
                                                    key:
                                                        sourceReportProvider ??
                                                        "",
                                                    name: sourceReportProviderName,
                                                    sentenceName:
                                                        sourceReportProviderSentenceName,
                                                }}
                                                readable={sourceReportReadable}
                                                recordedAt={formatSourceReportDate(
                                                    sourceReportRecordedAt,
                                                )}
                                                repull={{
                                                    available:
                                                        sourceRepullAvailable,
                                                    disabled:
                                                        sourceRepullDisabled,
                                                    failure:
                                                        sourceRepullFailureMessage
                                                            ? {
                                                                  message:
                                                                      sourceRepullFailureMessage,
                                                                  reason: sourceRepullFailureReason,
                                                              }
                                                            : null,
                                                    loading:
                                                        sourceRepullState ===
                                                        "loading",
                                                }}
                                                segmentCount={
                                                    sourceReportSegmentCount
                                                }
                                                segments={sourceReportDisplaySegments.map(
                                                    (segment, index) => ({
                                                        id: [
                                                            selectedRecording.id,
                                                            segment.startMs,
                                                            segment.endMs,
                                                            index,
                                                        ].join(":"),
                                                        speaker:
                                                            segment.speaker ||
                                                            t(
                                                                "transcriptionPanel.fallbackSpeaker",
                                                                {
                                                                    index:
                                                                        index +
                                                                        1,
                                                                },
                                                            ),
                                                        text:
                                                            segment.text ?? "",
                                                        time:
                                                            [
                                                                formatSourceReportTimestamp(
                                                                    segment.startMs,
                                                                ),
                                                                formatSourceReportTimestamp(
                                                                    segment.endMs,
                                                                ),
                                                            ]
                                                                .filter(Boolean)
                                                                .join(" – ") ||
                                                            "--",
                                                    }),
                                                )}
                                                state={
                                                    sourceReportState ===
                                                        "loaded" &&
                                                    !sourceReportData
                                                        ? "empty"
                                                        : sourceReportVisualState
                                                }
                                                subState={sourceReportSubState}
                                                summaryAvailable={
                                                    sourceSummaryAvailable
                                                }
                                                summaryLines={
                                                    sourceSummaryLines
                                                }
                                                summaryStatus={{
                                                    label: sourceSummaryStatusLabel,
                                                    tone: sourceReportReadinessTone(
                                                        sourceSummaryStatus,
                                                    ),
                                                }}
                                                syncStatus={{
                                                    label: sourceReportSyncStatusLabel,
                                                    tone: sourceReportSyncTone(
                                                        sourceReportSyncStatus,
                                                    ),
                                                }}
                                                title={sourceReportTitle}
                                                transcriptAvailable={
                                                    sourceTranscriptAvailable
                                                }
                                                transcriptStatus={{
                                                    label: sourceTranscriptStatusLabel,
                                                    tone: sourceReportReadinessTone(
                                                        sourceTranscriptStatus,
                                                    ),
                                                }}
                                                updatedAt={formatSourceReportDate(
                                                    sourceReportUpdatedAt,
                                                )}
                                            />
                                        }
                                        transcriptError={transcriptLoadError}
                                        transcriptLanguage={
                                            selectedTranscription?.language
                                        }
                                        turns={turns}
                                    />
                                </>
                            ) : (
                                <EmptyState
                                    data-detail-empty=""
                                    data-panel="dashboard-detail-empty"
                                    description={t(
                                        "recordingDetail.emptyDescription",
                                    )}
                                    icon={<Music />}
                                    title={t("recordingDetail.emptyTitle")}
                                    variant="panel"
                                />
                            )}
                        </section>
                    </div>
                </main>
            </div>
        </div>
    );
}
