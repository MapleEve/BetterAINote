"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { LibrarySearchFilter } from "@/features/dashboard/components/library-search";
import {
    DASHBOARD_FILTER_STATE_STORAGE_KEY,
    type DashboardFavoriteFilter,
    type DashboardFilterAction,
    type DashboardListMode,
    type DashboardTagFilter,
    DEFAULT_DASHBOARD_FILTER_STATE,
    dashboardFilterStateUrl,
    reduceDashboardFilterState,
    restoreDashboardFilterState,
    serializeDashboardFilterState,
} from "@/features/dashboard/filter-state";
import {
    type RecordingListTimelineFilter,
    WIDEST_LIST_FILTER,
} from "@/features/dashboard/recording-list-controller";
import {
    DASHBOARD_SOURCE_FILTER_STORAGE_KEY,
    type DashboardSourceFilter,
    parseDashboardSourceFilter,
} from "@/features/dashboard/source-filter-state";
import {
    readBrowserStorage,
    writeBrowserStorage,
} from "@/lib/platform/browser-shell";
import { hasBrowserWindow } from "@/lib/platform/runtime";

/**
 * What narrows the recording list: favorite, tag mode, source, time and a
 * filter taken from a search. The choices survive a reload, the last two do
 * not.
 */
export function useListFilters({ hydrated }: { hydrated: boolean }) {
    const [dashboardFilterState, setDashboardFilterState] = useState(
        DEFAULT_DASHBOARD_FILTER_STATE,
    );
    const { favorite, listMode, selectedTagFilter } = dashboardFilterState;
    const [source, setSource] = useState<DashboardSourceFilter>("all");
    const [timelineFilter, setTimelineFilter] =
        useState<RecordingListTimelineFilter>("all");
    const [tagFilterOpen, setTagFilterOpen] = useState(false);
    const [librarySearchFilter, setLibrarySearchFilter] =
        useState<LibrarySearchFilter | null>(null);
    const tagFilterRef = useRef<HTMLDivElement | null>(null);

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

    /** "All recordings" in the timeline also leaves the source. */
    function selectSidebarFavorite(value: DashboardFavoriteFilter) {
        selectFavorite(value);
        if (value === "all" && listMode === "timeline") {
            selectSource("all");
        }
    }

    const clearRecordingListFilters = useCallback(() => {
        selectFavorite("all");
        selectSource("all");
        setLibrarySearchFilter(null);
        setTimelineFilter("all");
        selectTagFilter("all");
    }, [selectFavorite, selectSource, selectTagFilter]);

    /** Whether something besides the source narrows the list. */
    const hasNarrowingFilter =
        favorite !== "all" ||
        librarySearchFilter !== null ||
        (listMode === "tags" && selectedTagFilter !== "all") ||
        (listMode === "timeline" && timelineFilter !== "all");

    function applyListMode(mode: DashboardListMode) {
        if (listMode !== mode) {
            updateDashboardFilterState({ type: "list-mode", value: mode });
        }
        setTagFilterOpen(false);
    }

    function applyLibrarySearchFilter(filter: LibrarySearchFilter) {
        setLibrarySearchFilter(filter);
        selectFavorite("all");
        applyListMode("timeline");
    }

    /** Offered when the selected source has nothing under the other filters. */
    function widenListFilters() {
        selectFavorite(WIDEST_LIST_FILTER.favorite);
        applyListMode(WIDEST_LIST_FILTER.listMode);
        setLibrarySearchFilter(WIDEST_LIST_FILTER.libraryFilter);
        setTimelineFilter(WIDEST_LIST_FILTER.timeline);
    }

    useEffect(() => {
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
    }, []);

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

    return {
        favorite,
        listMode,
        selectedTagFilter,
        source,
        timelineFilter,
        librarySearchFilter,
        hasNarrowingFilter,
        tagFilterOpen,
        tagFilterRef,
        selectFavorite,
        selectSidebarFavorite,
        selectSource,
        selectTagFilter,
        setTimelineFilter,
        setLibrarySearchFilter,
        setTagFilterOpen,
        updateDashboardFilterState,
        applyListMode,
        applyLibrarySearchFilter,
        widenListFilters,
        clearRecordingListFilters,
    };
}
