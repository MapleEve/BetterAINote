import { describe, expect, it } from "vitest";
import { resolveSelectedTagFilterAvailability } from "@/features/dashboard/filter-state";

const catalog = [
    { id: "tag-product", name: "产品周会" },
    { id: "tag-customer", name: "客户访谈" },
];

describe("dashboard selected tag filter availability", () => {
    it("treats non-tag and listed tag filters as listed", () => {
        expect(
            resolveSelectedTagFilterAvailability("all", ["all"], null),
        ).toEqual({ kind: "listed" });
        expect(
            resolveSelectedTagFilterAvailability("untagged", ["all"], catalog),
        ).toEqual({ kind: "listed" });
        expect(
            resolveSelectedTagFilterAvailability(
                "tag:tag-product",
                ["all", "tag:tag-product"],
                null,
            ),
        ).toEqual({ kind: "listed" });
    });

    it("keeps an unassigned but existing tag as an empty filter", () => {
        expect(
            resolveSelectedTagFilterAvailability(
                "tag:tag-customer",
                ["all", "tag:tag-product"],
                catalog,
            ),
        ).toEqual({ kind: "empty", label: "客户访谈" });
    });

    it("waits for the catalog before deciding and falls back only for deleted tags", () => {
        expect(
            resolveSelectedTagFilterAvailability(
                "tag:tag-customer",
                ["all"],
                null,
            ),
        ).toEqual({ kind: "pending" });
        expect(
            resolveSelectedTagFilterAvailability(
                "tag:tag-deleted",
                ["all"],
                catalog,
            ),
        ).toEqual({ kind: "missing" });
    });
});
