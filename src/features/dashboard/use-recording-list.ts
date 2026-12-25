"use client";

import { useEffect, useMemo } from "react";
import { reconcileRecordingSelection } from "@/features/dashboard/recording-list-controller";
import {
    buildListEntries,
    buildListGroups,
    countSources,
    countTimeline,
    displayedRecordingsInOrder,
    filterBySource,
    libraryTotal,
    type RecordingQueryResponse,
    resolveListState,
    uniqueRecordings,
} from "@/features/dashboard/recording-list-view";
import type {
    TranscriptionData,
    TranscriptionJobData,
} from "@/features/dashboard/transcript-data";
import type { Translator } from "@/features/dashboard/translator";
import { useListFilters } from "@/features/dashboard/use-list-filters";
import type { useListReload } from "@/features/dashboard/use-list-reload";
import {
    useRecordingAddress,
    useRecordingAddressSync,
} from "@/features/dashboard/use-recording-address";
import { useRecordingChange } from "@/features/dashboard/use-recording-change";
import { useRecordingQuery } from "@/features/dashboard/use-recording-query";
import { useRecordingRows } from "@/features/dashboard/use-recording-rows";
import { useTagFilterOptions } from "@/features/dashboard/use-tag-filter-options";
import type { UiLanguage } from "@/lib/i18n";
import type { DisplaySettings } from "@/services/display-settings";
import type { Recording } from "@/types/recording";

/**
 * The recording list: what it is filtered to, which page and recording the
 * address names, the rows the server answers with and the transcripts and jobs
 * that came with them.
 */
export function useRecordingList({
    recordings,
    transcriptions,
    transcriptionJobs,
    pagination,
    displaySettingsLoaded,
    displaySettings,
    reload: {
        requestVersion,
        takeQuietRequest,
        reload: reloadRecordingList,
        reloadQuietly: reloadRecordingListQuietly,
    },
    language,
    t,
}: {
    recordings: Recording[];
    transcriptions: Map<string, TranscriptionData>;
    transcriptionJobs: Map<string, TranscriptionJobData>;
    pagination?: RecordingQueryResponse["pagination"];
    displaySettingsLoaded: boolean;
    displaySettings: Pick<
        DisplaySettings,
        "itemsPerPage" | "recordingListSortOrder"
    >;
    reload: ReturnType<typeof useListReload>;
    language: UiLanguage;
    t: Translator;
}) {
    const itemsPerPage = Math.max(1, displaySettings.itemsPerPage || 50);
    const address = useRecordingAddress(recordings[0]?.id ?? "");
    const {
        hydrated,
        listPage,
        setListPage,
        detailOpen,
        selectedId,
        setSelectedId,
        requestedRecordingId,
        missingRequestedRecordingId,
    } = address;
    const { askedRecordingId, noteFirstListed } = address;
    const filters = useListFilters({ hydrated });
    const {
        favorite,
        listMode,
        selectedTagFilter,
        source,
        timelineFilter,
        librarySearchFilter,
        clearRecordingListFilters,
    } = filters;
    const rows = useRecordingRows({
        recordings,
        transcriptions,
        transcriptionJobs,
        tagsNarrowList:
            favorite === "tags" ||
            (listMode === "tags" && selectedTagFilter !== "all"),
        reload: reloadRecordingList,
        reloadQuietly: reloadRecordingListQuietly,
    });
    const {
        liveRecordings,
        liveTranscriptions,
        liveJobs,
        facets: recordingFacets,
        syncRecordings,
        syncTranscriptions,
        syncJobs,
        dropRow,
    } = rows;
    useEffect(() => {
        syncRecordings(recordings);
        const requestedId = askedRecordingId();
        const recordingIds = recordings.map((recording) => recording.id);
        setSelectedId(
            (currentId) =>
                reconcileRecordingSelection({
                    currentId,
                    recordingIds,
                    requestedId,
                }) ?? "",
        );
    }, [recordings, askedRecordingId, syncRecordings, setSelectedId]);

    useEffect(() => {
        syncTranscriptions(transcriptions);
    }, [transcriptions, syncTranscriptions]);

    useEffect(() => {
        syncJobs(transcriptionJobs);
    }, [transcriptionJobs, syncJobs]);

    const query = useRecordingQuery({
        hydrated,
        displaySettingsLoaded,
        criteria: {
            favorite,
            librarySearchFilter,
            listMode,
            selectedTagFilter,
            source,
            timelineFilter,
            itemsPerPage,
            sortOrder: displaySettings.recordingListSortOrder,
        },
        listPage,
        setListPage,
        initialPage: {
            page: pagination?.page ?? 1,
            pageSize: itemsPerPage,
            total: pagination?.total ?? recordings.length,
        },
        requestedRecordingId,
        address,
        rows,
        reload: { requestVersion, takeQuietRequest },
        onHiddenByFilters: clearRecordingListFilters,
    });
    const {
        page: recordingPage,
        loading: recordingListLoading,
        failed: recordingListError,
    } = query;

    const sourceCounts = useMemo(
        () => countSources(recordingFacets, liveRecordings),
        [liveRecordings, recordingFacets],
    );
    const filteredRecordings = useMemo(
        () => filterBySource(liveRecordings, source),
        [liveRecordings, source],
    );
    const timelineCounts = useMemo(
        () => countTimeline(filteredRecordings, recordingFacets),
        [filteredRecordings, recordingFacets],
    );
    const tagFilterOptions = useTagFilterOptions({
        facets: recordingFacets,
        recordings: filteredRecordings,
        selectedTagFilter,
        updateDashboardFilterState: filters.updateDashboardFilterState,
        language,
        t,
    });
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
    const totalPages = Math.max(
        1,
        Math.ceil(recordingPage.total / recordingPage.pageSize),
    );
    const pagedListEntries = listState === "ready" ? listEntries : [];
    const loadedCount = Math.min(
        recordingPage.total,
        Math.max(0, (listPage - 1) * recordingPage.pageSize) +
            liveRecordings.length,
    );
    const groups = useMemo(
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
    const displayedRecordings = useMemo(
        () => displayedRecordingsInOrder(groups, listEligibleRecordings),
        [groups, listEligibleRecordings],
    );

    noteFirstListed(listEligibleRecordings[0]?.id ?? "");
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
    useRecordingAddressSync(address, selectedRecordingId);
    // The pane settles on what it shows, so that a list change keeps it.
    useRecordingChange(
        selectedRecording,
        recordings[0]?.id ?? null,
        (recording) => setSelectedId(recording.id),
    );

    function showPage(nextPage: number) {
        address.showPage(Math.min(Math.max(1, nextPage), totalPages));
    }

    /** Opens a listed recording; says whether it is another one than before. */
    function showRecording(recordingId: string) {
        address.showRecording(recordingId);
        return recordingId !== selectedRecordingId;
    }

    /** Returns the recording whose detail this closed. */
    function hideDetail() {
        address.hideDetail();
        return selectedRecordingId;
    }

    /** Drops a deleted recording and selects its neighbour. */
    function removeRecording(deletedId: string) {
        dropRow(deletedId);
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

    return {
        filters,
        hydrated,
        detailOpen,
        selectedRecording,
        selectedRecordingId,

        liveRecordings,
        liveTranscriptions,
        liveJobs,
        mergeTranscript: rows.mergeTranscript,
        recordReadTranscript: rows.recordReadTranscript,
        renameSpeakers: rows.renameSpeakers,
        setJob: rows.setJob,

        state: listState,
        groups,
        displayedRecordings,
        listEligibleRecordings,
        filteredRecordings,
        currentPage: listPage,
        totalPages,
        total: recordingPage.total,
        loadedCount,
        /** The list has answered, so that no result means none. */
        settled: !recordingListLoading && !recordingListError,

        facets: recordingFacets,
        sourceCounts,
        libraryTotal: libraryTotal(recordingFacets, liveRecordings),
        timelineCounts,
        tagFilterOptions,

        showPage,
        showRecording,
        locateRecording: address.locateRecording,
        hideDetail,
        reload: reloadRecordingList,
        applyRecordingTags: rows.applyRecordingTags,
        applyTagCatalog: rows.applyTagCatalog,
        retitleRecording: rows.retitleRecording,
        removeRecording,
    };
}
