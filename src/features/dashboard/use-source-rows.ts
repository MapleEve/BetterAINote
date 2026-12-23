"use client";

import { useMemo } from "react";
import {
    buildSourceRows,
    sourceFilterStackMessage,
    sourceFilterStackState,
} from "@/features/dashboard/source-filter-state";
import type { Translator } from "@/features/dashboard/translator";
import type { useDashboardSync } from "@/features/dashboard/use-dashboard-sync";
import type { useRecordingList } from "@/features/dashboard/use-recording-list";
import type { UiLanguage } from "@/lib/i18n";

/** The sidebar's source rows and what the selected one has to say. */
export function useSourceRows({
    sync: {
        dataSources,
        dataSourcesLoading,
        isAutoSyncing,
        hasError: syncHasError,
    },
    list: {
        sourceCounts,
        filteredRecordings,
        loading,
        failed,
        filters: {
            favorite,
            listMode,
            selectedTagFilter,
            source,
            timelineFilter,
            librarySearchFilter,
        },
    },
    language,
    t,
}: {
    sync: ReturnType<typeof useDashboardSync>;
    list: ReturnType<typeof useRecordingList>;
    language: UiLanguage;
    t: Translator;
}) {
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
                hasSyncError: syncHasError,
                currentResultCount: filteredRecordings.length,
                hasNarrowingFilter: hasSourceNarrowingFilter,
                settled: !loading && !failed,
                language,
                t,
            }),
        [
            dataSourcesLoading,
            dataSources,
            filteredRecordings.length,
            syncHasError,
            hasSourceNarrowingFilter,
            isAutoSyncing,
            language,
            failed,
            loading,
            source,
            sourceCounts,
            t,
        ],
    );
    const selectedRow = useMemo(
        () => sourceRows.find((row) => row.key === source) ?? null,
        [source, sourceRows],
    );

    return {
        rows: sourceRows,
        selectedRow,
        stackState: sourceFilterStackState(source, selectedRow),
        stackMessage: sourceFilterStackMessage(selectedRow, t),
    };
}
