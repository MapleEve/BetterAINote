"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { LibrarySearchFilter } from "@/features/dashboard/components/library-search";
import type {
    DashboardFavoriteFilter,
    DashboardListMode,
    DashboardTagFilter,
} from "@/features/dashboard/filter-state";
import {
    adaptRecordingListFacets,
    buildRecordingListQueryParams,
    hasRecordingListFilter,
    type RecordingListFacets,
    type RecordingListTimelineFilter,
    reconcileRecordingSelection,
} from "@/features/dashboard/recording-list-controller";
import type {
    QueriedRecording,
    RecordingQueryResponse,
} from "@/features/dashboard/recording-list-view";
import type { DashboardSourceFilter } from "@/features/dashboard/source-filter-state";
import type { DisplaySettings } from "@/services/display-settings";

/**
 * Reads the list page the filters and the address describe, and goes back to
 * the first page when the filters change.
 */
export function useRecordingQuery({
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
        sortOrder,
    },
    listPage,
    setListPage,
    initialPage,
    requestedRecordingId,
    address: {
        shownRecordingId,
        askedRecordingId,
        takeSearchResult,
        updateRequestedRecordingId,
        settleMissingRequestedRecordingId,
        setSelectedId,
    },
    rows: { showRows, showFacets },
    reload: { requestVersion, takeQuietRequest },
    onHiddenByFilters: clearRecordingListFilters,
}: {
    hydrated: boolean;
    displaySettingsLoaded: boolean;
    criteria: {
        favorite: DashboardFavoriteFilter;
        librarySearchFilter: LibrarySearchFilter | null;
        listMode: DashboardListMode;
        selectedTagFilter: DashboardTagFilter;
        source: DashboardSourceFilter;
        timelineFilter: RecordingListTimelineFilter;
        itemsPerPage: number;
        sortOrder: DisplaySettings["recordingListSortOrder"];
    };
    listPage: number;
    setListPage: (page: number) => void;
    initialPage: RecordingQueryResponse["pagination"];
    /** A recording the address or a search asks for, wherever it is. */
    requestedRecordingId: string | null;
    address: {
        shownRecordingId: () => string;
        askedRecordingId: () => string | null;
        takeSearchResult: (recordingId: string) => boolean;
        updateRequestedRecordingId: (recordingId: string | null) => void;
        settleMissingRequestedRecordingId: (recordingId: string) => void;
        setSelectedId: (update: (currentId: string) => string) => void;
    };
    rows: {
        showRows: (recordings: QueriedRecording[]) => void;
        showFacets: (facets: RecordingListFacets | null) => void;
    };
    reload: { requestVersion: number; takeQuietRequest: () => boolean };
    /** The filters hide what a search asked for. */
    onHiddenByFilters: () => void;
}) {
    const [recordingPage, setRecordingPage] = useState(initialPage);
    const [recordingListLoading, setRecordingListLoading] = useState(false);
    const [recordingListError, setRecordingListError] = useState(false);
    const recordingListPendingRef = useRef(false);
    const loadedRecordingListQueryRef = useRef<string | null>(null);
    const previousRecordingQueryResetKeyRef = useRef<string | null>(null);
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
                sortOrder,
            ].join("\u0001"),
        [
            favorite,
            itemsPerPage,
            librarySearchFilter,
            listMode,
            selectedTagFilter,
            source,
            timelineFilter,
            sortOrder,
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
            sort: sortOrder,
            source,
            timeline: timelineFilter,
        });

        const listQuery = params.toString();
        const quietAsked = takeQuietRequest();
        const quiet =
            quietAsked &&
            !recordingListPendingRef.current &&
            loadedRecordingListQueryRef.current === listQuery;
        loadedRecordingListQueryRef.current = listQuery;
        // A quiet reload must not swap the open recording for another one.
        const heldRecordingId =
            quiet && !requestedRecordingId ? shownRecordingId() : "";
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
                const openRecordingId = shownRecordingId();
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
                    showFacets(adaptRecordingListFacets(payload.facets));
                    return;
                }
                showRows(payload.recordings);
                setRecordingListError(false);
                setRecordingPage(payload.pagination);
                showFacets(adaptRecordingListFacets(payload.facets));
                setListPage(payload.pagination.page);
                const requestedId = askedRecordingId();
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
                        hasRecordingListFilter(params) &&
                        takeSearchResult(requestedId)
                    ) {
                        // Search covers the whole library, so the filters hide
                        // this result: drop them and look for it again.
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
        sortOrder,
        settleMissingRequestedRecordingId,
        updateRequestedRecordingId,
        takeQuietRequest,
        shownRecordingId,
        askedRecordingId,
        takeSearchResult,
        setListPage,
        setSelectedId,
        showFacets,
        showRows,
    ]);

    return {
        page: recordingPage,
        loading: recordingListLoading,
        failed: recordingListError,
    };
}
