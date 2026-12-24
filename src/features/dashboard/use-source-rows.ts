"use client";

import { useMemo } from "react";
import {
    buildSourceRows,
    sourceFilterStackMessage,
    sourceFilterStackState,
} from "@/features/dashboard/source-filter-state";
import type { Translator } from "@/features/dashboard/translator";
import type { UiLanguage } from "@/lib/i18n";

/** The sidebar's source rows and what the selected one has to say. */
export function useSourceRows({
    dataSources,
    dataSourcesLoading,
    isAutoSyncing,
    hasSyncError,
    sourceCounts,
    currentResultCount,
    settled,
    source,
    hasNarrowingFilter,
    language,
    t,
}: Pick<
    Parameters<typeof buildSourceRows>[0],
    | "dataSources"
    | "dataSourcesLoading"
    | "isAutoSyncing"
    | "hasSyncError"
    | "sourceCounts"
    | "currentResultCount"
    | "settled"
    | "source"
    | "hasNarrowingFilter"
> & { language: UiLanguage; t: Translator }) {
    const sourceRows = useMemo(
        () =>
            buildSourceRows({
                dataSources,
                dataSourcesLoading,
                sourceCounts,
                source,
                isAutoSyncing,
                hasSyncError,
                currentResultCount,
                hasNarrowingFilter,
                settled,
                language,
                t,
            }),
        [
            dataSourcesLoading,
            dataSources,
            currentResultCount,
            hasSyncError,
            hasNarrowingFilter,
            isAutoSyncing,
            language,
            settled,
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
