"use client";

import { useEffect, useMemo, useState } from "react";
import {
    type DashboardFilterAction,
    type DashboardTagFilter,
    resolveSelectedTagFilterAvailability,
} from "@/features/dashboard/filter-state";
import type { RecordingListFacets } from "@/features/dashboard/recording-list-controller";
import {
    buildTagFilterOptions,
    withEmptyTagOption,
} from "@/features/dashboard/recording-list-view";
import type { Translator } from "@/features/dashboard/translator";
import type { UiLanguage } from "@/lib/i18n";
import type { RecordingTag } from "@/lib/recording-tags";
import type { Recording } from "@/types/recording";

/**
 * The tags the list can be narrowed to. A selected tag that no listed recording
 * carries is kept if the catalog still has it, else the filter falls back.
 */
export function useTagFilterOptions({
    facets: recordingFacets,
    recordings: filteredRecordings,
    selectedTagFilter,
    updateDashboardFilterState,
    language,
    t,
}: {
    facets: RecordingListFacets | null;
    recordings: Recording[];
    selectedTagFilter: DashboardTagFilter;
    updateDashboardFilterState: (action: DashboardFilterAction) => void;
    language: UiLanguage;
    t: Translator;
}) {
    const [tagCatalog, setTagCatalog] = useState<{
        selectedTagFilter: DashboardTagFilter;
        tags: RecordingTag[];
    } | null>(null);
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

    return tagFilterOptions;
}
