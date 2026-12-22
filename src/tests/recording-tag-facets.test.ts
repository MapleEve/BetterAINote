import { describe, expect, it } from "vitest";
import {
    applyRecordingTagAssignmentToFacets,
    applyRecordingTagCatalogToFacets,
    type RecordingListFacets,
} from "@/features/dashboard/recording-list-controller";
import type { RecordingTag } from "@/lib/recording-tags";

const review: RecordingTag = {
    color: "blue",
    icon: "grid",
    id: "tag-review",
    name: "Review",
};
const followUp: RecordingTag = {
    color: "orange",
    icon: "clock",
    id: "tag-follow-up",
    name: "Follow up",
};

const facets: RecordingListFacets = {
    favorites: null,
    sources: null,
    tags: {
        all: 5,
        items: [{ ...review, count: 2 }],
        untagged: 3,
    },
    timeline: { all: 5, earlier: 5, last7: 0, today: 0, yesterday: 0 },
};

describe("recording tag facet reconciliation", () => {
    it("moves an untagged recording into a new tag facet", () => {
        expect(
            applyRecordingTagAssignmentToFacets(facets, [], [followUp])?.tags,
        ).toEqual({
            all: 5,
            items: [
                { ...review, count: 2 },
                { ...followUp, count: 1 },
            ],
            untagged: 2,
        });
    });

    it("drops facets that reach zero and counts recordings that become untagged", () => {
        const single = {
            ...facets,
            tags: { ...facets.tags, items: [{ ...review, count: 1 }] },
        };
        expect(
            applyRecordingTagAssignmentToFacets(single, [review], [])?.tags,
        ).toEqual({ all: 5, items: [], untagged: 4 });
        expect(applyRecordingTagAssignmentToFacets(null, [], [review])).toBe(
            null,
        );
    });

    it("re-labels renamed tags and removes deleted ones", () => {
        expect(
            applyRecordingTagCatalogToFacets(facets, [
                { ...review, color: "red", icon: "star", name: "Reviewed" },
            ])?.tags.items,
        ).toEqual([
            {
                color: "red",
                count: 2,
                icon: "star",
                id: "tag-review",
                name: "Reviewed",
            },
        ]);
        expect(
            applyRecordingTagCatalogToFacets(facets, [])?.tags.items,
        ).toEqual([]);
        expect(applyRecordingTagCatalogToFacets(null, [])).toBe(null);
    });
});
