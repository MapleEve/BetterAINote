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
import { SourceRow } from "@/components/business/source-row";
import { SyncPill } from "@/components/business/sync-pill";
import { Breadcrumbs, Topbar } from "@/components/business/topbar";
import {
    TitlebarAvatarButton,
    WindowTitlebar,
} from "@/components/business/window-titlebar";
import { RefreshGlyph, TagGlyph } from "@/components/icons/glyphs";
import { useLanguage } from "@/components/language-provider";
import { useConfirmDialog } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { IconButton } from "@/components/ui/icon-button";
import { Panel, PanelHeader, PanelScroll } from "@/components/ui/panel";
import { Scrim } from "@/components/ui/scrim";
import { ActivityCenter } from "@/features/dashboard/components/activity-center";
import {
    type ActivityActionState,
    type ActivityItem,
    buildActivityItems,
    countPendingActivityItems,
    failedActivitySources,
    getActivityPanelState,
    hasActivityProblem,
    isActivityWorkerDown,
    sourceSyncFailedActivityId,
} from "@/features/dashboard/components/activity-items";
import { DetailActions } from "@/features/dashboard/components/detail-actions";
import { LibrarySearch } from "@/features/dashboard/components/library-search";
import {
    RecordingList,
    RecordingListControls,
    RecordingListPagination,
} from "@/features/dashboard/components/recording-list";
import {
    type RecordingListEmptyKind,
    RecordingListState,
} from "@/features/dashboard/components/recording-list-state";
import { SourceReportView } from "@/features/dashboard/components/source-report-view";
import { SystemBanner } from "@/features/dashboard/components/system-banner";
import { TranscriptionPanel } from "@/features/dashboard/components/transcription-panel";
import {
    type DashboardFavoriteFilter,
    getFavoriteLabel,
} from "@/features/dashboard/filter-state";
import {
    getRecordingListStatus,
    type RecordingQueryResponse,
} from "@/features/dashboard/recording-list-view";
import { readResponseError } from "@/features/dashboard/response-error";
import {
    DISMISSED_TRANSCRIPTION_RUNS_STORAGE_KEY,
    type DismissedTranscriptionRuns,
    dismissTranscriptionRun,
    isTranscriptionRunDismissed,
    parseDismissedTranscriptionRuns,
} from "@/features/dashboard/retranscription-dismissals";
import { useReplacedTranscript } from "@/features/dashboard/retranscription-runs";
import {
    dropRetxProgress,
    getRetxStateFromActiveJob,
    type RetxState,
    resolveRetxState,
} from "@/features/dashboard/retranscription-state";
import {
    buildSourceRows,
    getSourceRowState,
    providerLabel,
    sourceActionKind,
    sourceFilterStackMessage,
    sourceFilterStackState,
    sourceNeedsSettings,
    sourceRowDisabled,
} from "@/features/dashboard/source-filter-state";
import {
    buildSourceReportView,
    type SourceReportData,
    type SourceReportSnapshot,
} from "@/features/dashboard/source-report-data";
import {
    areTranscriptionsEqual,
    localTranscriptCopyStateOf,
    localTranscriptTextOf,
    mergeTranscriptionData,
    type TranscriptionData,
    type TranscriptionJobData,
    transcriptTurns,
} from "@/features/dashboard/transcript-data";
import { useActivityDismissals } from "@/features/dashboard/use-activity-dismissals";
import { useActivityFocus } from "@/features/dashboard/use-activity-focus";
import { useCopyActions } from "@/features/dashboard/use-copy-actions";
import { useDashboardSync } from "@/features/dashboard/use-dashboard-sync";
import { useDetailSheet } from "@/features/dashboard/use-detail-sheet";
import { useListReload } from "@/features/dashboard/use-list-reload";
import { useRecordingList } from "@/features/dashboard/use-recording-list";
import { useSidebarLayout } from "@/features/dashboard/use-sidebar-layout";
import { useTranscriptContent } from "@/features/dashboard/use-transcript-content";
import { useTranscriptionActivity } from "@/features/dashboard/use-transcription-activity";
import {
    type AiRenameState,
    aiRenameApplyStep,
    aiRenameButtonStep,
    aiRenameFailureFromResponse,
    isSameAiRenameSession,
    nextTitleGenerationConfigured,
} from "@/features/recordings/ai-rename-flow";
import { AiRenamePreview } from "@/features/recordings/components/ai-rename-preview";
import { RecordingPlayer } from "@/features/recordings/components/recording-player";
import { RecordingTagManager } from "@/features/recordings/components/recording-tag-manager";
import { useDeleteLocalRecording } from "@/features/recordings/use-delete-local-recording";
import { SettingsDialog } from "@/features/settings/components/settings-dialog";
import { useDisplaySettingsStore } from "@/features/settings/display-settings-store";
import { usePlaybackSettingsStore } from "@/features/settings/playback-settings-store";
import { useSourceRepull } from "@/features/source-report/use-source-repull";
import { usePlaybackLevels } from "@/hooks/use-recording-playback";
import { formatRecordingDuration, formatTimeAgo } from "@/lib/format-date";
import {
    refreshBrowserRoute,
    useBrowserRouteController,
} from "@/lib/platform/browser-router";
import {
    readBrowserStorage,
    writeBrowserStorage,
} from "@/lib/platform/browser-shell";
import type { RecordingTag } from "@/lib/recording-tags";
import {
    getRetranscriptionBannerCopy,
    isActiveTranscriptionJob,
} from "@/lib/transcription/job-display";
import {
    arePublicTranscriptionJobsEqual,
    type PublicTranscriptionJob,
} from "@/lib/transcription/job-state";
import { cn } from "@/lib/utils";
import {
    pollRecordingTranscription,
    queueRecordingTranscription,
} from "@/services/transcription";
import type { Recording } from "@/types/recording";
import type { CanonicalSettingsSection } from "@/types/settings";

type DetailTab = "transcript" | "speakers" | "source";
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

const SETTINGS_DATA_SOURCE_PROVIDER_STORAGE_KEY =
    "settings-data-source-provider";
const FAVORITES: {
    value: DashboardFavoriteFilter;
    icon: ComponentType<{ "aria-hidden": "true" }>;
}[] = [
    { value: "all", icon: Mic },
    { value: "transcribed", icon: MessageSquare },
    { value: "tags", icon: TagGlyph },
];
function getUserDisplayName(user: WorkstationProps["user"]) {
    return user?.name?.trim() || user?.email?.split("@")[0] || "BetterAINote";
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
    const {
        collapsed,
        sidebarCollapsed,
        drawerOpen,
        setDrawerOpen,
        sourceDrawerRef,
        drawerTriggerRef,
        toggleCollapsed,
    } = useSidebarLayout();
    const [searchOpen, setSearchOpen] = useState(false);
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [detailTab, setDetailTab] = useState<DetailTab>("transcript");
    const [editingTitle, setEditingTitle] = useState(false);
    const [draftTitle, setDraftTitle] = useState(recordings[0]?.filename ?? "");
    const [renaming, setRenaming] = useState(false);
    const [renameError, setRenameError] = useState<string | null>(null);
    const [moreOpen, setMoreOpen] = useState(false);
    const [tagOpen, setTagOpen] = useState(false);
    const [availableTags, setAvailableTags] = useState<RecordingTag[]>([]);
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
    const [sourceReport, setSourceReport] = useState<SourceReportSnapshot>({
        recordingId: recordings[0]?.id ?? null,
        state: "idle",
        data: null,
        error: "",
    });
    const {
        activityOpen,
        setActivityOpen,
        toggleActivity,
        closeActivityOverlay,
        activityTriggerRef,
        settingsTriggerRef,
        activityOverlayRef,
        activityPanelRef,
    } = useActivityFocus();
    const [activityItemActionStates, setActivityItemActionStates] = useState<
        ReadonlyMap<string, ActivityActionState>
    >(() => new Map());
    // Recordings whose transcription finished while this page was open; they
    // surface as "transcription-resolved" Activity Center items.
    const [resolvedTranscriptionIds, setResolvedTranscriptionIds] = useState<
        ReadonlySet<string>
    >(() => new Set());
    const renameTriggerRef = useRef<HTMLButtonElement | null>(null);
    const moreTriggerRef = useRef<HTMLButtonElement | null>(null);
    const sourceReportRequestRef = useRef<{
        controller: AbortController;
        id: number;
        recordingId: string;
    } | null>(null);
    const sourceReportRequestIdRef = useRef(0);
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

    useEffect(() => {
        setDismissedTranscriptionRuns(
            parseDismissedTranscriptionRuns(
                readBrowserStorage(DISMISSED_TRANSCRIPTION_RUNS_STORAGE_KEY),
            ),
        );
    }, []);

    const reload = useListReload();
    const sync = useDashboardSync({
        onListChanged: reload.reloadQuietly,
        router,
        language,
        t,
    });
    const {
        dataSources,
        dataSourcesLoading,
        isAutoSyncing,
        lastSyncResult,
        workerStatus,
        runManualSync,
    } = sync;
    const playbackLevels = usePlaybackLevels();
    const dataSourcesError = sync.dataSourcesFailed
        ? t("recordingDetail.dataSourcesLoadFailed")
        : "";

    const list = useRecordingList({
        recordings,
        transcriptions,
        transcriptionJobs,
        pagination,
        displaySettingsLoaded,
        displaySettings,
        reload,
        language,
        t,
    });
    const {
        hydrated,
        detailOpen,
        selectedRecording,
        selectedRecordingId,
        liveRecordings,
        liveTranscriptions,
        setLiveTranscriptions,
        liveJobs,
        setLiveJobs,
        filteredRecordings,
        listEligibleRecordings,
        sourceCounts,
    } = list;
    const {
        favorite,
        listMode,
        selectedTagFilter,
        source,
        timelineFilter,
        librarySearchFilter,
        tagFilterOpen,
        tagFilterRef,
        selectFavorite,
        selectSource,
        selectTagFilter,
        setTimelineFilter,
        setLibrarySearchFilter,
        setTagFilterOpen,
        applyListMode,
        applyLibrarySearchFilter,
        widenListFilters,
        clearRecordingListFilters,
    } = list.filters;
    const {
        detailPanelRef,
        detailBackRef,
        setRecordingRow,
        focusRecordingRow,
    } = useDetailSheet(detailOpen);
    const hasSourceNarrowingFilter =
        favorite !== "all" ||
        librarySearchFilter !== null ||
        (listMode === "tags" && selectedTagFilter !== "all") ||
        (listMode === "timeline" && timelineFilter !== "all");
    const sourceRows = useMemo(
        () =>
            buildSourceRows({
                dataSources,
                dataSourcesLoading,
                sourceCounts,
                source,
                isAutoSyncing,
                hasSyncError: sync.hasError,
                currentResultCount: filteredRecordings.length,
                hasNarrowingFilter: hasSourceNarrowingFilter,
                settled: !list.loading && !list.failed,
                language,
                t,
            }),
        [
            dataSourcesLoading,
            dataSources,
            filteredRecordings.length,
            sync.hasError,
            hasSourceNarrowingFilter,
            isAutoSyncing,
            language,
            list.failed,
            list.loading,
            source,
            sourceCounts,
            t,
        ],
    );
    const selectedSourceRow = useMemo(
        () => sourceRows.find((row) => row.key === source) ?? null,
        [source, sourceRows],
    );
    const stackState = sourceFilterStackState(source, selectedSourceRow);
    const stackMessage = sourceFilterStackMessage(selectedSourceRow, t);

    const replacesTranscript = useReplacedTranscript(
        liveJobs,
        liveTranscriptions,
        isActiveTranscriptionJob,
    );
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
    const dashboardRetxState = resolveRetxState({
        explicit: selectedExplicitRetxState,
        hasRecording: Boolean(selectedRecording),
        hasAudio: selectedRecordingHasAudio,
        job: selectedJob,
        dismissed: retxDismissed,
    });
    const hasTranscriptNow = Boolean(selectedTranscription?.hasTranscript);
    const dashboardRetxCopy = getRetranscriptionBannerCopy(t, {
        failureReason:
            selectedExplicitRetxState === "submit-failed"
                ? "not-submitted"
                : selectedJob?.failureReason,
        // A first run saves its transcript before it reports success, so a
        // run goes by what there was when it started. A run first seen just
        // now is not noted yet; what there is now is what will be noted.
        hasTranscript:
            selectedRecording &&
            (dashboardRetxState === "running" ||
                dashboardRetxState === "completed")
                ? replacesTranscript(
                      selectedRecording.id,
                      selectedJob,
                      dashboardRetxState === "running" && hasTranscriptNow,
                  )
                : hasTranscriptNow,
        job: selectedJob,
        state: dashboardRetxState,
    });
    const turns = useMemo(
        () => transcriptTurns(selectedTranscription),
        [selectedTranscription],
    );
    const localTranscriptText = localTranscriptTextOf(
        selectedTranscription,
        turns,
    );
    const {
        isTranscriptLoading,
        transcriptLoadError,
        loadRecordingTranscription,
        handleSpeakersChanged,
    } = useTranscriptContent({
        recordingId: selectedRecordingId,
        transcription: selectedTranscription,
        setTranscriptions: setLiveTranscriptions,
        t,
    });
    const activeTranscriptionRecordingIdsKey = Array.from(liveJobs)
        .filter(([, job]) => isActiveTranscriptionJob(job))
        .map(([recordingId]) => recordingId)
        .sort()
        .join("\n");
    const sourceReportState =
        sourceReport.recordingId === selectedRecordingId
            ? sourceReport.state
            : "idle";
    const sourceReportData =
        sourceReport.recordingId === selectedRecordingId
            ? sourceReport.data
            : null;
    const sourceView = buildSourceReportView({
        state: sourceReportState,
        data: sourceReportData,
        recording: selectedRecording,
        language,
        t,
    });
    const localTranscriptCopyState = localTranscriptCopyStateOf({
        loading: isTranscriptLoading,
        error: transcriptLoadError,
        text: localTranscriptText,
    });
    const {
        copyFeedbackFor,
        copyingAction,
        copyLocalTranscript,
        copySourceMaterial,
    } = useCopyActions({
        recording: selectedRecording,
        initialRecordingId: recordings[0]?.id ?? null,
        localTranscriptText,
        sourceTranscriptText: sourceView.transcriptCopyText,
        sourceReportText: sourceView.copyText,
        t,
    });
    const sourceRepullDisabled =
        sourceRepullState === "loading" ||
        sync.busy ||
        !sourceView.repullAvailable;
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
    const availableTagsRef = useRef(availableTags);
    availableTagsRef.current = availableTags;
    const applyDashboardTagCatalog = useCallback(
        (catalog: RecordingTag[]) => {
            const removedTag = availableTagsRef.current.some(
                (tag) => !catalog.some((next) => next.id === tag.id),
            );
            availableTagsRef.current = catalog;
            setAvailableTags(catalog);
            list.applyTagCatalog(catalog, removedTag);
        },
        [list.applyTagCatalog],
    );
    // The notices cover every recording; the list shows its own page.
    const activity = useTranscriptionActivity({
        lastSyncResult,
        liveJobs: liveJobs as ReadonlyMap<string, PublicTranscriptionJob>,
        liveRecordings,
        onListBehind: reload.reloadQuietly,
        resolvedRecordingIds: resolvedTranscriptionIds,
        syncFinishedAt: sync.syncFinishedAt,
    });
    const activityItems = useMemo(
        () =>
            buildActivityItems({
                failedSources: failedActivitySources(dataSources, language),
                isAutoSyncing,
                lastSyncResult,
                workerStatus,
                liveJobs: activity.jobs,
                resolvedRecordingIds: activity.resolvedRecordingIds,
                recordingNameById: activity.recordingNameById,
                t,
            }),
        [
            dataSources,
            isAutoSyncing,
            language,
            lastSyncResult,
            activity.jobs,
            activity.recordingNameById,
            activity.resolvedRecordingIds,
            t,
            workerStatus,
        ],
    );
    const activityIsSyncing = Boolean(
        isAutoSyncing ||
            workerStatus?.isRunning ||
            workerStatus?.manualTriggerRequestedAt,
    );
    const {
        dismissActivityItem,
        dismissedActivityIds,
        restoreDismissedActivity,
    } = useActivityDismissals({
        isSyncing: activityIsSyncing,
        jobs: activity.jobs,
        workerHealthy: workerStatus?.healthy === true,
    });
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
    // Dismissing a sync outcome covers that outcome only, so each new result
    // notifies again. Results are compared by identity and finish time because
    // a short background sync can fall between two status polls.
    // biome-ignore lint/correctness/useExhaustiveDependencies: a new result is the trigger
    useEffect(() => {
        restoreDismissedActivity(["source-sync-error", "source-sync-success"]);
    }, [lastSyncResult, restoreDismissedActivity]);
    // biome-ignore lint/correctness/useExhaustiveDependencies: a finished sync is the trigger
    useEffect(() => {
        restoreDismissedActivity([
            "source-sync-summary",
            ...SOURCE_PROVIDER_MARKS.map(({ key }) =>
                sourceSyncFailedActivityId(key),
            ),
        ]);
    }, [sync.lastFinishedAt, restoreDismissedActivity]);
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

    const handleOpenSourceRecord = useCallback(() => {
        if (!sourceView.openUrl) {
            toast.error(t("sourceReport.openSourceUnavailable"));
            return;
        }

        window.open(sourceView.openUrl, "_blank", "noopener,noreferrer");
    }, [sourceView.openUrl, t]);

    const handleRepullSource = useCallback(async () => {
        if (!selectedRecordingId || sourceRepullDisabled) {
            if (!sourceView.repullAvailable) {
                toast.error(t("sourceReport.repullUnavailable"));
            }
            return;
        }

        await runSourceRepull();
    }, [
        runSourceRepull,
        selectedRecordingId,
        sourceView.repullAvailable,
        sourceRepullDisabled,
        t,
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
                // Nothing follows the run any more, for example after the list
                // moved on: its last progress must not stay on the recording.
                setRetxStates((current) =>
                    dropRetxProgress(current, recordingId),
                );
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
                        reload.reloadQuietly();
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
        reload.reloadQuietly,
        setRecordingRetxState,
        t,
        setLiveJobs,
        setLiveTranscriptions,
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
        aiRequestIdRef.current += 1;
        setAiOpen(false);
        setAiState("loading");
        setAiPreviewTitle("");
        setAiError("");
        setAiApplying(false);
    }, [selectedRecording]);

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
    }, [closeActivityOverlay, setDrawerOpen, settingsOpen, setTagFilterOpen]);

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

    function closeRecordingDetail({ restoreFocus = true } = {}) {
        const closingId = list.hideDetail();
        if (restoreFocus && closingId) focusRecordingRow(closingId);
    }

    function selectRecording(recordingId: string) {
        if (!list.showRecording(recordingId)) return;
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

    function openSearchResultRecording(recordingId: string) {
        selectRecording(recordingId);
        // The result can sit on another page: load the page that contains it.
        list.locateRecording(recordingId);
    }

    function openActivityItem(item: ActivityItem) {
        if (!item.recordingId) return;
        if (item.dismissOnOpen) {
            dismissActivityItem(item);
        }
        const listed = listEligibleRecordings.some(
            (recording) => recording.id === item.recordingId,
        );
        // One on another page is located the way a search result is.
        if (listed) selectRecording(item.recordingId);
        else openSearchResultRecording(item.recordingId);
        setActivityOpen(false);
    }

    async function retryActivityTranscription(
        item: ActivityItem,
        recordingId: string,
    ) {
        if (!activity.canRetranscribe(recordingId)) {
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
            list.retitleRecording(selectedRecording.id, filename);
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
            list.retitleRecording(recordingId, filename);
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
        activity.forget(deletedId);
        list.removeRecording(deletedId);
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
                reload.reloadQuietly();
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

    function closeAiRename() {
        aiRequestIdRef.current += 1;
        setAiOpen(false);
        setAiApplying(false);
    }

    function pressAiRename() {
        const step = aiRenameButtonStep({ applying: aiApplying, open: aiOpen });
        if (step === "close") closeAiRename();
        if (step === "generate") void previewAutoRename();
    }

    const aiRenamePanel = selectedRecording ? (
        <AiRenamePreview
            applying={aiApplying}
            failure={aiError}
            onApply={() => void applyAiRename()}
            onClose={closeAiRename}
            onRegenerate={() => void previewAutoRename()}
            open={aiOpen}
            originalTitle={selectedRecording.filename}
            state={aiState}
            suggestion={aiPreviewTitle}
        />
    ) : null;
    const listMessageAction: Record<RecordingListEmptyKind, () => void> = {
        empty: () => openSettings("data-sources"),
        error: () => list.reload(),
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
    const sourceNotice: FilterStackNotice | null = !stackMessage
        ? null
        : stackState === "sync-error"
          ? {
                actionLabel: t("sourceFilterStack.retrySync"),
                control: "source-filter-retry-sync",
                kind: "sync-error",
                message: stackMessage,
                onAction: () => void runManualSync(),
            }
          : stackState === "no-results"
            ? {
                  actionLabel: t("sourceFilterStack.widenFilter"),
                  control: "source-filter-widen",
                  kind: "no-results",
                  message: stackMessage,
                  onAction: widenListFilters,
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
                  kind: stackState === "expired" ? "expired" : "needs-setup",
                  message: stackMessage,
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
            data-source-filter-state={stackState}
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
                    aria-busy={sync.busy}
                    aria-label={t("recordingDetail.shell.sync")}
                    data-control="dashboard-titlebar-sync"
                    disabled={sync.busy}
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
                    onDismissItem={dismissActivityItem}
                    onItemAction={(item) => void runActivityAction(item)}
                    onClose={(restoreFocus) =>
                        closeActivityOverlay({ restoreFocus })
                    }
                    onOpenItem={openActivityItem}
                    onSync={() => void runManualSync()}
                    onToggle={() => {
                        setSearchOpen(false);
                        setMoreOpen(false);
                        setTagOpen(false);
                        setAiOpen(false);
                        toggleActivity();
                    }}
                    open={activityOpen}
                    panelRef={activityPanelRef}
                    panelState={getActivityPanelState(
                        visibleActivityItems,
                        sync.buttonState,
                        isActivityWorkerDown(activityItems),
                    )}
                    pendingCount={activityBadgeCount}
                    status={{
                        line: sync.pillTitle,
                        state: sync.buttonState,
                        sub:
                            sync.buttonState === "error"
                                ? sync.errorText
                                : sync.pillDetail,
                    }}
                    syncActionState={sync.actionState}
                    syncBusy={sync.busy}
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
                />
            </WindowTitlebar>

            <div
                className={cn(
                    "grid min-h-0 flex-1 transition-[grid-template-columns] duration-320 ease-(--ease-out) motion-reduce:transition-none max-[861px]:grid-cols-[minmax(0,1fr)]",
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
                            busy={sync.busy}
                            collapsed={sidebarCollapsed}
                            detail={sync.pillDetail}
                            onSync={() => void runManualSync()}
                            state={
                                sync.busy
                                    ? "syncing"
                                    : sync.buttonState === "error"
                                      ? "error"
                                      : sync.autoSyncEnabled
                                        ? "ok"
                                        : "paused"
                            }
                            title={sync.pillTitle}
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
                                count={list.facets?.favorites?.[value]}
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
                            onClick={toggleCollapsed}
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
                            label={t("recordingDetail.shell.breadcrumbs")}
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
                            data-current-page={String(list.currentPage)}
                            data-list-mode={listMode}
                            data-list-state={list.state}
                            data-surface="dashboard-recording-list"
                            data-total-pages={String(list.totalPages)}
                            data-visible-count={String(
                                filteredRecordings.length,
                            )}
                            variant="list"
                        >
                            <PanelHeader>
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
                                        data-state={stackState}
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
                                            total: list.libraryTotal,
                                            visible: list.total,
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
                                    tagFilterOptions={list.tagFilterOptions}
                                    tagFilterRef={tagFilterRef}
                                    timelineCounts={list.timelineCounts}
                                    timelineFilter={timelineFilter}
                                    visibleCount={filteredRecordings.length}
                                />
                            </PanelHeader>
                            <PanelScroll data-list="dashboard-recording-list-scroll">
                                {list.state === "loading" ? (
                                    <RecordingListSkeleton />
                                ) : list.state === "ready" ? (
                                    <RecordingList
                                        dateTimeFormat={
                                            displaySettings.dateTimeFormat
                                        }
                                        groups={list.groups}
                                        language={language}
                                        onRowRef={setRecordingRow}
                                        onSelect={selectRecording}
                                        selectedId={selectedRecordingId}
                                    />
                                ) : (
                                    <RecordingListState
                                        kind={list.state}
                                        onAction={listMessageAction[list.state]}
                                    />
                                )}
                                {list.state === "ready" &&
                                list.totalPages > 1 ? (
                                    <RecordingListPagination
                                        currentPage={list.currentPage}
                                        language={language}
                                        loaded={list.loadedCount}
                                        onNext={() =>
                                            list.showPage(list.currentPage + 1)
                                        }
                                        onPrevious={() =>
                                            list.showPage(list.currentPage - 1)
                                        }
                                        total={list.total}
                                        totalPages={list.totalPages}
                                    />
                                ) : null}
                            </PanelScroll>
                        </Panel>

                        <Scrim
                            aria-label={t("recordingDetail.shell.closeDetail")}
                            className="pointer-events-none z-(--z-sheet-scrim) hidden max-[861px]:group-data-[detail-state=open]/dashboard-workstation:pointer-events-auto max-[861px]:group-data-[detail-state=open]/dashboard-workstation:block"
                            data-control="dashboard-detail-scrim"
                            onClick={() => closeRecordingDetail()}
                        />
                        <section
                            className="flex min-h-0 min-w-0 flex-col gap-(--workspace-gap) max-[861px]:fixed max-[861px]:inset-2 max-[861px]:z-(--z-sheet) max-[861px]:hidden max-[861px]:overflow-y-auto max-[861px]:p-4 max-[861px]:group-data-[detail-state=open]/dashboard-workstation:flex"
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
                                                        onRun: pressAiRename,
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
                                        levels={playbackLevels}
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
                                                    list.applyRecordingTags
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
                                        onCopyLocal={copyLocalTranscript}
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
                                            description:
                                                dashboardRetxCopy.description,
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
                                            title: dashboardRetxCopy.title,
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
                                                            copyingAction ===
                                                                "source-transcript" ||
                                                            sourceView.transcriptCopyState !==
                                                                "ready"
                                                        }
                                                        failedLabel={t(
                                                            "common.copyFailedShort",
                                                        )}
                                                        feedback={copyFeedbackFor(
                                                            "source-transcript",
                                                        )}
                                                        onClick={() =>
                                                            void copySourceMaterial(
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
                                                            copyingAction ===
                                                                "source-report" ||
                                                            sourceView.copyState !==
                                                                "ready"
                                                        }
                                                        failedLabel={t(
                                                            "common.copyFailedShort",
                                                        )}
                                                        feedback={copyFeedbackFor(
                                                            "source-report",
                                                        )}
                                                        onClick={() =>
                                                            void copySourceMaterial(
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
                                                language={
                                                    sourceView.metadata.language
                                                }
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
                                                    sourceView.openUrl,
                                                )}
                                                openLabel={sourceView.openLabel}
                                                provider={sourceView.provider}
                                                readable={
                                                    sourceView.metadata.readable
                                                }
                                                recordedAt={
                                                    sourceView.metadata
                                                        .recordedAt
                                                }
                                                repull={{
                                                    available:
                                                        sourceView.repullAvailable,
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
                                                    sourceView.segmentCount
                                                }
                                                segments={sourceView.segments}
                                                state={sourceView.state}
                                                subState={sourceView.subState}
                                                summaryAvailable={
                                                    sourceView.summaryAvailable
                                                }
                                                summaryLines={
                                                    sourceView.summaryLines
                                                }
                                                summaryStatus={
                                                    sourceView.summaryStatus
                                                }
                                                syncStatus={
                                                    sourceView.syncStatus
                                                }
                                                title={
                                                    sourceView.metadata.title
                                                }
                                                transcriptAvailable={
                                                    sourceView.transcriptAvailable
                                                }
                                                transcriptStatus={
                                                    sourceView.transcriptStatus
                                                }
                                                updatedAt={
                                                    sourceView.metadata
                                                        .updatedAt
                                                }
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
