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

/**
 * Runs one debounced search. While the server reports an index rebuild, the
 * same search repeats until it returns results. Calling the returned function
 * cancels the pending request and the polling; no update follows it.
 */
export function startLibrarySearch(input: {
    query: string;
    scope: SearchScope;
    onUpdate: (outcome: LibrarySearchOutcome) => void;
}) {
    const params = new URLSearchParams({ q: input.query, limit: "8" });
    if (input.scope !== "all") params.set("type", input.scope);
    const controller = new AbortController();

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
        if (outcome.status === "indexing") {
            timer = setTimeout(run, LIBRARY_SEARCH_INDEXING_POLL_MS);
        }
        input.onUpdate(outcome);
    }

    let timer = setTimeout(run, LIBRARY_SEARCH_DEBOUNCE_MS);
    return () => {
        controller.abort();
        clearTimeout(timer);
    };
}
