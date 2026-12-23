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
import {
    LibrarySearch,
    type LibrarySearchFilter,
} from "@/features/dashboard/components/library-search";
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
    DASHBOARD_FILTER_STATE_STORAGE_KEY,
    type DashboardFavoriteFilter,
    type DashboardFilterAction,
    type DashboardListMode,
    type DashboardTagFilter,
    DEFAULT_DASHBOARD_FILTER_STATE,
    dashboardFilterStateUrl,
    getFavoriteLabel,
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
    hasRecordingListFilter,
    type RecordingListFacets,
    type RecordingListTimelineFilter,
    reconcileRecordingSelection,
    WIDEST_LIST_FILTER,
} from "@/features/dashboard/recording-list-controller";
import {
    isRecordingListUrlCurrent,
    readRecordingListUrlState,
    recordingListUrl,
} from "@/features/dashboard/recording-list-url-state";
import {
    buildListEntries,
    buildListGroups,
    buildPagedRecordingMaps,
    buildTagFilterOptions,
    countSources,
    countTimeline,
    filterBySource,
    getRecordingListStatus,
    libraryTotal,
    type RecordingQueryResponse,
    resolveListState,
    uniqueRecordings,
    withEmptyTagOption,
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
    DASHBOARD_SOURCE_FILTER_STORAGE_KEY,
    type DashboardSourceFilter,
    getSourceRowState,
    parseDashboardSourceFilter,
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
    describeSync,
    syncSystemBannerState,
} from "@/features/dashboard/sync-status";
import {
    areTranscriptionsEqual,
    hasTranscriptContent,
    localTranscriptCopyStateOf,
    localTranscriptTextOf,
    mergeTranscriptionData,
    reconcileTranscriptionMaps,
    type TranscriptionData,
    type TranscriptionJobData,
    type TranscriptionPollTranscriptData,
    transcriptTurns,
} from "@/features/dashboard/transcript-data";
import { useActivityDismissals } from "@/features/dashboard/use-activity-dismissals";
import { useDashboardDataSources } from "@/features/dashboard/use-dashboard-data-sources";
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
import { useAutoSync } from "@/hooks/use-auto-sync";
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
import { writeBrowserClipboardText } from "@/lib/platform/clipboard";
import { hasBrowserWindow } from "@/lib/platform/runtime";
import {
    applyRecordingTagCatalog,
    type RecordingTag,
} from "@/lib/recording-tags";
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
type DashboardCopyAction =
    | "local-transcript"
    | "source-transcript"
    | "source-report"
    | null;
type DashboardCopyFeedback = {
    action: Exclude<DashboardCopyAction, null>;
    state: "ok" | "err";
} | null;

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
    const [timelineFilter, setTimelineFilter] =
        useState<RecordingListTimelineFilter>("all");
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
    const [activityOpen, setActivityOpen] = useState(false);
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
    const playbackLevels = usePlaybackLevels();
    const syncFinishedAt = workerStatus?.lastFinishedAt?.getTime() ?? null;
    const {
        dataSources,
        isLoading: dataSourcesLoading,
        load: loadDataSources,
        loadFailed: dataSourcesFailed,
    } = useDashboardDataSources(workerStatus ? syncFinishedAt : undefined);
    const dataSourcesError = dataSourcesFailed
        ? t("recordingDetail.dataSourcesLoadFailed")
        : "";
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

    const sourceCounts = useMemo(
        () => countSources(recordingFacets, liveRecordings),
        [liveRecordings, recordingFacets],
    );
    const libraryRecordingTotal = libraryTotal(recordingFacets, liveRecordings);
    const filteredRecordings = useMemo(
        () => filterBySource(liveRecordings, source),
        [liveRecordings, source],
    );
    const timelineCounts = useMemo(
        () => countTimeline(filteredRecordings, recordingFacets),
        [filteredRecordings, recordingFacets],
    );
    const listedTagFilterOptions = useMemo(
        () =>
            buildTagFilterOptions({
                facets: recordingFacets,
                recordings: filteredRecordings,
                selectedTagFilter,
                language,
                t,
            }),
        [filteredRecordings, language, recordingFacets, selectedTagFilter, t],
    );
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
    const tagFilterOptions = useMemo(
        () =>
            withEmptyTagOption(
                listedTagFilterOptions,
                selectedTagFilter,
                selectedTagEmptyLabel,
            ),
        [listedTagFilterOptions, selectedTagEmptyLabel, selectedTagFilter],
    );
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
    const listEntries = useMemo(
        () =>
            buildListEntries(
                filteredRecordings,
                listMode,
                selectedTagFilter,
                t,
            ),
        [filteredRecordings, listMode, selectedTagFilter, t],
    );
    const listState = resolveListState({
        loading: !displaySettingsLoaded || recordingListLoading,
        failed: recordingListError,
        entryCount: listEntries.length,
        hasExternalFilter:
            source !== "all" ||
            librarySearchFilter !== null ||
            favorite === "transcribed",
        hasSelectedTagFilter:
            listMode === "tags" && selectedTagFilter !== "all",
        hasTimelineFilter: listMode === "timeline" && timelineFilter !== "all",
        hasTagFavorite: favorite === "tags",
        pageRecordingCount: liveRecordings.length,
    });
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
    const recordingListGroups = useMemo(
        () =>
            buildListGroups(
                pagedListEntries,
                liveTranscriptions,
                liveJobs,
                language,
                t,
            ),
        [pagedListEntries, language, liveJobs, liveTranscriptions, t],
    );

    const listEligibleRecordings = useMemo(
        () => uniqueRecordings(listEntries),
        [listEntries],
    );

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
    const hasSourceNarrowingFilter =
        favorite !== "all" ||
        librarySearchFilter !== null ||
        (listMode === "tags" && selectedTagFilter !== "all") ||
        (listMode === "timeline" && timelineFilter !== "all");
    const sync = describeSync({
        t,
        language,
        isAutoSyncing,
        autoSyncEnabled,
        lastSyncTime,
        nextSyncTime,
        lastSyncResult,
        workerStatus,
    });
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
                settled: !recordingListLoading && !recordingListError,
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
    const stackState = sourceFilterStackState(source, selectedSourceRow);
    const stackMessage = sourceFilterStackMessage(selectedSourceRow, t);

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
    // The notices cover every recording; the list shows its own page.
    const activity = useTranscriptionActivity({
        lastSyncResult,
        liveJobs: liveJobs as ReadonlyMap<string, PublicTranscriptionJob>,
        liveRecordings,
        onListBehind: reloadRecordingListQuietly,
        resolvedRecordingIds: resolvedTranscriptionIds,
        syncFinishedAt: workerStatus ? syncFinishedAt : undefined,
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
    }, [syncFinishedAt, restoreDismissedActivity]);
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
                    ? sourceView.transcriptCopyText
                    : sourceView.copyText;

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
        [
            showCopyFeedback,
            sourceView.copyText,
            sourceView.transcriptCopyText,
            t,
        ],
    );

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
        if (!drawerOpen) return;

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
    }, [drawerOpen]);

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
        if (sync.busy) return;
        setActivitySyncActionState("busy");
        const syncSucceeded = await manualSync();

        if (syncSucceeded) {
            await Promise.all([refreshStatus(), loadDataSources()]);
            refreshBrowserRoute(router);
            setActivitySyncActionState("done");
            return;
        }

        void loadDataSources();
        setActivitySyncActionState("error");
    }, [loadDataSources, manualSync, refreshStatus, router, sync.busy]);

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
        activity.forget(deletedId);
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
                  onAction: () => {
                      selectFavorite(WIDEST_LIST_FILTER.favorite);
                      applyListMode(WIDEST_LIST_FILTER.listMode);
                      setLibrarySearchFilter(WIDEST_LIST_FILTER.libraryFilter);
                      setTimelineFilter(WIDEST_LIST_FILTER.timeline);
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
                    syncActionState={activitySyncActionState}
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
                                      : autoSyncEnabled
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
                            <PanelScroll data-list="dashboard-recording-list-scroll">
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
