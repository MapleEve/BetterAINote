import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    LIBRARY_SEARCH_DEBOUNCE_MS,
    LIBRARY_SEARCH_INDEXING_MAX_FAILURES,
    LIBRARY_SEARCH_INDEXING_POLL_MS,
    type LibrarySearchOutcome,
    startLibrarySearch,
} from "@/features/dashboard/components/library-search-request";

const RESULT = {
    body: "Alpha",
    entityId: "rec-1",
    entityType: "recording",
    recordingId: "rec-1",
    source: null,
    speaker: null,
    title: "Alpha",
};

function indexing(completedJobs: number) {
    return {
        indexing: {
            active: true,
            completedJobs,
            indexingJobs: 1,
            pendingJobs: 2 - completedJobs,
            totalJobs: 3,
        },
        results: [],
    };
}

describe("library search request", () => {
    const fetchMock = vi.fn<typeof fetch>();
    let outcomes: LibrarySearchOutcome[];
    const search = (
        query: string,
        scope: Parameters<typeof startLibrarySearch>[0]["scope"] = "all",
    ) =>
        startLibrarySearch({
            onUpdate: (outcome) => outcomes.push(outcome),
            query,
            scope,
        });

    beforeEach(() => {
        vi.useFakeTimers();
        vi.stubGlobal("fetch", fetchMock);
        fetchMock.mockReset();
        outcomes = [];
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    it("sends only the last search of a burst of edits", async () => {
        fetchMock.mockImplementation(async () =>
            Response.json({ results: [RESULT] }),
        );
        search("Al")();
        search("Alp")();
        search("Alpha", "transcript");
        await vi.advanceTimersByTimeAsync(LIBRARY_SEARCH_DEBOUNCE_MS);

        expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
            "/api/search?q=Alpha&limit=8&type=transcript",
        ]);
        expect(outcomes).toEqual([{ results: [RESULT], status: "results" }]);
    });

    it("drops a slow response once a newer search has started", async () => {
        const answers: ((response: Response) => void)[] = [];
        fetchMock.mockImplementation(
            () => new Promise((resolve) => answers.push(resolve)),
        );
        const cancel = search("old");
        await vi.advanceTimersByTimeAsync(LIBRARY_SEARCH_DEBOUNCE_MS);
        cancel();
        search("new");
        await vi.advanceTimersByTimeAsync(LIBRARY_SEARCH_DEBOUNCE_MS);

        answers[1](Response.json({ results: [RESULT] }));
        await vi.advanceTimersByTimeAsync(0);
        answers[0](Response.json({ results: [] }));
        await vi.advanceTimersByTimeAsync(0);

        expect(fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(true);
        expect(outcomes).toEqual([{ results: [RESULT], status: "results" }]);
    });

    it("follows an index rebuild and ends with results for the same search", async () => {
        fetchMock
            .mockResolvedValueOnce(Response.json(indexing(0)))
            .mockResolvedValueOnce(Response.json(indexing(2)))
            .mockResolvedValueOnce(Response.json({ results: [RESULT] }));
        search("Alpha", "tag");
        await vi.advanceTimersByTimeAsync(
            LIBRARY_SEARCH_DEBOUNCE_MS + 10 * LIBRARY_SEARCH_INDEXING_POLL_MS,
        );

        expect(outcomes).toEqual([
            { progress: indexing(0).indexing, status: "indexing" },
            { progress: indexing(2).indexing, status: "indexing" },
            { results: [RESULT], status: "results" },
        ]);
        expect(new Set(fetchMock.mock.calls.map(([url]) => url))).toEqual(
            new Set(["/api/search?q=Alpha&limit=8&type=tag"]),
        );
        expect(fetchMock).toHaveBeenCalledTimes(3);
    });

    it("keeps following a rebuild that briefly locks the database", async () => {
        const locked = () => new Response("{}", { status: 500 });
        fetchMock
            .mockResolvedValueOnce(Response.json(indexing(0)))
            .mockResolvedValueOnce(locked())
            .mockResolvedValueOnce(locked())
            .mockResolvedValueOnce(Response.json({ results: [RESULT] }));
        search("Alpha");
        await vi.advanceTimersByTimeAsync(
            LIBRARY_SEARCH_DEBOUNCE_MS + 4 * LIBRARY_SEARCH_INDEXING_POLL_MS,
        );

        expect(outcomes.map((outcome) => outcome.status)).toEqual([
            "indexing",
            "results",
        ]);
    });

    it("reports an error once polling keeps failing", async () => {
        fetchMock.mockResolvedValueOnce(Response.json(indexing(0)));
        fetchMock.mockImplementation(
            async () => new Response("{}", { status: 500 }),
        );
        search("Alpha");
        await vi.advanceTimersByTimeAsync(
            LIBRARY_SEARCH_DEBOUNCE_MS + 20 * LIBRARY_SEARCH_INDEXING_POLL_MS,
        );

        expect(outcomes.map((outcome) => outcome.status)).toEqual([
            "indexing",
            "error",
        ]);
        expect(fetchMock).toHaveBeenCalledTimes(
            2 + LIBRARY_SEARCH_INDEXING_MAX_FAILURES,
        );
    });

    it("stops polling when cancelled", async () => {
        fetchMock.mockImplementation(async () => Response.json(indexing(0)));
        const cancel = search("Alpha");
        await vi.advanceTimersByTimeAsync(LIBRARY_SEARCH_DEBOUNCE_MS);
        cancel();
        await vi.advanceTimersByTimeAsync(5 * LIBRARY_SEARCH_INDEXING_POLL_MS);

        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(outcomes).toHaveLength(1);
    });

    it("reports failed responses and network errors, but not a cancelled request", async () => {
        fetchMock.mockResolvedValueOnce(new Response("{}", { status: 500 }));
        search("Alpha");
        await vi.advanceTimersByTimeAsync(LIBRARY_SEARCH_DEBOUNCE_MS);
        fetchMock.mockRejectedValueOnce(new TypeError("offline"));
        search("Alpha");
        await vi.advanceTimersByTimeAsync(LIBRARY_SEARCH_DEBOUNCE_MS);
        expect(outcomes).toEqual([{ status: "error" }, { status: "error" }]);

        fetchMock.mockImplementationOnce(
            (_url, init) =>
                new Promise((_resolve, reject) => {
                    init?.signal?.addEventListener("abort", () =>
                        reject(new DOMException("Aborted", "AbortError")),
                    );
                }),
        );
        const cancel = search("Alpha");
        await vi.advanceTimersByTimeAsync(LIBRARY_SEARCH_DEBOUNCE_MS);
        cancel();
        await vi.advanceTimersByTimeAsync(0);
        expect(outcomes).toHaveLength(2);
    });
});
