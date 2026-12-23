import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
    hasSourceSyncFailed,
    parseDashboardSourceFilter,
    resolveConnectedSourceStatus,
} from "@/features/dashboard/source-filter-state";

describe("dashboard source filter runtime state", () => {
    it("restores only known source filters", () => {
        expect(parseDashboardSourceFilter("iflyrec")).toBe("iflyrec");
        expect(parseDashboardSourceFilter("plaud")).toBe("plaud");
        expect(parseDashboardSourceFilter("unknown-provider")).toBe("all");
        expect(parseDashboardSourceFilter(null)).toBe("all");
    });

    it("distinguishes connected-empty from narrowed no-results", () => {
        expect(
            resolveConnectedSourceStatus({
                active: false,
                currentResultCount: 0,
                hasNarrowingFilter: false,
                providerCount: 0,
                settled: true,
            }),
        ).toBe("connected-empty");
        expect(
            resolveConnectedSourceStatus({
                active: true,
                currentResultCount: 1,
                hasNarrowingFilter: false,
                providerCount: 1,
                settled: true,
            }),
        ).toBe("connected");
        expect(
            resolveConnectedSourceStatus({
                active: true,
                currentResultCount: 0,
                hasNarrowingFilter: true,
                providerCount: 0,
                settled: true,
            }),
        ).toBe("no-results");
        expect(
            resolveConnectedSourceStatus({
                active: true,
                currentResultCount: 0,
                hasNarrowingFilter: true,
                providerCount: 0,
                settled: false,
            }),
        ).toBe("connected-empty");
    });
});

describe("sources that failed to update", () => {
    const failed = { lastSyncError: "sync-failed" };
    const fine = { lastSyncError: null };

    it("marks only the source the worker named", () => {
        expect(hasSourceSyncFailed(failed, [fine, failed], true)).toBe(true);
        expect(hasSourceSyncFailed(fine, [fine, failed], true)).toBe(false);
    });

    it("leaves working sources alone when the only failed one is paused", async () => {
        const paused = { ...failed, enabled: false };
        const working = { ...fine, enabled: true };
        expect(hasSourceSyncFailed(working, [working, paused], true)).toBe(
            false,
        );
        // The page has to pass the paused ones along.
        const page = await readFile(
            path.join(process.cwd(), "src/features/dashboard/workstation.tsx"),
            "utf8",
        );
        expect(page.replace(/\/\/.*|\s+/g, "")).toContain(
            "hasSourceSyncFailed(dataSource,dataSources,hasSyncError",
        );
    });

    it("keeps the named source marked after a later run went through", () => {
        expect(hasSourceSyncFailed(failed, [failed], false)).toBe(true);
    });

    it("marks every source when only the run is known to have failed", () => {
        expect(hasSourceSyncFailed(fine, [fine, fine], true)).toBe(true);
        expect(hasSourceSyncFailed(fine, [fine, fine], false)).toBe(false);
        expect(hasSourceSyncFailed(undefined, [], true)).toBe(true);
    });
});
