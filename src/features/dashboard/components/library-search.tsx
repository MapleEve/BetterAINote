"use client";

import { Columns2, Search, X } from "lucide-react";
import {
    type KeyboardEvent as ReactKeyboardEvent,
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
} from "react";
import { useLanguage } from "@/components/language-provider";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
    InputGroup,
    InputGroupAddon,
    InputGroupButton,
    InputGroupInput,
} from "@/components/ui/input-group";
import { Progress } from "@/components/ui/progress";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
    type LibrarySearchOutcome,
    type SearchResult,
    type SearchResultType,
    type SearchScope,
    startLibrarySearch,
} from "@/features/dashboard/components/library-search-request";
import {
    recordingListTagChipClassName,
    recordingListTagColorClassName,
} from "@/features/dashboard/components/recording-list";
import { getSourceProviderLabel } from "@/lib/data-sources/presentation";
import type { UiLanguage } from "@/lib/i18n";
import { cn } from "@/lib/utils";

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

const SEARCH_SCOPES: { value: SearchScope; label: string }[] = [
    { value: "all", label: "全部" },
    { value: "recording", label: "录音" },
    { value: "transcript", label: "逐字稿" },
    { value: "speaker", label: "说话人" },
    { value: "tag", label: "标签" },
];
const SEARCH_RESULT_TYPES: SearchResultType[] = [
    "recording",
    "transcript",
    "speaker",
    "tag",
];
const NO_SEARCH_RESULTS: SearchResult[] = [];
const LIBRARY_SEARCH_DIALOG_ID = "library-search-dialog";
const LIBRARY_SEARCH_RESULTS_ID = "library-search-results";

function librarySearchResultId(index: number) {
    return `library-search-result-${index}`;
}

function formatLibrarySearchTimestamp(valueMs: number | null | undefined) {
    if (valueMs == null || !Number.isFinite(valueMs)) {
        return "--";
    }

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
    if (result.entityType === "tag" || result.entityType === "speaker") {
        return "filter";
    }
    return result.recordingId ? "open" : "disabled";
}

function searchResultFilterLabel(result: SearchResult) {
    if (result.entityType === "speaker") {
        return result.speaker || result.title || result.body;
    }
    return result.title || result.tags?.[0] || result.body;
}

function searchResultTitle(result: SearchResult, t: Translator) {
    if (result.entityType === "transcript") {
        return (
            result.body || result.title || t("librarySearch.types.transcript")
        );
    }

    return (
        result.title ||
        result.body ||
        result.speaker ||
        result.tags?.[0] ||
        t("librarySearch.untitledResult")
    );
}

function searchResultMeta(
    result: SearchResult,
    language: UiLanguage,
    t: Translator,
) {
    if (result.entityType === "transcript") {
        const timestamp = formatLibrarySearchTimestamp(result.startMs);
        return `${result.title || t("librarySearch.types.transcript")} · ${timestamp}`;
    }
    if (result.entityType === "tag") {
        return result.body || result.tags?.[0] || t("librarySearch.types.tag");
    }
    if (result.entityType === "speaker") {
        return (
            result.body || result.speaker || t("librarySearch.types.speaker")
        );
    }
    if (result.source) return getSourceProviderLabel(result.source, language);
    return result.body || t("librarySearch.types.recording");
}

function highlightSearchText(value: string, query: string) {
    const needle = query.trim();
    if (!needle) return value;
    const lowerValue = value.toLocaleLowerCase();
    const lowerNeedle = needle.toLocaleLowerCase();
    const index = lowerValue.indexOf(lowerNeedle);
    if (index < 0) return value;

    return (
        <>
            {value.slice(0, index)}
            <mark className="rounded-[3px] bg-primary/22 px-0.5 text-primary">
                {value.slice(index, index + needle.length)}
            </mark>
            {value.slice(index + needle.length)}
        </>
    );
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
                .getElementById(librarySearchResultId(activeSearchIndex))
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
            if (!searchOverlayRef.current?.contains(target)) {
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

    return (
        <div
            className="relative inline-flex size-8 items-center justify-center p-0"
            ref={searchOverlayRef}
        >
            <Button
                ref={searchTriggerRef}
                variant="ghost"
                size="icon-sm"
                className="relative"
                type="button"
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
                <Search aria-hidden="true" />
            </Button>
            {open ? (
                <Card
                    hasNoPadding
                    variant="default"
                    className="absolute right-0 top-[calc(100%+8px)] z-50 flex max-h-[540px] w-[460px] max-w-[calc(100vw-32px)] flex-col gap-0 rounded-[12px] bg-[var(--card-popover-bg)] backdrop-blur-none [box-shadow:var(--card-popover-shadow)] min-[641px]:max-[860px]:fixed min-[641px]:max-[860px]:left-3 min-[641px]:max-[860px]:right-auto min-[641px]:max-[860px]:top-[72px] min-[641px]:max-[860px]:box-border min-[641px]:max-[860px]:max-h-[calc(100dvh-96px)] min-[641px]:max-[860px]:w-[min(460px,calc(100vw-24px))] min-[641px]:max-[860px]:max-w-[calc(100vw-24px)] max-[640px]:fixed max-[640px]:left-3 max-[640px]:right-3 max-[640px]:top-[72px] max-[640px]:box-border max-[640px]:max-h-[calc(100dvh-96px)] max-[640px]:w-[calc(100vw-24px)] max-[640px]:min-w-0 max-[640px]:max-w-none"
                    data-panel="library-search"
                    data-state={searchPanelState}
                    id={LIBRARY_SEARCH_DIALOG_ID}
                    role="dialog"
                    aria-label={t("librarySearch.dialogLabel")}
                >
                    <InputGroup
                        variant="default"
                        className="h-[49px] min-h-[49px] gap-2 rounded-none border-x-0 border-t-0 border-b border-border bg-transparent px-3 py-2 shadow-none focus-within:border-border focus-within:ring-0"
                    >
                        <InputGroupAddon
                            align="inline-start"
                            className="p-0 text-muted-foreground group-data-[disabled=true]/input-group:opacity-100 has-[>button]:m-0"
                        >
                            <Search
                                aria-hidden="true"
                                className="!size-[15px]"
                                size={15}
                                strokeWidth={1.8}
                            />
                        </InputGroupAddon>
                        <InputGroupInput
                            variant="default"
                            className="h-8 min-w-0 px-1 py-0 text-[13.5px] leading-[1.35] font-medium md:text-[13.5px]"
                            data-control="library-search-input"
                            data-state={searchPanelState}
                            ref={searchInputRef}
                            value={query}
                            role="combobox"
                            aria-autocomplete="list"
                            aria-controls={LIBRARY_SEARCH_RESULTS_ID}
                            aria-expanded={true}
                            aria-activedescendant={
                                flatSearchResults.length > 0
                                    ? librarySearchResultId(activeSearchIndex)
                                    : undefined
                            }
                            aria-disabled={searchPanelState === "indexing"}
                            aria-label={t("librarySearch.placeholder")}
                            autoComplete="off"
                            onChange={(event) =>
                                onQueryChange(event.target.value)
                            }
                            onKeyDown={handleLibrarySearchKeyDown}
                            placeholder={t(
                                searchPanelState === "no-query"
                                    ? "librarySearch.placeholder"
                                    : "librarySearch.shortPlaceholder",
                            )}
                            readOnly={searchPanelState === "indexing"}
                        />
                        {query.trim() && searchPanelState !== "indexing" ? (
                            <InputGroupButton
                                variant="ghost"
                                size="icon-xs"
                                className="text-muted-foreground"
                                aria-label={t("librarySearch.clearSearch")}
                                onClick={() => {
                                    onQueryChange("");
                                    window.setTimeout(() => {
                                        searchInputRef.current?.focus({
                                            preventScroll: true,
                                        });
                                    }, 0);
                                }}
                            >
                                <X
                                    aria-hidden="true"
                                    className="!size-3"
                                    size={12}
                                />
                            </InputGroupButton>
                        ) : null}
                    </InputGroup>
                    <ToggleGroup
                        type="single"
                        layout="default"
                        variant="outline"
                        size="sm"
                        className="min-h-[39px] w-full flex-wrap gap-[6px] rounded-none border-b border-border bg-muted px-3 py-2 dark:bg-white/2"
                        data-control="library-search-scope"
                        value={searchScope}
                        spacing={1.6}
                        aria-label={t("librarySearch.scopeLegend")}
                        onValueChange={(value) => {
                            if (!value) return;
                            setSearchScope(value as SearchScope);
                            window.setTimeout(() => {
                                searchInputRef.current?.focus({
                                    preventScroll: true,
                                });
                            }, 0);
                        }}
                    >
                        {SEARCH_SCOPES.map((item) => (
                            <ToggleGroupItem
                                key={item.value}
                                value={item.value}
                                data-scope={item.value}
                                aria-pressed={item.value === searchScope}
                                className="h-[22px] rounded-full border-transparent bg-transparent px-2.5 text-[11.5px] leading-none text-muted-foreground shadow-none hover:bg-card data-[state=on]:border-primary/36 data-[state=on]:bg-primary/12 data-[state=on]:text-primary dark:data-[state=on]:bg-primary/16"
                                disabled={searchPanelState === "indexing"}
                            >
                                {item.value === "all"
                                    ? t("librarySearch.scopes.all")
                                    : t(`librarySearch.types.${item.value}`)}
                            </ToggleGroupItem>
                        ))}
                    </ToggleGroup>
                    <CardContent className="min-h-0 flex-1 overflow-y-auto px-1.5 pt-1.5 pb-2">
                        {searchPanelState === "indexing" ? (
                            <div
                                className="flex items-center gap-2.5 px-4 py-3.5 text-muted-foreground"
                                data-part="library-search-indexing"
                                data-state="indexing"
                                aria-live="polite"
                            >
                                <Progress
                                    aria-label={t("librarySearch.indexing", {
                                        completed:
                                            searchIndexing?.completedJobs ?? 0,
                                        total: searchIndexing?.totalJobs ?? 0,
                                    })}
                                    aria-valuetext={t(
                                        "librarySearch.indexing",
                                        {
                                            completed:
                                                searchIndexing?.completedJobs ??
                                                0,
                                            total:
                                                searchIndexing?.totalJobs ?? 0,
                                        },
                                    )}
                                    className="h-1 min-w-0 flex-1 bg-[color-mix(in_srgb,var(--signal-info)_16%,transparent)]"
                                    indicatorClassName={cn(
                                        "bg-[var(--signal-info)]",
                                        !searchIndexing?.totalJobs &&
                                            "animate-pulse",
                                    )}
                                    {...(searchIndexing?.totalJobs
                                        ? {}
                                        : { "aria-valuenow": undefined })}
                                    max={searchIndexing?.totalJobs || 100}
                                    value={
                                        searchIndexing?.totalJobs
                                            ? searchIndexing.completedJobs
                                            : 100
                                    }
                                />
                                <div className="px-4 py-[22px] text-center text-[12.5px] leading-[1.55] font-medium text-muted-foreground">
                                    {t("librarySearch.indexing", {
                                        completed:
                                            searchIndexing?.completedJobs ?? 0,
                                        total: searchIndexing?.totalJobs ?? 0,
                                    })}
                                </div>
                            </div>
                        ) : searchPanelState === "loading" ? (
                            <div
                                className="block text-muted-foreground"
                                aria-live="polite"
                            >
                                <div className="px-4 py-[22px] text-center text-[12.5px] leading-[1.55] font-medium text-muted-foreground after:ml-1 after:content-['·']">
                                    {t("librarySearch.loading")}
                                </div>
                            </div>
                        ) : searchPanelState === "error" ? (
                            <Alert
                                variant="destructive"
                                density="default"
                                layout="centered"
                                className="gap-2 rounded-none border-0 bg-transparent px-4 py-[18px] shadow-none"
                            >
                                <AlertTitle
                                    density="default"
                                    className="line-clamp-none min-h-0 text-center text-[12.5px] leading-[1.55] font-medium tracking-normal text-destructive"
                                >
                                    {t("librarySearch.error")}
                                </AlertTitle>
                                <Button
                                    variant="ghost"
                                    size="xs"
                                    className="h-[26px] rounded-[7px] px-2.5 font-semibold text-[var(--fg-secondary)]"
                                    type="button"
                                    onClick={() => {
                                        setSearchRetry((value) => value + 1);
                                        window.setTimeout(() => {
                                            searchInputRef.current?.focus({
                                                preventScroll: true,
                                            });
                                        }, 0);
                                    }}
                                >
                                    {t("librarySearch.retry")}
                                </Button>
                            </Alert>
                        ) : flatSearchResults.length > 0 ? (
                            <div
                                className="flex flex-col"
                                id={LIBRARY_SEARCH_RESULTS_ID}
                                role="listbox"
                                aria-label={t("librarySearch.dialogLabel")}
                            >
                                {groupedSearchResults.map((group) => (
                                    <fieldset
                                        className="flex flex-col gap-0.5 px-1 py-1.5 [&+&]:mt-1 [&+&]:border-t [&+&]:border-border [&+&]:pt-2"
                                        key={group.type}
                                        aria-labelledby={`library-search-group-${group.type}`}
                                    >
                                        <legend
                                            className="float-left w-full px-1.5 py-1 font-mono text-[10.5px] leading-none font-semibold tracking-[0.08em] text-muted-foreground uppercase"
                                            id={`library-search-group-${group.type}`}
                                        >
                                            {t(
                                                `librarySearch.types.${group.type}`,
                                            )}
                                        </legend>
                                        {group.results.map(
                                            ({ index, result }) => {
                                                const title = searchResultTitle(
                                                    result,
                                                    t,
                                                );
                                                const meta = searchResultMeta(
                                                    result,
                                                    language,
                                                    t,
                                                );
                                                const action =
                                                    searchResultAction(result);
                                                return (
                                                    <Button
                                                        variant="ghost"
                                                        size="default"
                                                        className="h-auto w-full flex-col items-start justify-start gap-0.5 rounded-[8px] px-2.5 py-2 text-left whitespace-normal hover:bg-muted aria-selected:bg-muted"
                                                        type="button"
                                                        key={`${result.entityType}:${result.entityId}`}
                                                        id={librarySearchResultId(
                                                            index,
                                                        )}
                                                        data-control="library-search-result"
                                                        data-result-type={
                                                            result.entityType
                                                        }
                                                        data-result-index={
                                                            index
                                                        }
                                                        role="option"
                                                        aria-selected={
                                                            index ===
                                                            activeSearchIndex
                                                        }
                                                        aria-disabled={
                                                            action ===
                                                            "disabled"
                                                        }
                                                        onClick={() =>
                                                            applyLibrarySearchResult(
                                                                result,
                                                            )
                                                        }
                                                    >
                                                        {result.entityType ===
                                                        "tag" ? (
                                                            <Badge
                                                                variant="outline"
                                                                className={cn(
                                                                    recordingListTagChipClassName,
                                                                    recordingListTagColorClassName[
                                                                        result.tagColor ??
                                                                            "slate"
                                                                    ],
                                                                    "max-w-none",
                                                                )}
                                                                data-tag-color={
                                                                    result.tagColor
                                                                }
                                                            >
                                                                <Columns2
                                                                    className="!size-[11px]"
                                                                    aria-hidden="true"
                                                                    size={11}
                                                                    strokeWidth={
                                                                        2
                                                                    }
                                                                />
                                                                {highlightSearchText(
                                                                    title,
                                                                    query,
                                                                )}
                                                            </Badge>
                                                        ) : (
                                                            <span className="text-[13px] leading-[1.4] font-semibold text-foreground">
                                                                {highlightSearchText(
                                                                    title,
                                                                    query,
                                                                )}
                                                            </span>
                                                        )}
                                                        <span className="font-mono text-[11.5px] leading-[1.4] font-medium tracking-[0.02em] text-muted-foreground">
                                                            {meta}
                                                        </span>
                                                    </Button>
                                                );
                                            },
                                        )}
                                    </fieldset>
                                ))}
                            </div>
                        ) : (
                            <div
                                className="block text-muted-foreground"
                                aria-live="polite"
                            >
                                {query.trim() ? (
                                    <div className="px-4 py-[22px] text-center text-[12.5px] leading-[1.55] font-medium text-muted-foreground">
                                        {language === "en" ? (
                                            <>
                                                {'No content found for "'}
                                                <span className="font-semibold text-foreground">
                                                    {query.trim()}
                                                </span>
                                                {'"'}
                                            </>
                                        ) : (
                                            <>
                                                {"没有找到与「"}
                                                <span className="font-semibold text-foreground">
                                                    {query.trim()}
                                                </span>
                                                {"」相关的内容"}
                                            </>
                                        )}
                                    </div>
                                ) : (
                                    <div className="px-4 py-[22px] text-center text-[12.5px] leading-[1.55] font-medium text-muted-foreground">
                                        {t("librarySearch.noQuery")}
                                    </div>
                                )}
                            </div>
                        )}
                    </CardContent>
                </Card>
            ) : null}
        </div>
    );
}
