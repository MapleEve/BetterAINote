"use client";

import type { ComponentProps } from "react";
import { FilterStack } from "@/components/business/filter-stack";
import { ListTitle } from "@/components/business/list-header";
import { RecordingListSkeleton } from "@/components/business/recording-list-skeleton";
import { useLanguage } from "@/components/language-provider";
import { Panel, PanelHeader, PanelScroll } from "@/components/ui/panel";
import type { LibrarySearchFilter } from "@/features/dashboard/components/library-search";
import {
    RecordingList,
    RecordingListControls,
    RecordingListPagination,
} from "@/features/dashboard/components/recording-list";
import {
    type RecordingListEmptyKind,
    RecordingListState,
} from "@/features/dashboard/components/recording-list-state";
import {
    SourceFilterStrip,
    type SourceFilterStripProps,
} from "@/features/dashboard/components/source-filter-strip";
import type { RecordingListViewState } from "@/features/dashboard/recording-list-view";
import { providerLabel } from "@/features/dashboard/source-filter-state";

type RecordingListPaneProps = {
    title: string;
    /** `"all"` or the key of the source the list is narrowed to. */
    source: SourceFilterStripProps["source"] | "all";
    /** How many recordings the page holds. */
    visibleCount: number;
    sourceStrip: Omit<SourceFilterStripProps, "source" | "from">;
    searchFilter: {
        value: LibrarySearchFilter | null;
        onClear: () => void;
    };
    controls: Omit<
        ComponentProps<typeof RecordingListControls>,
        "language" | "visibleCount"
    >;
    rows: {
        state: RecordingListViewState;
        list: Omit<ComponentProps<typeof RecordingList>, "language">;
        onMessageAction: Record<RecordingListEmptyKind, () => void>;
    };
    pagination: Omit<
        ComponentProps<typeof RecordingListPagination>,
        "language"
    >;
};

/** The recording list with its filters and pages. */
export function RecordingListPane({
    title,
    source,
    visibleCount,
    sourceStrip,
    searchFilter,
    controls,
    rows,
    pagination,
}: RecordingListPaneProps) {
    const { language, t } = useLanguage();
    return (
        <Panel
            data-current-page={String(pagination.currentPage)}
            data-list-mode={controls.listMode}
            data-list-state={rows.state}
            data-surface="dashboard-recording-list"
            data-total-pages={String(pagination.totalPages)}
            data-visible-count={String(visibleCount)}
            variant="list"
        >
            <PanelHeader>
                <ListTitle
                    count={
                        <>
                            {t("recordingList.totalCount", {
                                count: pagination.total,
                            })}
                            {source === "all"
                                ? null
                                : ` · ${providerLabel(source, language)}`}
                        </>
                    }
                >
                    {title}
                </ListTitle>
                {source === "all" ? null : (
                    <SourceFilterStrip
                        {...sourceStrip}
                        from={title}
                        source={source}
                    />
                )}
                {searchFilter.value ? (
                    <FilterStack
                        className="-mx-3 mt-2"
                        clearLabel={t("dashboardChrome.clear")}
                        data-filter={searchFilter.value.type}
                        data-panel="dashboard-library-search-filter"
                        filterLabel={t("sourceFilterStack.filter")}
                        from={t(
                            searchFilter.value.type === "tag"
                                ? "dashboardFavorites.tagFilter"
                                : "dashboardFavorites.speakerFilter",
                        )}
                        onClear={searchFilter.onClear}
                        value={{ label: searchFilter.value.label }}
                    />
                ) : null}
                <RecordingListControls
                    {...controls}
                    language={language}
                    visibleCount={visibleCount}
                />
            </PanelHeader>
            <PanelScroll data-list="dashboard-recording-list-scroll">
                {rows.state === "loading" ? (
                    <RecordingListSkeleton />
                ) : rows.state === "ready" ? (
                    <RecordingList {...rows.list} language={language} />
                ) : (
                    <RecordingListState
                        kind={rows.state}
                        onAction={rows.onMessageAction[rows.state]}
                    />
                )}
                {rows.state === "ready" && pagination.totalPages > 1 ? (
                    <RecordingListPagination
                        {...pagination}
                        language={language}
                    />
                ) : null}
            </PanelScroll>
        </Panel>
    );
}
