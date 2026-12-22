import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
    ActivityCenter,
    buildActivityItems,
    countPendingActivityItems,
    getActivityPanelState,
    getExpiredActivityDismissals,
    hasActivityProblem,
    WORKER_UNAVAILABLE_ACTIVITY_ID,
} from "@/features/dashboard/components/activity-overlay";
import type { PublicTranscriptionJob } from "@/lib/transcription/job-state";

function makeTranslator() {
    return (key: string, replacements?: Record<string, string | number>) =>
        replacements
            ? `${key}{${Object.entries(replacements)
                  .map(([name, value]) => `${name}=${value}`)
                  .join(",")}}`
            : key;
}

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function readSource(relativePath: string) {
    return readFileSync(path.join(ROOT, relativePath), "utf8");
}

function readRepoSource(relativePath: string) {
    return readFileSync(path.join(ROOT, "..", relativePath), "utf8");
}

describe("dashboard search semantic regression", () => {
    it("keeps the search overlay feature-owned and disconnected from retired UI", () => {
        const workstation = readSource("features/dashboard/workstation.tsx");

        expect(workstation).toContain("const [searchOpen, setSearchOpen]");
        expect(workstation).toContain("const [query, setQuery]");
        expect(workstation).toContain("<LibrarySearch");
        expect(workstation).not.toMatch(
            /<ActivityOverlay[\s/>]|<TopbarOverlayPortal[\s/>]|uikit-|glass-surface|glass-control/,
        );
    });

    it("uses semantic shadcn primitives and ARIA relationships for search results", () => {
        const librarySearch = readSource(
            "features/dashboard/components/library-search.tsx",
        );

        for (const primitive of [
            "<Button",
            "<Card",
            "<CardContent",
            "<InputGroup",
            "<InputGroupInput",
            "<ToggleGroup",
            "<ToggleGroupItem",
            "<Alert",
            "<Badge",
        ]) {
            expect(librarySearch).toContain(primitive);
        }
        expect(librarySearch).toContain('role="dialog"');
        expect(librarySearch).toContain('role="combobox"');
        expect(librarySearch).toContain('role="listbox"');
        expect(librarySearch).toContain('role="option"');
        expect(librarySearch).toContain(
            "aria-controls={LIBRARY_SEARCH_RESULTS_ID}",
        );
        expect(librarySearch).toContain("aria-activedescendant={");
        expect(librarySearch).toContain("aria-selected={");
        expect(librarySearch).toContain('aria-live="polite"');
    });

    it("keeps presentation ownership local and avoids global legacy selectors", () => {
        const workstation = readSource("features/dashboard/workstation.tsx");
        const librarySearch = readSource(
            "features/dashboard/components/library-search.tsx",
        );
        const productGlobals = readSource("app/globals.css");

        for (const semanticToken of [
            "bg-[var(--card-popover-bg)]",
            "border-border",
            "bg-muted",
            "text-muted-foreground",
            "text-foreground",
            "bg-primary/22",
            "text-primary",
            'variant="destructive"',
        ]) {
            expect(librarySearch).toContain(semanticToken);
        }
        expect(librarySearch).not.toContain('className="ls-item"');
        expect(librarySearch).not.toContain('className="ls-result"');
        expect(librarySearch).not.toContain("[&>svg]:size-[15px]");
        expect(librarySearch).not.toContain("[&>svg]:stroke-[1.8]");
        const lucideNamedImports =
            librarySearch.match(
                /import\s*\{([^}]*)\}\s*from "lucide-react";/,
            )?.[1] ?? "";
        expect(lucideNamedImports).not.toBe("");
        expect(
            lucideNamedImports
                .split(",")
                .map((name) => name.trim())
                .filter(Boolean)
                .sort(),
        ).toEqual([
            "File",
            "ListFilter",
            "MessageSquare",
            "Search",
            "Tag",
            "User",
            "X",
            "type LucideIcon",
        ]);
        expect(librarySearch).not.toContain("createLucideIcon");
        expect(librarySearch).not.toContain("IconNode");
        expect(librarySearch).toMatch(
            /<Search\s+aria-hidden="true"\s+className="!size-\[15px\]"\s+size=\{15\}\s+strokeWidth=\{1\.8\}\s*\/>/,
        );
        expect(librarySearch).not.toContain("[&_svg]:stroke-2");
        expect(workstation).toContain("data-workspace-provider={item.key}");
        for (const source of [workstation, librarySearch]) {
            expect(source).not.toMatch(/\b(?:data-sot|sot-)/i);
        }
        expect(productGlobals).not.toMatch(/\.ls-[a-z0-9-]+(?![\w-])/);
        expect(productGlobals).not.toMatch(/\.search(?![\w-])/);
    });

    it("keeps loading copy and semantic controls on the live backend contract", () => {
        const librarySearch = readSource(
            "features/dashboard/components/library-search.tsx",
        );
        const i18n = readSource("lib/i18n.ts");
        const librarySearchE2E = readRepoSource(
            "e2e/library-search-backend.spec.ts",
        );

        expect(i18n).toContain('loading: "检索中"');
        expect(librarySearch).toContain('{t("librarySearch.loading")}');
        for (const marker of [
            'data-control="dashboard-search"',
            'data-panel="library-search"',
            'data-control="library-search-input"',
            'data-control="library-search-scope"',
            'data-part="library-search-indexing"',
            'data-control="library-search-result"',
        ]) {
            expect(librarySearch).toContain(marker);
        }
        expect(librarySearchE2E).toContain(
            'test("library search uses the real /api/search route against the seeded local read model",',
        );
        expect(librarySearchE2E).toContain(
            'test("library search shows the real backend indexing state while search index jobs are active",',
        );
        expect(librarySearchE2E).toContain(
            'toHaveAttribute("data-control", "dashboard-search")',
        );
        expect(librarySearchE2E).toContain(
            'toHaveAttribute("data-panel", "library-search")',
        );
        expect(librarySearchE2E).toContain("page.waitForResponse");
        expect(librarySearchE2E).not.toMatch(
            /data-sot|sot-|route\(|fulfill|addInitScript|mock|\.skip\(|\.only\(|mask:|tolerance/,
        );
    });

    it("keeps dashboard source-filter interactions live through semantic controls", () => {
        const dashboardSourceFilterE2E = readRepoSource(
            "e2e/dashboard-source-filter-stack.spec.ts",
        );

        for (const testName of [
            'test("dashboard source filter stack clears and resets in English display language",',
            'test("dashboard source filter stack retries sync errors through the real endpoint and restores active state",',
            'test("dashboard source filter stack widens no-result favorite filters and resets all filters",',
        ]) {
            expect(dashboardSourceFilterE2E).toContain(testName);
        }
        for (const interaction of [
            'await stack.getByRole("button", { name: "Clear source filter" }).click();',
            'sourceFilterAction(page, "source-filter-retry-sync").click();',
            'sourceFilterAction(page, "source-filter-widen").click();',
        ]) {
            expect(dashboardSourceFilterE2E).toContain(interaction);
        }
        expect(dashboardSourceFilterE2E).not.toMatch(
            /data-sot-|addStyleTag|cloneNode|SOT_FIXTURE_PROJECT_ROOT|SOT_SOURCE_ASSET_DIR|route\(|fulfill|addInitScript|mock|\.skip\(|\.only\(|mask:|tolerance/,
        );
    });

    it("preserves grouped result semantics for filters and recording navigation", () => {
        const librarySearch = readSource(
            "features/dashboard/components/library-search.tsx",
        );

        expect(librarySearch).toContain("groupedSearchResults");
        expect(librarySearch).toContain("SEARCH_RESULT_TYPES.map");
        expect(librarySearch).toContain("searchResultAction(result)");
        expect(librarySearch).toContain(
            'result.entityType === "tag" || result.entityType === "speaker"',
        );
        expect(librarySearch).toContain("onApplyFilter({");
        expect(librarySearch).toContain("onOpenRecording(result.recordingId);");
        expect(librarySearch).toContain('onQueryChange("");');
        expect(librarySearch).toContain('role="listbox"');
        expect(librarySearch).toContain('role="option"');
        expect(librarySearch).toContain("aria-selected={");
        expect(librarySearch).toMatch(
            /key=\{`\$\{result\.entityType\}:\$\{result\.entityId\}`\}/,
        );
        expect(librarySearch).toContain("aria-disabled={");
    });

    it("coordinates search with the other dashboard overlays", () => {
        const workstation = readSource("features/dashboard/workstation.tsx");

        expect(workstation).toContain(
            "function handleLibrarySearchOpenChange(open: boolean)",
        );
        const callback = workstation.slice(
            workstation.indexOf(
                "function handleLibrarySearchOpenChange(open: boolean)",
            ),
            workstation.indexOf(
                "function applyLibrarySearchFilter",
                workstation.indexOf(
                    "function handleLibrarySearchOpenChange(open: boolean)",
                ),
            ),
        );
        for (const closeState of [
            "setActivityOpen(false);",
            "setMoreOpen(false);",
            "setTagOpen(false);",
            "setAiOpen(false);",
        ]) {
            expect(callback).toContain(closeState);
        }
        expect(callback).toContain("setSearchOpen(open);");
        expect(workstation).toContain("open={searchOpen}");
        expect(workstation).toContain(
            "onOpenChange={handleLibrarySearchOpenChange}",
        );
        expect(workstation).toContain(
            "onOpenRecording={openSearchResultRecording}",
        );
    });

    it("keeps activity items derived from sync and transcription state", () => {
        const t = makeTranslator();
        const items = buildActivityItems({
            isAutoSyncing: true,
            lastSyncResult: {
                success: false,
                error: "Plaud update failed",
                finishedAt: new Date("2026-04-18T11:00:00.000Z"),
            },
            workerStatus: null,
            liveJobs: new Map<string, PublicTranscriptionJob>([
                [
                    "rec-active",
                    { status: "processing", remoteStatus: "transcribing" },
                ],
                [
                    "rec-failed",
                    {
                        status: "failed",
                        remoteStatus: null,
                        completedAt: "2026-04-18T09:00:00.000Z",
                        failureReason: "unauthorized",
                    },
                ],
                [
                    "rec-done",
                    { status: "succeeded", remoteStatus: "completed" },
                ],
                ["rec-old", { status: "succeeded", remoteStatus: "completed" }],
            ]),
            resolvedRecordingIds: new Set(["rec-done"]),
            recordingNameById: new Map([
                ["rec-active", "Weekly sync"],
                ["rec-failed", "Market review"],
                ["rec-done", "Product review"],
            ]),
            t,
        });

        expect(items.map((item) => [item.id, item.tone, item.action])).toEqual([
            ["source-sync-running", "loading", "sync"],
            ["source-sync-error", "error", "sync"],
            ["transcription-active-rec-active", "loading", "recording"],
            ["transcription-failed-rec-failed", "warn", "retry-transcription"],
            ["transcription-resolved-rec-done", "success", "recording"],
        ]);
        // Each item carries when it happened, or nothing when that is unknown.
        expect(items.map((item) => item.occurredAt ?? null)).toEqual([
            null,
            new Date("2026-04-18T11:00:00.000Z"),
            null,
            "2026-04-18T09:00:00.000Z",
            null,
        ]);
        expect(items[3]?.body).toBe("transcriptionFailure.unauthorized");
        // Only jobs that finished during this visit surface as resolved.
        expect(items.some((item) => item.recordingId === "rec-old")).toBe(
            false,
        );
        // The same state label key the recording list row uses.
        expect(items[2]?.body).toBe(
            "activityOverlay.items.transcriptionActive{status=transcriptionJobState.transcribingAudio}",
        );
        expect(
            items.find((item) => item.tone === "success")?.dismissOnOpen,
        ).toBe(true);
        // Resolved notices are informational and do not count as pending.
        expect(countPendingActivityItems(items)).toBe(4);
    });

    it("keeps the four Activity Center panel states", () => {
        const t = makeTranslator();
        const workerDown = buildActivityItems({
            isAutoSyncing: false,
            lastSyncResult: null,
            workerStatus: {
                healthy: false,
                isRunning: false,
                lastHeartbeatAt: new Date("2026-04-18T10:00:00.000Z"),
                lastStartedAt: null,
                lastFinishedAt: null,
                manualTriggerRequestedAt: null,
                lastSummary: null,
            },
            liveJobs: new Map(),
            resolvedRecordingIds: new Set(),
            recordingNameById: new Map(),
            t,
        });

        expect(workerDown.map((item) => item.id)).toEqual([
            WORKER_UNAVAILABLE_ACTIVITY_ID,
        ]);
        expect(workerDown[0]).toMatchObject({
            title: "activityOverlay.items.workerDownTitle",
            action: "settings",
        });
        expect(getActivityPanelState(workerDown, "running")).toBe(
            "worker-down",
        );
        expect(hasActivityProblem(workerDown)).toBe(true);
        // A failed sync stays listed until the next one succeeds; it must not
        // hide an outage that starts in the meantime.
        expect(
            buildActivityItems({
                isAutoSyncing: false,
                lastSyncResult: {
                    success: false,
                    finishedAt: new Date("2026-04-18T11:00:00.000Z"),
                },
                workerStatus: {
                    healthy: false,
                    isRunning: false,
                    lastHeartbeatAt: new Date("2026-04-18T10:00:00.000Z"),
                    lastStartedAt: null,
                    lastFinishedAt: null,
                    manualTriggerRequestedAt: null,
                    lastSummary: null,
                },
                liveJobs: new Map(),
                resolvedRecordingIds: new Set(),
                recordingNameById: new Map(),
                t,
            }).map((item) => item.id),
        ).toEqual(["source-sync-error", WORKER_UNAVAILABLE_ACTIVITY_ID]);
        // Without any heartbeat the worker is not serving this user yet.
        expect(
            buildActivityItems({
                isAutoSyncing: false,
                lastSyncResult: null,
                workerStatus: {
                    healthy: false,
                    isRunning: false,
                    lastHeartbeatAt: null,
                    lastStartedAt: null,
                    lastFinishedAt: null,
                    manualTriggerRequestedAt: null,
                    lastSummary: null,
                },
                liveJobs: new Map(),
                resolvedRecordingIds: new Set(),
                recordingNameById: new Map(),
                t,
            }),
        ).toEqual([]);
        expect(getActivityPanelState([], "running")).toBe("syncing");
        expect(getActivityPanelState([], "queued")).toBe("syncing");
        expect(getActivityPanelState([], "idle")).toBe("empty");
        // Dismissing the outage notice does not end the outage.
        expect(getActivityPanelState([], "idle", true)).toBe("worker-down");
        expect(
            getActivityPanelState(
                [{ id: "x", tone: "info", title: "t", body: "b" }],
                "success",
            ),
        ).toBe("default");
    });

    it("renders activity as a dialog with status, list, and empty-state contracts", () => {
        const t = makeTranslator();
        const baseProps = {
            t,
            language: "zh-CN" as const,
            open: true,
            anchorRef: null,
            triggerRef: null,
            pendingCount: 0,
            hasProblem: false,
            syncActionState: "idle" as const,
            syncBusy: false,
            itemActionStates: new Map(),
            onToggle: () => {},
            onClose: () => {},
            onSync: () => {},
            onItemAction: () => {},
            onOpenItem: () => {},
            onDismissItem: () => {},
            status: {
                state: "idle" as const,
                line: "last update line",
                sub: "next update sub",
            },
        };

        const empty = renderToStaticMarkup(
            createElement(ActivityCenter, {
                ...baseProps,
                items: [],
                panelState: "empty",
            }),
        );
        expect(empty).toContain('role="dialog"');
        expect(empty).toContain('aria-label="activityOverlay.title"');
        expect(empty).toContain("activityOverlay.emptyTitle");
        expect(empty).toContain("activityOverlay.emptyBody");
        expect(empty).toContain("last update line");
        expect(empty).not.toContain("<ul");

        // Dismissing every notice must not turn a failure into "all is well".
        for (const props of [
            { hasProblem: true },
            {
                status: {
                    state: "error" as const,
                    line: "update failed",
                    sub: "retry later",
                },
            },
        ]) {
            const dismissed = renderToStaticMarkup(
                createElement(ActivityCenter, {
                    ...baseProps,
                    ...props,
                    items: [],
                    panelState: "empty",
                }),
            );
            expect(dismissed).toContain("activityOverlay.emptyTitle");
            expect(dismissed).not.toContain("activityOverlay.emptyBody");
        }

        const workerDown = renderToStaticMarkup(
            createElement(ActivityCenter, {
                ...baseProps,
                syncBusy: true,
                pendingCount: 1,
                items: [
                    {
                        id: WORKER_UNAVAILABLE_ACTIVITY_ID,
                        tone: "error",
                        title: "worker title",
                        body: "worker body",
                        action: "settings",
                    },
                ],
                panelState: "worker-down",
            }),
        );
        // System conditions override the last-update summary.
        expect(workerDown).toContain("activityOverlay.status.workerDownLine");
        expect(workerDown).not.toContain("last update line");
        expect(workerDown).toContain("worker title");
        expect(workerDown).toContain("activityOverlay.actions.viewSettings");
        expect(workerDown).toContain('aria-busy="true"');
        expect(workerDown).toMatch(/<output[^>]*data-state="error"/);

        // No time is shown for an item whose time is not known.
        expect(workerDown).not.toContain("dashboard-activity-time");
        const dated = renderToStaticMarkup(
            createElement(ActivityCenter, {
                ...baseProps,
                items: [
                    {
                        id: "transcription-failed-rec-1",
                        tone: "warn",
                        title: "failed title",
                        body: "failed body",
                        occurredAt: new Date(Date.now() - 3 * 3_600_000),
                    },
                ],
                panelState: "default",
            }),
        );
        expect(dated).toContain("3小时前");

        const syncing = renderToStaticMarkup(
            createElement(ActivityCenter, {
                ...baseProps,
                items: [],
                panelState: "syncing",
            }),
        );
        expect(syncing).toContain("activityOverlay.status.syncingLine");
        expect(syncing).toMatch(/<output[^>]*data-state="syncing"/);
    });

    it("lets a dismissed item return only when its condition recurs", () => {
        const job = (
            status: PublicTranscriptionJob["status"],
        ): PublicTranscriptionJob => ({ status, remoteStatus: null });
        const dismissed = new Set([
            WORKER_UNAVAILABLE_ACTIVITY_ID,
            "source-sync-error",
            "source-sync-running",
            "transcription-failed-rec-1",
            "transcription-resolved-rec-1",
            "transcription-active-rec-1",
            "transcription-failed-off-page",
        ]);
        const expired = (
            input: Partial<Parameters<typeof getExpiredActivityDismissals>[1]>,
        ) =>
            getExpiredActivityDismissals(dismissed, {
                isSyncing: false,
                workerHealthy: false,
                liveJobs: new Map(),
                ...input,
            });

        expect(expired({})).toEqual(["source-sync-running"]);
        // A running sync still shows the previous outcome; keep it dismissed.
        expect(expired({ isSyncing: true, workerHealthy: true })).toEqual([
            WORKER_UNAVAILABLE_ACTIVITY_ID,
        ]);
        expect(
            expired({
                isSyncing: true,
                liveJobs: new Map([["rec-1", job("processing")]]),
            }),
        ).toEqual([
            "transcription-failed-rec-1",
            "transcription-resolved-rec-1",
        ]);
        expect(
            expired({ liveJobs: new Map([["rec-1", job("failed")]]) }),
        ).toEqual(["source-sync-running", "transcription-active-rec-1"]);
    });

    it("opens the recording from the row and retries only from the button", () => {
        const t = makeTranslator();
        const onOpenItem = vi.fn();
        const onItemAction = vi.fn();
        const failedItem = {
            id: "transcription-failed-rec-1",
            tone: "warn" as const,
            title: "Market review · failed",
            body: "retry body",
            action: "retry-transcription" as const,
            recordingId: "rec-1",
        };
        const tree = ActivityCenter({
            t,
            language: "zh-CN",
            open: true,
            anchorRef: null,
            triggerRef: null,
            items: [failedItem],
            pendingCount: 1,
            hasProblem: true,
            panelState: "default",
            status: { state: "idle", line: "line", sub: "sub" },
            syncActionState: "idle",
            syncBusy: false,
            itemActionStates: new Map(),
            onToggle: () => {},
            onClose: () => {},
            onSync: () => {},
            onItemAction,
            onOpenItem,
            onDismissItem: () => {},
        });
        type Node = {
            type?: unknown;
            props?: Record<string, unknown> & { children?: unknown };
        };
        const find = (node: unknown, match: (n: Node) => boolean): Node[] => {
            if (!node || typeof node !== "object") return [];
            if (Array.isArray(node)) {
                return node.flatMap((child) => find(child, match));
            }
            const element = node as Node;
            const own = match(element) ? [element] : [];
            return [...own, ...find(element.props?.children, match)];
        };
        const [row] = find(tree, (node) => node.type === "li");
        const rowCurrent = {};
        (row?.props?.onClick as (event: unknown) => void)({
            target: rowCurrent,
        });
        expect(onOpenItem).toHaveBeenCalledWith(failedItem);
        expect(onItemAction).not.toHaveBeenCalled();

        const preventDefault = vi.fn();
        (row?.props?.onKeyDown as (event: unknown) => void)({
            key: "Enter",
            target: rowCurrent,
            currentTarget: rowCurrent,
            preventDefault,
        });
        expect(onOpenItem).toHaveBeenCalledTimes(2);
        // Enter on an inner button belongs to that button, not to the row.
        (row?.props?.onKeyDown as (event: unknown) => void)({
            key: "Enter",
            target: {},
            currentTarget: rowCurrent,
            preventDefault,
        });
        expect(onOpenItem).toHaveBeenCalledTimes(2);

        const [retryButton] = find(
            row,
            (node) =>
                node.props?.["data-control"] === "dashboard-activity-action",
        );
        (retryButton?.props?.onClick as () => void)();
        expect(onItemAction).toHaveBeenCalledWith(failedItem);
    });

    it("offers a sync failure for retry again once the last retry finished", () => {
        const renderAction = (syncActionState: "busy" | "done") =>
            renderToStaticMarkup(
                createElement(ActivityCenter, {
                    t: makeTranslator(),
                    language: "zh-CN",
                    open: true,
                    anchorRef: null,
                    triggerRef: null,
                    pendingCount: 1,
                    hasProblem: true,
                    syncActionState,
                    syncBusy: syncActionState === "busy",
                    itemActionStates: new Map(),
                    items: [
                        {
                            id: "source-sync-summary",
                            tone: "warn",
                            title: "Partly failed",
                            body: "body",
                            action: "sync",
                        },
                    ],
                    panelState: "default",
                    status: { state: "error", line: "line", sub: "sub" },
                    onToggle: () => {},
                    onClose: () => {},
                    onSync: () => {},
                    onItemAction: () => {},
                    onOpenItem: () => {},
                    onDismissItem: () => {},
                }),
            ).match(
                /<button[^>]*data-control="dashboard-activity-action"[^>]*>/,
            )?.[0];

        expect(renderAction("busy")).toContain('disabled=""');
        expect(renderAction("done")).toContain('data-state="idle"');
        expect(renderAction("done")).not.toContain('disabled=""');
    });

    it("shares Escape and pointer dismissal behavior across dashboard overlays", () => {
        const workstation = readSource("features/dashboard/workstation.tsx");

        expect(workstation).toContain(
            "if (!drawerOpen && !activityOpen) return;",
        );
        expect(workstation).toContain('if (event.key !== "Escape") return;');
        expect(workstation).toContain(
            "closeActivityOverlay({ restoreFocus: true });",
        );
        expect(workstation).toContain("setDrawerOpen(false);");
        expect(workstation).toContain(
            "!activityOverlayRef.current.contains(target)",
        );
        expect(workstation).toContain(
            'document.addEventListener("keydown", handleKeyDown)',
        );
        expect(workstation).toContain(
            'document.addEventListener("pointerdown", handlePointerDown)',
        );
        expect(workstation).toContain(
            'document.removeEventListener("keydown", handleKeyDown)',
        );
        expect(workstation).toContain(
            'document.removeEventListener("pointerdown", handlePointerDown)',
        );
    });
});
