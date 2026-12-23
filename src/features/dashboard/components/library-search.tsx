"use client";

import {
    type KeyboardEvent as ReactKeyboardEvent,
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
} from "react";
import {
    type SearchPanelItem,
    searchResultElementId,
} from "@/components/business/search-panel";
import { SearchPopover } from "@/components/business/search-popover";
import { TitlebarSearchButton } from "@/components/business/window-titlebar";
import { useLanguage } from "@/components/language-provider";
import {
    type LibrarySearchOutcome,
    type SearchResult,
    type SearchResultType,
    type SearchScope,
    startLibrarySearch,
} from "@/features/dashboard/components/library-search-request";
import { getSourceProviderLabel } from "@/lib/data-sources/presentation";
import { formatCalendarDay, formatCalendarDayShort } from "@/lib/format-date";
import type { UiLanguage } from "@/lib/i18n";

type Translator = (
    key: string,
    replacements?: Record<string, string | number>,
) => string;

export type LibrarySearchFilter = {
    type: "speaker" | "tag";
    label: string;
};

type LibrarySearchProps = {
    open: boolean;
    query: string;
    onApplyFilter: (filter: LibrarySearchFilter) => void;
    onOpenChange: (open: boolean) => void;
    onOpenRecording: (recordingId: string) => void;
    onQueryChange: (query: string) => void;
};

const SEARCH_SCOPES: SearchScope[] = [
    "all",
    "recording",
    "transcript",
    "speaker",
    "tag",
];
const SEARCH_RESULT_TYPES: SearchResultType[] = [
    "recording",
    "transcript",
    "speaker",
    "tag",
];
const MATCH_LEADING_CHARACTERS = 6;
const NO_SEARCH_RESULTS: SearchResult[] = [];
const LIBRARY_SEARCH_DIALOG_ID = "library-search-dialog";
const LIBRARY_SEARCH_ID_PREFIX = "library-search";

function formatLibrarySearchTimestamp(valueMs: number) {
    const totalSeconds = Math.max(0, Math.floor(valueMs / 1000));
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    if (hours > 0) {
        return `${hours}:${minutes.toString().padStart(2, "0")}:${seconds
            .toString()
            .padStart(2, "0")}`;
    }
    return `${minutes.toString().padStart(2, "0")}:${seconds
        .toString()
        .padStart(2, "0")}`;
}

function searchResultAction(result: SearchResult) {
    if (result.recordingId) return "open";
    return result.entityType === "tag" || result.entityType === "speaker"
        ? "filter"
        : "disabled";
}

function searchResultFilterLabel(result: SearchResult) {
    if (result.entityType === "speaker") {
        return result.speaker || result.title || result.body;
    }
    return result.title || result.tags?.[0] || result.body;
}

/** Text around the match, so a one-line row still shows a late match. */
function excerptAroundMatch(value: string, query: string) {
    const text = value.replace(/\s+/g, " ").trim();
    const index = text
        .toLocaleLowerCase()
        .indexOf(query.trim().toLocaleLowerCase());
    const start = index - MATCH_LEADING_CHARACTERS;
    return start > 2 ? `…${text.slice(start)}` : text;
}

function searchResultTitle(result: SearchResult, query: string, t: Translator) {
    if (result.entityType === "transcript") {
        return result.body
            ? t("librarySearch.quote", {
                  text: excerptAroundMatch(result.body, query),
              })
            : result.title || t("librarySearch.types.transcript");
    }
    if (
        result.entityType === "speaker" &&
        result.title &&
        result.recording?.title
    ) {
        return t("librarySearch.appearsIn", {
            name: result.title,
            title: result.recording.title,
        });
    }

    return (
        (result.entityType === "recording" && result.recording?.title) ||
        result.title ||
        result.body ||
        result.speaker ||
        result.tags?.[0] ||
        t("librarySearch.untitledResult")
    );
}

function countText(
    key: "appearsCount" | "recordingCount" | "segmentCount",
    count: number | undefined,
    t: Translator,
) {
    if (count === undefined) return null;
    return t(`librarySearch.${key}${count === 1 ? "One" : ""}`, { count });
}

/** Sources without timing store every segment as 0 to 0. */
function searchResultStartMs(result: SearchResult) {
    return result.startMs || result.endMs ? (result.startMs ?? null) : null;
}

/** Facts for the second line. Whatever is unknown is left out. */
function searchResultFacts(
    result: SearchResult,
    language: UiLanguage,
    t: Translator,
) {
    const recording = result.recording;
    const startMs = searchResultStartMs(result);
    if (result.entityType === "recording") {
        return [
            result.source && getSourceProviderLabel(result.source, language),
            recording &&
                recording.durationMs > 0 &&
                formatLibrarySearchTimestamp(recording.durationMs),
            recording &&
                formatCalendarDay(new Date(recording.startTime), language),
        ];
    }
    if (result.entityType === "transcript") {
        return [
            result.speaker,
            recording?.title ?? result.title,
            startMs !== null &&
                [startMs, result.endMs ?? startMs]
                    .filter((value, index, all) => all.indexOf(value) === index)
                    .map(formatLibrarySearchTimestamp)
                    .join(" – "),
        ];
    }
    if (result.entityType === "tag") {
        return [
            countText("recordingCount", result.recordingCount, t),
            (result.sourceCount ?? 0) > 1 && t("librarySearch.multipleSources"),
        ];
    }
    if (recording) {
        return [
            result.title,
            countText("segmentCount", result.segmentCount, t),
            t("librarySearch.inRecording", { title: recording.title }),
        ];
    }
    return [
        (result.segmentCount ?? 0) > 0 &&
            countText("segmentCount", result.segmentCount, t),
        countText("appearsCount", result.recordingCount, t),
    ];
}

function searchResultMeta(
    result: SearchResult,
    language: UiLanguage,
    t: Translator,
) {
    return searchResultFacts(result, language, t).filter(Boolean).join(" · ");
}

/** The time at the end of a row that opens a recording. */
function searchResultTime(result: SearchResult) {
    if (result.entityType === "recording" && result.recording) {
        return formatCalendarDayShort(new Date(result.recording.startTime));
    }
    const startMs = searchResultStartMs(result);
    return result.entityType === "transcript" && startMs !== null
        ? formatLibrarySearchTimestamp(startMs)
        : null;
}

function searchPanelItem(
    result: SearchResult,
    query: string,
    language: UiLanguage,
    t: Translator,
): SearchPanelItem {
    const action = searchResultAction(result);
    return {
        id: `${result.entityType}:${result.entityId}`,
        kind: result.entityType,
        meta: searchResultMeta(result, language, t),
        tag:
            result.entityType === "tag"
                ? {
                      color: result.tagColor ?? "slate",
                      icon: result.tagIcon ?? "tag",
                  }
                : null,
        title: searchResultTitle(result, query, t),
        trailing:
            action === "open"
                ? { time: searchResultTime(result), type: "open" }
                : action === "filter"
                  ? { label: t("librarySearch.filterAction"), type: "filter" }
                  : { label: t("librarySearch.notNavigable"), type: "none" },
    };
}

export function LibrarySearch({
    open,
    query,
    onApplyFilter,
    onOpenChange,
    onOpenRecording,
    onQueryChange,
}: LibrarySearchProps) {
    const { language, t } = useLanguage();
    const [searchScope, setSearchScope] = useState<SearchScope>("all");
    const [search, setSearch] = useState<{
        key: string;
        outcome: LibrarySearchOutcome;
    } | null>(null);
    const [activeSearchIndex, setActiveSearchIndex] = useState(0);
    const [searchRetry, setSearchRetry] = useState(0);
    const searchTriggerRef = useRef<HTMLButtonElement | null>(null);
    const searchOverlayRef = useRef<HTMLDivElement | null>(null);
    const searchPanelRef = useRef<HTMLDivElement | null>(null);
    const searchInputRef = useRef<HTMLInputElement | null>(null);
    const returnFocusRef = useRef<HTMLElement | null>(null);

    // An outcome only counts for the exact search that asked for it.
    const searchKey = JSON.stringify([query, searchScope, searchRetry]);
    const outcome = search?.key === searchKey ? search.outcome : null;
    const searchResults =
        outcome?.status === "results" ? outcome.results : NO_SEARCH_RESULTS;
    const searchIndexing =
        outcome?.status === "indexing" ? outcome.progress : null;
    const searchPanelState = !query.trim()
        ? "no-query"
        : !outcome
          ? "loading"
          : outcome.status !== "results"
            ? outcome.status
            : searchResults.length
              ? "results"
              : "no-results";
    const groupedSearchResults = useMemo(() => {
        let index = 0;
        return SEARCH_RESULT_TYPES.map((type) => {
            const results = searchResults
                .filter((result) => result.entityType === type)
                .map((result) => ({ index: index++, result }));

            return { type, results };
        }).filter((group) => group.results.length > 0);
    }, [searchResults]);
    const flatSearchResults = groupedSearchResults.flatMap(
        (group) => group.results,
    );

    useEffect(() => {
        setActiveSearchIndex(0);
        setSearch(null);
        if (!open || query.trim().length === 0) return;
        return startLibrarySearch({
            query,
            scope: searchScope,
            onUpdate: (outcome) => setSearch({ key: searchKey, outcome }),
        });
    }, [open, query, searchKey, searchScope]);

    useEffect(() => {
        if (!open) return;
        const opener = document.activeElement;
        returnFocusRef.current =
            opener instanceof HTMLElement && opener !== document.body
                ? opener
                : null;
        window.setTimeout(() => {
            searchInputRef.current?.focus({ preventScroll: true });
        }, 0);
    }, [open]);

    useEffect(() => {
        if (!open || flatSearchResults.length === 0) return;
        window.setTimeout(() => {
            document
                .getElementById(
                    searchResultElementId(
                        LIBRARY_SEARCH_ID_PREFIX,
                        activeSearchIndex,
                    ),
                )
                ?.scrollIntoView({ block: "nearest" });
        }, 0);
    }, [activeSearchIndex, flatSearchResults.length, open]);

    const closeAndRestoreFocus = useCallback(() => {
        const opener = returnFocusRef.current;
        onOpenChange(false);
        (opener?.isConnected ? opener : searchTriggerRef.current)?.focus({
            preventScroll: true,
        });
    }, [onOpenChange]);

    useEffect(() => {
        const handleShortcut = (event: KeyboardEvent) => {
            if (!(event.metaKey || event.ctrlKey)) return;
            if (event.shiftKey || event.altKey) return;
            if (event.key.toLowerCase() !== "k") return;
            // A modal dialog hides the rest of the page, including the topbar.
            if (searchOverlayRef.current?.closest('[aria-hidden="true"]')) {
                return;
            }
            event.preventDefault();
            if (open) {
                closeAndRestoreFocus();
            } else {
                onOpenChange(true);
            }
        };

        document.addEventListener("keydown", handleShortcut);
        return () => document.removeEventListener("keydown", handleShortcut);
    }, [closeAndRestoreFocus, onOpenChange, open]);

    useEffect(() => {
        if (!open) return;

        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key !== "Escape" || event.isComposing) return;
            event.preventDefault();
            closeAndRestoreFocus();
        };

        const handlePointerDown = (event: PointerEvent) => {
            const target = event.target;
            if (!(target instanceof Node)) return;
            if (
                !searchOverlayRef.current?.contains(target) &&
                !searchPanelRef.current?.contains(target)
            ) {
                onOpenChange(false);
            }
        };

        document.addEventListener("keydown", handleKeyDown);
        document.addEventListener("pointerdown", handlePointerDown);
        return () => {
            document.removeEventListener("keydown", handleKeyDown);
            document.removeEventListener("pointerdown", handlePointerDown);
        };
    }, [closeAndRestoreFocus, onOpenChange, open]);

    function focusSearchInput() {
        window.setTimeout(() => {
            searchInputRef.current?.focus({ preventScroll: true });
        }, 0);
    }

    function applyLibrarySearchResult(result: SearchResult) {
        const action = searchResultAction(result);
        if (action === "filter") {
            const label = searchResultFilterLabel(result);
            onApplyFilter({
                label,
                type: result.entityType === "speaker" ? "speaker" : "tag",
            });
            onQueryChange("");
            closeAndRestoreFocus();
            return;
        }
        if (result.recordingId) {
            onOpenRecording(result.recordingId);
            onQueryChange("");
            closeAndRestoreFocus();
        }
    }

    function handleLibrarySearchKeyDown(event: ReactKeyboardEvent) {
        // Enter also confirms text in an input method; that is not a selection.
        // Safari ends the composition first and only reports key code 229.
        if (event.nativeEvent.isComposing || event.keyCode === 229) return;
        if (flatSearchResults.length === 0) return;
        if (event.key === "ArrowDown") {
            event.preventDefault();
            setActiveSearchIndex((value) =>
                Math.min(value + 1, flatSearchResults.length - 1),
            );
            return;
        }
        if (event.key === "ArrowUp") {
            event.preventDefault();
            setActiveSearchIndex((value) => Math.max(value - 1, 0));
            return;
        }
        if (event.key === "Enter") {
            event.preventDefault();
            const activeResult = flatSearchResults[activeSearchIndex]?.result;
            if (activeResult) applyLibrarySearchResult(activeResult);
        }
    }

    const indexingLabel = t("librarySearch.indexing", {
        completed: searchIndexing?.completedJobs ?? 0,
        total: searchIndexing?.totalJobs ?? 0,
    });

    return (
        <SearchPopover
            activeIndex={activeSearchIndex}
            anchorRef={searchOverlayRef}
            contentRef={searchPanelRef}
            groups={groupedSearchResults.map(({ results, type }) => ({
                items: results.map(({ result }) =>
                    searchPanelItem(result, query, language, t),
                ),
                label: t(`librarySearch.types.${type}`),
                type,
            }))}
            id={LIBRARY_SEARCH_DIALOG_ID}
            idPrefix={LIBRARY_SEARCH_ID_PREFIX}
            indexing={
                searchIndexing && {
                    completed: searchIndexing.completedJobs,
                    total: searchIndexing.totalJobs,
                }
            }
            inputRef={searchInputRef}
            label={t("librarySearch.dialogLabel")}
            labels={{
                clear: t("librarySearch.clearSearch"),
                error: t("librarySearch.error"),
                indexing: indexingLabel,
                loading: t("librarySearch.loading"),
                noQuery: t("librarySearch.noQuery"),
                noResults:
                    language === "en" ? (
                        <>
                            No content found for &quot;
                            <strong>{query.trim()}</strong>&quot;
                        </>
                    ) : (
                        <>
                            没有找到与「<strong>{query.trim()}</strong>
                            」相关的内容
                        </>
                    ),
                placeholder: t(
                    searchPanelState === "no-query"
                        ? "librarySearch.placeholder"
                        : "librarySearch.shortPlaceholder",
                ),
                results: t("librarySearch.resultsLabel"),
                retry: t("librarySearch.retry"),
                scope: t("librarySearch.scopeLegend"),
                search: t("librarySearch.placeholder"),
            }}
            onClear={() => {
                onQueryChange("");
                focusSearchInput();
            }}
            onInputKeyDown={handleLibrarySearchKeyDown}
            onQueryChange={onQueryChange}
            onRetry={() => {
                setSearchRetry((value) => value + 1);
                focusSearchInput();
            }}
            onScopeChange={(scope) => {
                setSearchScope(scope);
                focusSearchInput();
            }}
            onSelect={(index) => {
                const selected = flatSearchResults[index]?.result;
                if (selected) applyLibrarySearchResult(selected);
            }}
            open={open}
            query={query}
            scope={searchScope}
            scopes={SEARCH_SCOPES.map((value) => ({
                label:
                    value === "all"
                        ? t("librarySearch.scopes.all")
                        : t(`librarySearch.types.${value}`),
                value,
            }))}
            state={searchPanelState}
            trigger={
                <TitlebarSearchButton
                    ref={searchTriggerRef}
                    shortcut="⌘K"
                    aria-label={t("librarySearch.openSearch")}
                    aria-expanded={open}
                    aria-haspopup="dialog"
                    aria-controls={open ? LIBRARY_SEARCH_DIALOG_ID : undefined}
                    data-control="dashboard-search"
                    data-state={open ? "open" : "closed"}
                    onClick={() =>
                        open ? closeAndRestoreFocus() : onOpenChange(true)
                    }
                >
                    {t("librarySearch.placeholder")}
                </TitlebarSearchButton>
            }
        />
    );
}
