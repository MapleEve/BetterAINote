"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useLanguage } from "@/components/language-provider";
import { useConfirmDialog } from "@/components/ui/confirm-dialog";
import { activityActions } from "@/features/dashboard/activity-actions";
import { DashboardSidebar } from "@/features/dashboard/components/dashboard-sidebar";
import { DashboardTitlebar } from "@/features/dashboard/components/dashboard-titlebar";
import { DashboardTopbar } from "@/features/dashboard/components/dashboard-topbar";
import { RecordingDetailPane } from "@/features/dashboard/components/recording-detail-pane";
import { RecordingListPane } from "@/features/dashboard/components/recording-list-pane";
import type { RecordingListEmptyKind } from "@/features/dashboard/components/recording-list-state";
import { SystemBanner } from "@/features/dashboard/components/system-banner";
import { getFavoriteLabel } from "@/features/dashboard/filter-state";
import {
    getRecordingListStatus,
    type RecordingQueryResponse,
    recordingAfter,
} from "@/features/dashboard/recording-list-view";
import { isRetxActive } from "@/features/dashboard/retranscription-state";
import { providerLabel } from "@/features/dashboard/source-filter-state";
import {
    localTranscriptCopyStateOf,
    localTranscriptTextOf,
    type TranscriptionData,
    type TranscriptionJobData,
    transcriptTurns,
} from "@/features/dashboard/transcript-data";
import { useActivityFocus } from "@/features/dashboard/use-activity-focus";
import { useActivityNotices } from "@/features/dashboard/use-activity-notices";
import { useAiRename } from "@/features/dashboard/use-ai-rename";
import { useCopyActions } from "@/features/dashboard/use-copy-actions";
import {
    overlayActions,
    useDashboardOverlays,
} from "@/features/dashboard/use-dashboard-overlays";
import { useDashboardSync } from "@/features/dashboard/use-dashboard-sync";
import { useDetailSheet } from "@/features/dashboard/use-detail-sheet";
import { useListReload } from "@/features/dashboard/use-list-reload";
import { useRecordingList } from "@/features/dashboard/use-recording-list";
import { useRecordingTags } from "@/features/dashboard/use-recording-tags";
import { useRenameTitle } from "@/features/dashboard/use-rename-title";
import { useSidebarLayout } from "@/features/dashboard/use-sidebar-layout";
import { useSourceReport } from "@/features/dashboard/use-source-report";
import { useSourceRows } from "@/features/dashboard/use-source-rows";
import { useTranscriptContent } from "@/features/dashboard/use-transcript-content";
import { useTranscriptionJobs } from "@/features/dashboard/use-transcription-jobs";
import { useDeleteLocalRecording } from "@/features/recordings/use-delete-local-recording";
import { useDisplaySettingsStore } from "@/features/settings/display-settings-store";
import { usePlaybackSettingsStore } from "@/features/settings/playback-settings-store";
import { usePlaybackLevels } from "@/hooks/use-recording-playback";
import { useBrowserRouteController } from "@/lib/platform/browser-router";
import { cn } from "@/lib/utils";
import type { Recording } from "@/types/recording";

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
        closeDrawer,
        sourceDrawerRef,
        drawerTriggerRef,
        toggleCollapsed,
    } = useSidebarLayout();
    const [detailTab, setDetailTab] = useState<DetailTab>("transcript");
    const activityFocus = useActivityFocus();
    const { closeActivityOverlay, setActivityOpen } = activityFocus;
    const moreTriggerRef = useRef<HTMLButtonElement | null>(null);
    const reload = useListReload();
    const sync = useDashboardSync({
        onListChanged: reload.reloadQuietly,
        router,
        language,
        t,
    });
    const { runManualSync } = sync;
    const playbackLevels = usePlaybackLevels();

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
        liveJobs,
        filteredRecordings,
        listEligibleRecordings,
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
        selectSidebarFavorite,
        selectSource,
        selectTagFilter,
        setTimelineFilter,
        setLibrarySearchFilter,
        setTagFilterOpen,
        applyListMode,
        applyLibrarySearchFilter,
        widenListFilters,
        clearRecordingListFilters,
        hasNarrowingFilter,
    } = list.filters;
    const overlays = useDashboardOverlays({
        closeActivity: closeActivityOverlay,
        setDrawerOpen,
        setTagFilterOpen,
    });
    const {
        searchOpen,
        settingsOpen,
        setSettingsOpen,
        moreOpen,
        setMoreOpen,
        tagOpen,
        setTagOpen,
    } = overlays;
    const {
        rows: sourceRows,
        selectedRow: selectedSourceRow,
        stackState,
        stackMessage,
    } = useSourceRows({
        dataSources: sync.dataSources,
        dataSourcesLoading: sync.dataSourcesLoading,
        isAutoSyncing: sync.isAutoSyncing,
        hasSyncError: sync.hasError,
        sourceCounts: list.sourceCounts,
        currentResultCount: filteredRecordings.length,
        settled: list.settled,
        source,
        hasNarrowingFilter,
        language,
        t,
    });
    const tags = useRecordingTags({
        managerOpen: tagOpen,
        applyTagCatalog: list.applyTagCatalog,
        t,
    });
    const {
        detailPanelRef,
        detailBackRef,
        setRecordingRow,
        focusRecordingRow,
    } = useDetailSheet(detailOpen);
    const selectedTranscription = selectedRecording
        ? liveTranscriptions.get(selectedRecording.id)
        : undefined;
    const selectedSupportsSpeakers =
        selectedTranscription?.supportsSpeakers !== false;
    const activeDetailTab: DetailTab =
        !selectedSupportsSpeakers && detailTab === "speakers"
            ? "transcript"
            : detailTab;
    useEffect(() => {
        if (!selectedSupportsSpeakers && detailTab === "speakers") {
            setDetailTab("transcript");
        }
    }, [detailTab, selectedSupportsSpeakers]);
    const turns = useMemo(
        () => transcriptTurns(selectedTranscription),
        [selectedTranscription],
    );
    const retx = useTranscriptionJobs({
        recording: selectedRecording,
        transcription: selectedTranscription,
        jobs: liveJobs,
        transcriptions: liveTranscriptions,
        setJob: list.setJob,
        mergeTranscript: list.mergeTranscript,
        hydrated,
        reloadQuietly: reload.reloadQuietly,
        confirm,
        t,
    });
    const selectedPlayerStatus = selectedRecording
        ? getRecordingListStatus(
              selectedRecording,
              selectedTranscription,
              retx.job,
              t,
          )
        : null;
    const notices = useActivityNotices({
        sync,
        liveJobs,
        liveRecordings,
        onListBehind: reload.reloadQuietly,
        replacesTranscript: retx.replacesTranscript,
        resolvedRecordingIds: retx.resolvedIds,
        language,
        t,
    });
    const localTranscriptText = localTranscriptTextOf(
        selectedTranscription,
        turns,
    );
    const content = useTranscriptContent({
        recordingId: selectedRecordingId,
        transcription: selectedTranscription,
        recordReadTranscript: list.recordReadTranscript,
        t,
    });
    const sourceReport = useSourceReport({
        recording: selectedRecording,
        initialRecordingId: recordings[0]?.id ?? null,
        active: detailTab === "source",
        syncBusy: sync.busy,
        router,
        language,
        t,
    });
    const localTranscriptCopyState = localTranscriptCopyStateOf({
        loading: content.isTranscriptLoading,
        error: content.transcriptLoadError,
        text: localTranscriptText,
    });
    const copy = useCopyActions({
        recording: selectedRecording,
        initialRecordingId: recordings[0]?.id ?? null,
        localTranscriptText,
        sourceTranscriptText: sourceReport.view.transcriptCopyText,
        sourceReportText: sourceReport.view.copyText,
        t,
    });
    const localDeleteAvailable = Boolean(
        selectedRecording &&
            (!selectedRecording.sourceProvider ||
                selectedRecording.upstreamDeleted),
    );
    const rename = useRenameTitle({
        recording: selectedRecording,
        initialRecordingId: recordings[0]?.id ?? null,
        initialTitle: recordings[0]?.filename ?? "",
        onRetitled: list.retitleRecording,
        t,
    });
    const ai = useAiRename({
        recording: selectedRecording,
        initialRecordingId: recordings[0]?.id ?? null,
        hasTranscript: Boolean(selectedTranscription?.hasTranscript),
        settingsOpen,
        onRetitled: list.retitleRecording,
        onAppliedToOpen: rename.setDraft,
        t,
    });
    const chrome = overlayActions({
        overlays,
        activity: activityFocus,
        ai,
        setDrawerOpen,
        setTagFilterOpen,
    });

    function closeRecordingDetail({ restoreFocus = true } = {}) {
        const closingId = list.hideDetail();
        if (restoreFocus && closingId) focusRecordingRow(closingId);
    }

    function selectRecording(recordingId: string) {
        if (!list.showRecording(recordingId)) return;
        rename.close();
        setMoreOpen(false);
        setTagOpen(false);
        setTagFilterOpen(false);
        ai.reset();
    }

    function openSearchResultRecording(recordingId: string) {
        selectRecording(recordingId);
        // The result can sit on another page: load the page that contains it.
        list.locateRecording(recordingId);
    }

    const notice = activityActions({
        listedIds: listEligibleRecordings.map((recording) => recording.id),
        openRecording: selectRecording,
        locateRecording: openSearchResultRecording,
        dismiss: notices.panel.onDismissItem,
        closePanel: () => setActivityOpen(false),
        sync: runManualSync,
        openSourceSettings: () => chrome.openSettings("data-sources"),
        canRetranscribe: notices.canRetranscribe,
        markUnavailable: retx.markUnavailable,
        retranscribe: retx.run,
        setActionState: notices.setItemActionState,
        t,
    });

    async function deleteRecording() {
        if (!selectedRecording || !localDeleteAvailable) return;
        moreTriggerRef.current?.focus({ preventScroll: true });
        chrome.makeWayForDelete();
        if (!(await deleteLocalRecording(selectedRecording))) return;
        const deletedId = selectedRecording.id;
        notices.forget(deletedId);
        list.removeRecording(deletedId);
    }

    function handleAudioEnded() {
        if (!playbackSettings.autoPlayNext || !selectedRecording) return;
        const nextRecording = recordingAfter(
            list.displayedRecordings,
            selectedRecording.id,
        );
        if (!nextRecording) return;
        selectRecording(nextRecording.id);
    }

    const listMessageAction: Record<RecordingListEmptyKind, () => void> = {
        empty: () => chrome.openSettings("data-sources"),
        error: () => list.reload(),
        "no-match": clearRecordingListFilters,
        "tag-empty": () => {
            selectFavorite("all");
            selectTagFilter("all");
        },
        "timeline-empty": () => setTimelineFilter("all"),
    };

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
            <DashboardTitlebar
                activity={{
                    ...notices.panel,
                    ...activityFocus.panel,
                    onItemAction: (item) => void notice.run(item),
                    onOpenItem: notice.open,
                    onToggle: chrome.toggleNotices,
                }}
                search={{
                    onApplyFilter: applyLibrarySearchFilter,
                    onOpenChange: chrome.changeSearchOpen,
                    onOpenRecording: openSearchResultRecording,
                    open: searchOpen,
                }}
                settings={{
                    onOpen: () => chrome.openSettings("data-sources"),
                    onOpenChange: setSettingsOpen,
                    open: settingsOpen,
                    triggerRef: activityFocus.settingsTriggerRef,
                    userName: getUserDisplayName(user),
                }}
                sync={sync.panel}
            />

            <div
                className={cn(
                    "grid min-h-0 flex-1 transition-[grid-template-columns] duration-320 ease-(--ease-out) motion-reduce:transition-none max-[861px]:grid-cols-[minmax(0,1fr)]",
                    sidebarCollapsed
                        ? "grid-cols-[56px_minmax(0,1fr)]"
                        : "grid-cols-[var(--sidebar-w)_minmax(0,1fr)]",
                )}
            >
                <DashboardSidebar
                    drawerOpen={drawerOpen}
                    drawerRef={sourceDrawerRef}
                    onCloseDrawer={() => closeDrawer(true)}
                    favorites={{
                        counts: list.facets?.favorites ?? undefined,
                        onSelect: selectSidebarFavorite,
                        selected: favorite,
                    }}
                    sources={{
                        onOpenSettings: chrome.openSourceSettings,
                        // Every row selects, setup and re-auth included; its
                        // pill opens Settings and the filter strip clears it.
                        onSelect: (key) => {
                            selectSource(key);
                            setDrawerOpen(false);
                        },
                        loadFailed: sync.dataSourcesFailed,
                        rows: sourceRows,
                    }}
                    folded={sidebarCollapsed}
                    sync={sync.pill}
                />

                <main
                    className="flex min-h-0 min-w-0 flex-col"
                    data-panel="dashboard-main"
                >
                    <DashboardTopbar
                        currentTitle={selectedRecording?.filename ?? null}
                        drawerTriggerRef={drawerTriggerRef}
                        onOpenDrawer={chrome.openDrawer}
                        sidebar={{
                            collapsed,
                            folded: sidebarCollapsed,
                            onToggle: toggleCollapsed,
                        }}
                        trail={[
                            getFavoriteLabel(favorite, t),
                            ...(source === "all"
                                ? []
                                : [providerLabel(source, language)]),
                        ]}
                    />

                    <SystemBanner />

                    <div
                        className="grid min-h-0 flex-1 grid-cols-[min(var(--list-w),42%)_minmax(0,1fr)] gap-(--workspace-gap) p-(--workspace-pad) max-[861px]:grid-cols-[minmax(0,1fr)]"
                        data-panel="dashboard-workspace"
                    >
                        <RecordingListPane
                            controls={{
                                listMode,
                                onListModeChange: applyListMode,
                                onTagFilterChange: selectTagFilter,
                                onTagFilterOpenChange: setTagFilterOpen,
                                onTimelineFilterChange: setTimelineFilter,
                                selectedTagFilter,
                                tagFilterOpen,
                                tagFilterOptions: list.tagFilterOptions,
                                tagFilterRef,
                                timelineCounts: list.timelineCounts,
                                timelineFilter,
                            }}
                            pagination={{
                                currentPage: list.currentPage,
                                loaded: list.loadedCount,
                                onNext: () =>
                                    list.showPage(list.currentPage + 1),
                                onPrevious: () =>
                                    list.showPage(list.currentPage - 1),
                                total: list.total,
                                totalPages: list.totalPages,
                            }}
                            rows={{
                                list: {
                                    dateTimeFormat:
                                        displaySettings.dateTimeFormat,
                                    groups: list.groups,
                                    onRowRef: setRecordingRow,
                                    onSelect: selectRecording,
                                    selectedId: selectedRecordingId,
                                },
                                onMessageAction: listMessageAction,
                                state: list.state,
                            }}
                            searchFilter={{
                                onClear: () => setLibrarySearchFilter(null),
                                value: librarySearchFilter,
                            }}
                            source={source}
                            sourceStrip={{
                                message: stackMessage,
                                onClear: () => selectSource("all"),
                                onOpenSettings: chrome.openSourceSettings,
                                onRetrySync: () => void runManualSync(),
                                onWiden: widenListFilters,
                                selectedRow: selectedSourceRow,
                                state: stackState,
                                total: list.libraryTotal,
                                visible: list.total,
                            }}
                            title={getFavoriteLabel(favorite, t)}
                            visibleCount={filteredRecordings.length}
                        />

                        <RecordingDetailPane
                            copy={copy}
                            header={{
                                ai: ai.panel,
                                back: {
                                    onBack: () => closeRecordingDetail(),
                                    ref: detailBackRef,
                                },
                                localDelete: {
                                    available: localDeleteAvailable,
                                    onRun: () => void deleteRecording(),
                                },
                                menu: {
                                    onOpenChange: chrome.changeMoreOpen,
                                    open: moreOpen,
                                    triggerRef: moreTriggerRef,
                                },
                                onRetranscribe: () => void retx.retranscribe(),
                                onStartRename: () => {
                                    chrome.makeWayForRename();
                                    rename.start();
                                },
                                rename: rename.editor,
                                retranscribeBusy: isRetxActive(retx.state),
                            }}
                            onClose={() => closeRecordingDetail()}
                            panelRef={detailPanelRef}
                            player={{
                                isTagManagerOpen: tagOpen,
                                levels: playbackLevels,
                                onEnded: handleAudioEnded,
                                onToggleTagManager: chrome.toggleTagManager,
                                status: selectedPlayerStatus,
                            }}
                            recording={selectedRecording}
                            source={{
                                onViewLog: chrome.openNotices,
                                report: sourceReport,
                            }}
                            tagManager={{
                                availableTags: tags.availableTags,
                                loadError: tags.loadError,
                                onAvailableTagsChange: tags.changeCatalog,
                                onClose: () => setTagOpen(false),
                                onRecordingTagsChange: list.applyRecordingTags,
                                open: tagOpen,
                            }}
                            transcript={{
                                activeTab: activeDetailTab,
                                content,
                                copyState: localTranscriptCopyState,
                                language: selectedTranscription?.language,
                                onActiveTabChange: (value) => {
                                    setDetailTab(
                                        !selectedSupportsSpeakers &&
                                            value === "speakers"
                                            ? "transcript"
                                            : value,
                                    );
                                    chrome.closePopovers();
                                },
                                onSpeakersChanged: list.renameSpeakers,
                                retranscription: retx.banner,
                                supportsSpeakers: selectedSupportsSpeakers,
                                turns,
                            }}
                        />
                    </div>
                </main>
            </div>
        </div>
    );
}
