import { Search, X } from "lucide-react";
import type { KeyboardEventHandler, ReactNode, Ref } from "react";

import { Button } from "@/components/ui/button";
import { FilterChip, FilterChipGroup } from "@/components/ui/filter-chip";
import { IconButton } from "@/components/ui/icon-button";
import { Progress } from "@/components/ui/progress";
import styles from "./search-panel.module.css";
import {
    SearchResultRow,
    type SearchResultRowProps,
} from "./search-result-row";

export type SearchPanelState =
    | "no-query"
    | "loading"
    | "indexing"
    | "error"
    | "no-results"
    | "results";

export type SearchPanelItem = Pick<
    SearchResultRowProps,
    "kind" | "meta" | "tag" | "title" | "trailing"
> & { id: string };

export type SearchPanelProps<Scope extends string = string> = {
    /** Position of the keyboard selection, counted across all groups. */
    activeIndex: number;
    groups: { items: SearchPanelItem[]; label: string; type: string }[];
    indexing?: { completed: number; total: number } | null;
    inputRef?: Ref<HTMLInputElement>;
    /** Prefix of the element ids that link the field to its results. */
    idPrefix: string;
    labels: {
        clear: string;
        error: string;
        indexing: string;
        loading: string;
        noQuery: string;
        noResults: ReactNode;
        placeholder: string;
        results: string;
        retry: string;
        scope: string;
        search: string;
    };
    onClear: () => void;
    onInputKeyDown?: KeyboardEventHandler<HTMLInputElement>;
    onQueryChange: (query: string) => void;
    onRetry: () => void;
    onScopeChange: (scope: Scope) => void;
    onSelect: (index: number) => void;
    query: string;
    scope: Scope;
    scopes: { label: string; value: Scope }[];
    state: SearchPanelState;
};

export function searchResultElementId(idPrefix: string, index: number) {
    return `${idPrefix}-result-${index}`;
}

export function SearchPanel<Scope extends string>({
    activeIndex,
    groups,
    idPrefix,
    indexing,
    inputRef,
    labels,
    onClear,
    onInputKeyDown,
    onQueryChange,
    onRetry,
    onScopeChange,
    onSelect,
    query,
    scope,
    scopes,
    state,
}: SearchPanelProps<Scope>) {
    const listId = `${idPrefix}-results`;
    const busy = state === "indexing";
    let nextIndex = 0;

    return (
        <div className={styles.panel} data-state={state}>
            <div className={styles.field}>
                <Search aria-hidden="true" />
                <input
                    aria-activedescendant={
                        state === "results"
                            ? searchResultElementId(idPrefix, activeIndex)
                            : undefined
                    }
                    aria-autocomplete="list"
                    aria-controls={state === "results" ? listId : undefined}
                    aria-disabled={busy}
                    aria-expanded={state === "results"}
                    aria-label={labels.search}
                    autoComplete="off"
                    className={styles.input}
                    data-control="library-search-input"
                    onChange={(event) => onQueryChange(event.target.value)}
                    onKeyDown={onInputKeyDown}
                    placeholder={labels.placeholder}
                    readOnly={busy}
                    ref={inputRef}
                    role="combobox"
                    value={query}
                />
                {query.trim() && !busy ? (
                    <IconButton
                        aria-label={labels.clear}
                        onClick={onClear}
                        size="dismiss"
                    >
                        <X aria-hidden="true" />
                    </IconButton>
                ) : null}
            </div>
            <div className={styles.scopes}>
                <FilterChipGroup
                    aria-label={labels.scope}
                    data-control="library-search-scope"
                    onValueChange={onScopeChange}
                    value={scope}
                >
                    {scopes.map((item) => (
                        <FilterChip
                            data-scope={item.value}
                            disabled={busy}
                            key={item.value}
                            value={item.value}
                            variant="pill"
                        >
                            {item.label}
                        </FilterChip>
                    ))}
                </FilterChipGroup>
            </div>
            <div className={styles.results}>
                {state === "results" ? (
                    <div aria-label={labels.results} id={listId} role="listbox">
                        {groups.map((group) => (
                            // biome-ignore lint/a11y/useSemanticElements: a listbox may only contain groups and options
                            <div
                                aria-labelledby={`${idPrefix}-group-${group.type}`}
                                key={group.type}
                                role="group"
                            >
                                <div
                                    className={styles.groupLabel}
                                    id={`${idPrefix}-group-${group.type}`}
                                >
                                    {group.label}
                                </div>
                                {group.items.map(({ id, ...item }) => {
                                    const index = nextIndex++;
                                    return (
                                        <SearchResultRow
                                            {...item}
                                            active={index === activeIndex}
                                            data-control="library-search-result"
                                            data-result-index={index}
                                            id={searchResultElementId(
                                                idPrefix,
                                                index,
                                            )}
                                            key={id}
                                            onClick={() => onSelect(index)}
                                            query={query}
                                            // The field keeps the focus.
                                            tabIndex={-1}
                                        />
                                    );
                                })}
                            </div>
                        ))}
                    </div>
                ) : (
                    <div
                        aria-live="polite"
                        className={styles.message}
                        data-part="library-search-message"
                        data-state={state}
                    >
                        {state === "indexing" ? (
                            <>
                                <Progress
                                    className={styles.progress}
                                    label={labels.indexing}
                                    max={indexing?.total || undefined}
                                    size="sm"
                                    value={
                                        indexing?.total
                                            ? indexing.completed
                                            : undefined
                                    }
                                    valueText={labels.indexing}
                                />
                                <span>{labels.indexing}</span>
                            </>
                        ) : state === "loading" ? (
                            <span className={styles.loading}>
                                {labels.loading}
                            </span>
                        ) : state === "error" ? (
                            <>
                                <span role="alert">{labels.error}</span>
                                <Button
                                    onClick={onRetry}
                                    size="sm"
                                    type="button"
                                    variant="ghost"
                                >
                                    {labels.retry}
                                </Button>
                            </>
                        ) : state === "no-results" ? (
                            <span>{labels.noResults}</span>
                        ) : (
                            <span>{labels.noQuery}</span>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
}
