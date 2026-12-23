"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
    adaptRecordingListFacets,
    buildRecordingListQueryParams,
    hasRecordingListFilter,
    reconcileRecordingSelection,
} from "@/features/dashboard/recording-list-controller";
import {
    buildListEntries,
    buildListGroups,
    buildPagedRecordingMaps,
    countSources,
    countTimeline,
    filterBySource,
    libraryTotal,
    type RecordingQueryResponse,
    resolveListState,
    uniqueRecordings,
} from "@/features/dashboard/recording-list-view";
import {
    reconcileTranscriptionMaps,
    type TranscriptionData,
    type TranscriptionJobData,
} from "@/features/dashboard/transcript-data";
import type { Translator } from "@/features/dashboard/translator";
import { useListFilters } from "@/features/dashboard/use-list-filters";
import type { useListReload } from "@/features/dashboard/use-list-reload";
import {
    useRecordingAddress,
    useRecordingAddressSync,
} from "@/features/dashboard/use-recording-address";
import { useRecordingChange } from "@/features/dashboard/use-recording-change";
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
        quietReloadRef,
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
        updateRequestedRecordingId,
        settleMissingRequestedRecordingId,
    } = address;
    const {
        requestedRecordingIdRef,
        searchResultRecordingIdRef,
        selectedIdRef,
    } = address;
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
        setLiveRecordings,
        liveTranscriptions,
        setLiveTranscriptions,
        liveJobs,
        setLiveJobs,
        facets: recordingFacets,
        setFacets: setRecordingFacets,
        dropRow,
    } = rows;
    const [recordingPage, setRecordingPage] = useState({
        page: pagination?.page ?? 1,
        pageSize: itemsPerPage,
        total: pagination?.total ?? recordings.length,
    });
    const [recordingListLoading, setRecordingListLoading] = useState(false);
    const [recordingListError, setRecordingListError] = useState(false);
    const recordingListPendingRef = useRef(false);
    const loadedRecordingListQueryRef = useRef<string | null>(null);
    const previousRecordingQueryResetKeyRef = useRef<string | null>(null);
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
    }, [recordings, requestedRecordingIdRef, setLiveRecordings, setSelectedId]);

    useEffect(() => {
        setLiveTranscriptions((current) =>
            reconcileTranscriptionMaps(current, transcriptions),
        );
    }, [transcriptions, setLiveTranscriptions]);

    useEffect(() => {
        setLiveJobs(transcriptionJobs);
    }, [transcriptionJobs, setLiveJobs]);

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
    }, [displaySettingsLoaded, hydrated, recordingQueryResetKey, setListPage]);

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
            quietReloadRef.current &&
            !recordingListPendingRef.current &&
            loadedRecordingListQueryRef.current === listQuery;
        quietReloadRef.current = false;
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
                        cache: requestVersion > 0 ? "no-store" : "default",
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
        requestVersion,
        requestedRecordingId,
        displaySettings.recordingListSortOrder,
        settleMissingRequestedRecordingId,
        updateRequestedRecordingId,
        quietReloadRef,
        requestedRecordingIdRef,
        searchResultRecordingIdRef,
        selectedIdRef,
        setListPage,
        setSelectedId,
        setLiveRecordings,
        setLiveTranscriptions,
        setLiveJobs,
        setRecordingFacets,
    ]);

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

    address.firstListedIdRef.current = listEligibleRecordings[0]?.id ?? "";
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
        setLiveTranscriptions,
        liveJobs,
        setLiveJobs,

        state: listState,
        groups,
        listEligibleRecordings,
        filteredRecordings,
        currentPage: listPage,
        totalPages,
        total: recordingPage.total,
        loadedCount,
        loading: recordingListLoading,
        failed: recordingListError,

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
        reloadQuietly: reloadRecordingListQuietly,
        applyRecordingTags: rows.applyRecordingTags,
        applyTagCatalog: rows.applyTagCatalog,
        retitleRecording: rows.retitleRecording,
        removeRecording,
    };
}
