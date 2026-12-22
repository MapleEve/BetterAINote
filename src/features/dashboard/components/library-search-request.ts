import type { RecordingTagColor, RecordingTagIcon } from "@/lib/recording-tags";

export type SearchResultType = "recording" | "transcript" | "speaker" | "tag";
export type SearchScope = "all" | SearchResultType;
export type SearchResult = {
    entityType: SearchResultType;
    entityId: string;
    recordingId: string | null;
    title: string | null;
    body: string;
    speaker: string | null;
    source: string | null;
    tags?: string[];
    recording?: { title: string; durationMs: number; startTime: string };
    recordingCount?: number;
    sourceCount?: number;
    segmentCount?: number;
    tagColor?: RecordingTagColor;
    tagIcon?: RecordingTagIcon;
    startMs?: number | null;
    endMs?: number | null;
};
export type SearchIndexingProgress = {
    active: boolean;
    pendingJobs: number;
    indexingJobs: number;
    completedJobs: number;
    totalJobs: number;
};
export type LibrarySearchOutcome =
    | { status: "results"; results: SearchResult[] }
    | { status: "indexing"; progress: SearchIndexingProgress }
    | { status: "error" };

export const LIBRARY_SEARCH_DEBOUNCE_MS = 180;
export const LIBRARY_SEARCH_INDEXING_POLL_MS = 2000;
export const LIBRARY_SEARCH_INDEXING_MAX_FAILURES = 5;

/**
 * Runs one debounced search. While the server reports an index rebuild, the
 * same search repeats until it returns results. The rebuild can lock the
 * database, so a few failed polls in a row do not end it. Calling the returned
 * function cancels the pending request and the polling; no update follows it.
 */
export function startLibrarySearch(input: {
    query: string;
    scope: SearchScope;
    onUpdate: (outcome: LibrarySearchOutcome) => void;
}) {
    const params = new URLSearchParams({ q: input.query, limit: "8" });
    if (input.scope !== "all") params.set("type", input.scope);
    const controller = new AbortController();
    let toleratedFailures = 0;

    async function load(): Promise<LibrarySearchOutcome> {
        try {
            const response = await fetch(`/api/search?${params.toString()}`, {
                signal: controller.signal,
            });
            if (!response.ok) return { status: "error" };
            const data = (await response.json()) as {
                results?: SearchResult[];
                indexing?: SearchIndexingProgress;
            };
            return data.indexing?.active
                ? { status: "indexing", progress: data.indexing }
                : { status: "results", results: data.results ?? [] };
        } catch {
            return { status: "error" };
        }
    }

    async function run() {
        const outcome = await load();
        if (controller.signal.aborted) return;
        const retry = outcome.status === "error" && toleratedFailures > 0;
        if (outcome.status === "indexing") {
            toleratedFailures = LIBRARY_SEARCH_INDEXING_MAX_FAILURES;
        }
        if (retry) toleratedFailures -= 1;
        if (retry || outcome.status === "indexing") {
            timer = setTimeout(run, LIBRARY_SEARCH_INDEXING_POLL_MS);
        }
        if (!retry) input.onUpdate(outcome);
    }

    let timer = setTimeout(run, LIBRARY_SEARCH_DEBOUNCE_MS);
    return () => {
        controller.abort();
        clearTimeout(timer);
    };
}
