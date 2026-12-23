import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
    RecordingList,
    RecordingListControls,
    RecordingListPagination,
} from "@/features/dashboard/components/recording-list";
import {
    adaptRecordingListFacets,
    buildRecordingListQueryParams,
    getRecordingTimelineFilter,
    hasRecordingListFilter,
    reconcileRecordingSelection,
    sortRecordings,
    WIDEST_LIST_FILTER,
} from "@/features/dashboard/recording-list-controller";
import {
    isRecordingListUrlCurrent,
    readRecordingListUrlState,
    recordingListUrl,
} from "@/features/dashboard/recording-list-url-state";
import type { Recording } from "@/types/recording";

function recording(id: string, filename: string, startTime: string): Recording {
    return {
        audioUrl: null,
        duration: 60_000,
        filename,
        filesize: 1_024,
        hasAudio: false,
        id,
        providerDeviceId: "fixture-device",
        sourceProvider: "ticnote",
        sourceRecordingId: `source-${id}`,
        startTime,
        tags: [],
        upstreamDeleted: false,
    };
}

describe("dashboard recording list controller", () => {
    it("normalizes the locked global facet contract without inventing source facets", () => {
        expect(
            adaptRecordingListFacets({
                timeline: {
                    all: 24,
                    earlier: 6,
                    last7: 6,
                    today: 8,
                    yesterday: 4,
                },
                tags: {
                    all: 24,
                    untagged: 17,
                    items: [
                        {
                            color: "blue",
                            count: 5,
                            icon: "grid",
                            id: "alpha",
                            name: "Alpha",
                        },
                    ],
                },
            }),
        ).toEqual({
            favorites: null,
            sources: null,
            timeline: {
                all: 24,
                earlier: 6,
                last7: 6,
                today: 8,
                yesterday: 4,
            },
            tags: {
                all: 24,
                items: [
                    {
                        color: "blue",
                        count: 5,
                        icon: "grid",
                        id: "alpha",
                        name: "Alpha",
                    },
                ],
                untagged: 17,
            },
        });
        expect(adaptRecordingListFacets(undefined)).toBeNull();
    });

    it("keeps server source facets and drops non-finite provider counts", () => {
        expect(
            adaptRecordingListFacets({
                sources: { "dingtalk-a1": 5, plaud: "x", ticnote: 2 },
                tags: { all: 7, items: [], untagged: 7 },
                timeline: {
                    all: 7,
                    earlier: 0,
                    last7: 0,
                    today: 7,
                    yesterday: 0,
                },
            })?.sources,
        ).toEqual({ "dingtalk-a1": 5, ticnote: 2 });
    });

    it("adapts favorites totals and treats malformed counts as zero", () => {
        expect(
            adaptRecordingListFacets({
                favorites: { all: 24, tags: 6, transcribed: "x" },
            })?.favorites,
        ).toEqual({ all: 24, tags: 6, transcribed: 0 });
    });

    it("recognizes every query input that can hide a recording", () => {
        const open = {
            anchorRecordingId: "rec-1",
            favorite: "all",
            libraryFilter: null,
            listMode: "timeline",
            page: 3,
            pageSize: 50,
            selectedTagFilter: "all",
            sort: "newest",
            source: "all",
            timeline: "all",
        } satisfies Parameters<typeof buildRecordingListQueryParams>[0];
        const isFiltered = (changes: Partial<typeof open> | object) =>
            hasRecordingListFilter(
                buildRecordingListQueryParams({ ...open, ...changes }),
            );

        expect(isFiltered({})).toBe(false);
        for (const changes of [
            { source: "ticnote" },
            { favorite: "transcribed" },
            { libraryFilter: { label: "Alpha", type: "tag" } },
            { libraryFilter: { label: "Alpha", type: "speaker" } },
            { listMode: "tags", selectedTagFilter: "untagged" },
            { listMode: "tags", selectedTagFilter: "tag:one" },
            { timeline: "today" },
        ]) {
            expect(isFiltered(changes)).toBe(true);
        }
    });

    it("serializes only the active list dimension and every real query input", () => {
        const timeline = buildRecordingListQueryParams({
            anchorRecordingId: "rec-13",
            favorite: "transcribed",
            includeTranscript: true,
            libraryFilter: { label: "Speaker A", type: "speaker" },
            listMode: "timeline",
            page: 3,
            pageSize: 10,
            selectedTagFilter: "tag:ignored",
            sort: "oldest",
            source: "ticnote",
            timeline: "last7",
        });
        expect(Object.fromEntries(timeline)).toEqual({
            anchorRecordingId: "rec-13",
            favorite: "transcribed",
            includeTranscript: "1",
            page: "3",
            pageSize: "10",
            sort: "oldest",
            source: "ticnote",
            speaker: "Speaker A",
            timeline: "last7",
        });

        const tags = buildRecordingListQueryParams({
            favorite: "all",
            libraryFilter: null,
            listMode: "tags",
            page: 1,
            pageSize: 20,
            selectedTagFilter: "untagged",
            sort: "name",
            source: "all",
            timeline: "today",
        });
        expect(tags.get("untagged")).toBe("1");
        expect(tags.has("timeline")).toBe(false);
    });

    it("widens to everything the source has, whatever was narrowing it", () => {
        const base = {
            page: 1,
            pageSize: 10,
            sort: "newest",
            source: "ticnote",
        } as const;
        const widest = buildRecordingListQueryParams({
            ...base,
            ...WIDEST_LIST_FILTER,
        });
        expect(widest.get("source")).toBe("ticnote");
        widest.delete("source");
        expect(hasRecordingListFilter(widest)).toBe(false);
    });

    it("goes back to the whole list once an applied search filter is removed", () => {
        const list = (libraryFilter: { label: string; type: "tag" } | null) =>
            buildRecordingListQueryParams({
                favorite: "all",
                libraryFilter,
                listMode: "timeline",
                page: 1,
                pageSize: 10,
                selectedTagFilter: "all",
                sort: "newest",
                source: "all",
                timeline: "all",
            });
        const before = list(null).toString();
        const filtered = list({ label: "Weekly", type: "tag" });
        expect(filtered.get("tagName")).toBe("Weekly");
        expect(filtered.toString()).not.toBe(before);
        expect(list(null).toString()).toBe(before);
    });

    it("omits an empty recording anchor from list requests", () => {
        const params = buildRecordingListQueryParams({
            anchorRecordingId: "   ",
            favorite: "all",
            libraryFilter: null,
            listMode: "timeline",
            page: 1,
            pageSize: 10,
            selectedTagFilter: "all",
            sort: "newest",
            source: "all",
            timeline: "all",
        });

        expect(params.has("anchorRecordingId")).toBe(false);
    });

    it("keeps calendar buckets, stable sorting, and selection deterministic", () => {
        const now = new Date(2026, 7, 14, 12);
        expect(getRecordingTimelineFilter("2026-08-14T01:00:00", now)).toBe(
            "today",
        );
        expect(getRecordingTimelineFilter("2026-08-13T23:00:00", now)).toBe(
            "yesterday",
        );
        expect(getRecordingTimelineFilter("2026-08-08T23:00:00", now)).toBe(
            "last7",
        );
        expect(getRecordingTimelineFilter("2026-08-06T23:00:00", now)).toBe(
            "earlier",
        );

        const tied = [
            recording("b", "10 review", "2026-08-14T08:00:00.000Z"),
            recording("a", "2 review", "2026-08-14T08:00:00.000Z"),
        ];
        expect(
            sortRecordings(tied, "newest", "en").map((item) => item.id),
        ).toEqual(["a", "b"]);
        expect(
            sortRecordings(tied, "name", "en").map((item) => item.id),
        ).toEqual(["b", "a"]);
        expect(
            sortRecordings(tied, "oldest", "en").map((item) => item.id),
        ).toEqual(["a", "b"]);
        expect(
            reconcileRecordingSelection({
                currentId: "b",
                recordingIds: ["a", "b"],
                requestedId: "a",
            }),
        ).toBe("a");
        expect(
            reconcileRecordingSelection({
                currentId: null,
                recordingIds: [],
                requestedId: null,
            }),
        ).toBeNull();
    });
});

describe("dashboard recording list URL and semantic surfaces", () => {
    it("round-trips page/detail state while preserving unrelated filters", () => {
        expect(readRecordingListUrlState("?page=2&recording=rec-a")).toEqual({
            detailOpen: true,
            page: 2,
            recordingId: "rec-a",
        });
        const next = recordingListUrl({
            currentUrl: "/dashboard?source=ticnote#library",
            detailOpen: true,
            page: 4,
            recordingId: "rec-a",
        });
        expect(next).toBe(
            "/dashboard?source=ticnote&page=4&recording=rec-a#library",
        );
        expect(isRecordingListUrlCurrent(next, next)).toBe(true);
        expect(
            recordingListUrl({
                currentUrl: next,
                detailOpen: false,
                page: 1,
                recordingId: null,
            }),
        ).toBe("/dashboard?source=ticnote#library");
    });

    it("renders native controls, rich rows, selected semantics, and pagination boundaries", () => {
        const controls = renderToStaticMarkup(
            React.createElement(RecordingListControls, {
                language: "en",
                listMode: "timeline",
                onListModeChange: () => {},
                onTagFilterChange: () => {},
                onTagFilterOpenChange: () => {},
                onTimelineFilterChange: () => {},
                selectedTagFilter: "all",
                tagFilterOpen: false,
                tagFilterOptions: [{ count: 24, label: "All", value: "all" }],
                tagFilterRef: () => {},
                timelineCounts: {
                    all: 24,
                    earlier: 6,
                    last7: 6,
                    today: 8,
                    yesterday: 4,
                },
                timelineFilter: "last7",
                visibleCount: 10,
            }),
        );
        expect(controls).toContain("Last 7 days");
        // One choice of several: exactly the active range is checked.
        const checkedFilters = [
            ...controls.matchAll(/<button(?=[^>]*role="radio")[^>]*>/g),
        ]
            .map(([tag]) => tag)
            .filter((tag) => tag.includes('aria-checked="true"'));
        expect(checkedFilters).toHaveLength(1);
        expect(checkedFilters[0]).toContain('data-filter="last7"');
        expect(controls).not.toContain("data-sot-control");

        const list = renderToStaticMarkup(
            React.createElement(RecordingList, {
                dateTimeFormat: "absolute",
                groups: [
                    {
                        entries: [
                            {
                                durationLabel: "01:00",
                                filename: "Fixture review",
                                id: "rec-a",
                                source: {
                                    label: "TicNote",
                                    provider: "ticnote",
                                },
                                startTime: "2026-08-14T08:00:00.000Z",
                                status: { label: "Updated", tone: "ok" },
                            },
                        ],
                        id: "today",
                        label: "Today",
                    },
                ],
                language: "en",
                onSelect: () => {},
                selectedId: "rec-a",
            }),
        );
        expect(list).toContain('data-recording-id="rec-a"');
        expect(list).toContain('aria-current="true"');
        expect(list).toContain('data-state="selected"');
        expect(list).toContain("Updated");

        const pagination = renderToStaticMarkup(
            React.createElement(RecordingListPagination, {
                currentPage: 1,
                language: "en",
                loaded: 10,
                onNext: () => {},
                onPrevious: () => {},
                total: 24,
                totalPages: 3,
            }),
        );
        expect(pagination).toContain("Previous");
        expect(pagination).toContain("disabled");
        expect(pagination).toContain("1 / 3");
        expect(pagination).not.toContain("Load more");
    });
});
