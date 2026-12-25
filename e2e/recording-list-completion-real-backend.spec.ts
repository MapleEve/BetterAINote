import { expect, type BrowserContext, type Page, type Response, test } from "@playwright/test";
import { ensureSignedIn } from "./helpers/auth";
import {
    createRecordingListCompletionFixture,
    type CompletionSeed,
    type RecordingListCompletionFixture,
} from "./helpers/recording-list-completion-database";

type QueryPayload = {
    facets: {
        timeline: {
            all: number;
            earlier: number;
            last7: number;
            today: number;
            yesterday: number;
        };
        tags: {
            all: number;
            items: Array<{
                color: string;
                count: number;
                icon: string;
                id: string;
                name: string;
            }>;
            untagged: number;
        };
    };
    pagination: { page: number; pageSize: number; total: number };
    recordings: Array<{
        id: string;
        tags: Array<{
            color: string;
            icon: string;
            id: string;
            name: string;
        }>;
    }>;
};

type BrowserSnapshot = Parameters<
    RecordingListCompletionFixture["captureBrowserState"]
>[0];

const REQUIRED_LIBRARY_BUSY_TIMEOUT_MS = 1_000;

function assertManagedLibraryBusyTimeout() {
    if (
        process.env.BETTERAINOTE_LIBRARY_BUSY_TIMEOUT_MS !==
        String(REQUIRED_LIBRARY_BUSY_TIMEOUT_MS)
    ) {
        throw new Error(
            "Recording-list completion requires the managed library busy timeout",
        );
    }
}

const list = (page: Page) =>
    page.locator('[data-surface="dashboard-recording-list"]');
const listRows = (page: Page) =>
    list(page).locator('[data-control="dashboard-recording-row"]');
const row = (page: Page, id: string) =>
    list(page).locator(
        `[data-control="dashboard-recording-row"][data-recording-id="${id}"]`,
    );
const detail = (page: Page) => page.locator('[data-panel="dashboard-detail"]');
const nextPage = (page: Page) =>
    page.locator('[data-control="recording-list-next-page"]');
const previousPage = (page: Page) =>
    page.locator('[data-control="recording-list-prev-page"]');
const listStateTitle = (page: Page) =>
    list(page).locator('[data-part="recording-list-state"]');
const DETAIL_TABBABLE_SELECTOR = [
    'button:not([disabled]):visible',
    'a[href]:visible',
    'input:not([disabled]):visible',
    'select:not([disabled]):visible',
    'textarea:not([disabled]):visible',
    '[contenteditable="true"]:visible',
    '[tabindex]:not([tabindex="-1"]):not([disabled]):visible',
].join(", ");

let fixture: RecordingListCompletionFixture | null = null;
let seed: CompletionSeed | null = null;
let browserSnapshot: BrowserSnapshot | null = null;

async function browserStorageSession(page: Page, context: BrowserContext) {
    const session = await context.newCDPSession(page);
    return {
        origin: new URL(page.url()).origin,
        session,
    };
}

async function captureBrowserState(page: Page, context: BrowserContext) {
    await page.goto("/api/health", { waitUntil: "domcontentloaded" });
    const { origin, session } = await browserStorageSession(page, context);
    try {
        const result = (await session.send("DOMStorage.getDOMStorageItems", {
            storageId: { isLocalStorage: true, securityOrigin: origin },
        })) as { entries: Array<[string, string]> };
        return {
            cookies: await context.cookies(),
            storage: Object.fromEntries(result.entries),
        } satisfies BrowserSnapshot;
    } finally {
        await session.detach();
    }
}

async function readBrowserState(page: Page, context: BrowserContext) {
    const { origin, session } = await browserStorageSession(page, context);
    try {
        const result = (await session.send("DOMStorage.getDOMStorageItems", {
            storageId: { isLocalStorage: true, securityOrigin: origin },
        })) as { entries: Array<[string, string]> };
        return {
            cookies: await context.cookies(),
            storage: Object.fromEntries(result.entries),
        } satisfies BrowserSnapshot;
    } finally {
        await session.detach();
    }
}

async function restoreBrowserState(
    page: Page,
    context: BrowserContext,
    snapshot: BrowserSnapshot,
) {
    if (!page.url().startsWith("http")) {
        await page.goto("/api/health", { waitUntil: "domcontentloaded" });
    }
    const { origin, session } = await browserStorageSession(page, context);
    try {
        const storageId = { isLocalStorage: true, securityOrigin: origin };
        await session.send("DOMStorage.clear", { storageId });
        for (const [key, value] of Object.entries(snapshot.storage)) {
            await session.send("DOMStorage.setDOMStorageItem", {
                key,
                storageId,
                value,
            });
        }
    } finally {
        await session.detach();
    }
    await context.clearCookies();
    if (snapshot.cookies.length > 0) {
        await context.addCookies(snapshot.cookies);
    }
    expect(await readBrowserState(page, context)).toEqual(snapshot);
}

async function query(page: Page, search: string) {
    const response = await page.request.get(`/api/recordings/query?${search}`);
    expect(response.status()).toBe(200);
    expect(response.headers()["cache-control"]).toContain("private, no-store");
    return (await response.json()) as QueryPayload;
}

async function queryAllIds(page: Page, sort: "newest" | "oldest" | "name") {
    const ids: string[] = [];
    for (const pageNumber of [1, 2, 3]) {
        const payload = await query(
            page,
            new URLSearchParams({
                includeTranscript: "1",
                page: String(pageNumber),
                pageSize: "10",
                sort,
            }).toString(),
        );
        ids.push(...payload.recordings.map((recording) => recording.id));
    }
    return ids;
}

function recordingQueryResponse(
    page: Page,
    predicate: (url: URL) => boolean,
    timeout?: number,
) {
    return page.waitForResponse(
        (response: Response) => {
            const url = new URL(response.url());
            return (
                response.request().method() === "GET" &&
                url.pathname === "/api/recordings/query" &&
                predicate(url)
            );
        },
        timeout === undefined ? undefined : { timeout },
    );
}

async function saveDisplay(
    page: Page,
    update: Record<string, string | number>,
) {
    const response = await page.request.put("/api/settings/display", {
        data: update,
    });
    expect(response.ok()).toBe(true);
}

async function openDashboard(page: Page) {
    await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
    await expect(list(page)).toHaveAttribute("data-list-state", "ready");
    await expect(listRows(page)).toHaveCount(10);
}

test.beforeAll(async () => {
    assertManagedLibraryBusyTimeout();
});

test.beforeEach(async ({ context, page }) => {
    fixture = await createRecordingListCompletionFixture();
    browserSnapshot = await captureBrowserState(page, context);
    fixture.captureBrowserState(browserSnapshot);
    await ensureSignedIn(page);
    seed = await fixture.seed(await fixture.getUserId());
    await saveDisplay(page, {
        dateTimeFormat: "relative",
        itemsPerPage: 10,
        recordingListSortOrder: "newest",
        theme: "light",
        uiLanguage: "zh-CN",
    });
});

test.afterEach(async ({ context, page }) => {
    const cleanupErrors: unknown[] = [];
    if (fixture) {
        try {
            await fixture.dispose();
        } catch (error) {
            cleanupErrors.push(error);
        }
    }
    if (browserSnapshot) {
        try {
            await restoreBrowserState(page, context, browserSnapshot);
        } catch (error) {
            cleanupErrors.push(error);
        }
    }
    fixture = null;
    seed = null;
    browserSnapshot = null;
    if (cleanupErrors.length > 0) {
        throw new AggregateError(
            cleanupErrors,
            "Recording-list completion browser/database cleanup failed",
        );
    }
});

test("real query API keeps stable sorting, pagination, last7, and global facets", async ({
    page,
}) => {
    if (!seed) throw new Error("Completion seed is unavailable");

    expect(await queryAllIds(page, "newest")).toEqual(
        seed.expectedNewestOrder,
    );
    expect(await queryAllIds(page, "oldest")).toEqual(
        seed.expectedOldestOrder,
    );
    expect(await queryAllIds(page, "name")).toEqual(seed.expectedNameOrder);

    const defaultPayload = await query(
        page,
        "includeTranscript=1&page=1&pageSize=10",
    );
    expect(defaultPayload.recordings.map((recording) => recording.id)).toEqual(
        seed.expectedNewestOrder.slice(0, 10),
    );
    expect(defaultPayload.pagination).toEqual({
        page: 1,
        pageSize: 10,
        total: 24,
    });
    expect(defaultPayload.facets.timeline).toEqual({
        all: 24,
        earlier: 6,
        last7: 6,
        today: 8,
        yesterday: 4,
    });
    expect(defaultPayload.facets.tags).toEqual({
        all: 24,
        items: [
            { color: "blue", count: 5, icon: "grid", ...seed.tags.alpha },
            { color: "purple", count: 4, icon: "star", ...seed.tags.beta },
        ],
        untagged: 16,
    });

    const last7 = await query(
        page,
        "includeTranscript=1&page=1&pageSize=10&timeline=last7",
    );
    expect(last7.pagination.total).toBe(6);
    expect(last7.facets.timeline.all).toBe(24);
    const alpha = await query(
        page,
        `includeTranscript=1&page=1&pageSize=10&tagId=${encodeURIComponent(seed.tags.alpha.id)}`,
    );
    expect(alpha.pagination.total).toBe(5);
    expect(alpha.facets.tags.all).toBe(24);
    expect(alpha.facets.timeline.all).toBe(5);

    const taggedFavorite = await query(
        page,
        "includeTranscript=1&page=1&pageSize=10&favorite=tags",
    );
    expect(taggedFavorite.pagination.total).toBe(8);
    expect(taggedFavorite.facets.timeline.all).toBe(8);
    expect(taggedFavorite.facets.tags.all).toBe(24);
    expect(taggedFavorite.facets.tags.untagged).toBe(16);

    const untagged = await query(
        page,
        "includeTranscript=1&page=1&pageSize=20&untagged=1",
    );
    expect(untagged.pagination.total).toBe(16);
    expect(untagged.facets.timeline.all).toBe(16);
    expect(untagged.facets.tags.all).toBe(24);
    expect(untagged.facets.tags.untagged).toBe(16);

    const combined = await query(
        page,
        `includeTranscript=1&page=1&pageSize=10&timeline=today&tagId=${encodeURIComponent(seed.tags.alpha.id)}`,
    );
    expect(combined.pagination.total).toBe(5);
    expect(combined.facets.timeline.all).toBe(5);
    expect(combined.facets.tags.all).toBe(8);

    await page.reload({ waitUntil: "domcontentloaded" });
    expect(
        (await query(page, "includeTranscript=1&page=3&pageSize=10&sort=newest"))
            .recordings.map((recording) => recording.id),
    ).toEqual(seed.expectedNewestOrder.slice(20));
});

test("pointer and keyboard selection restore URL history, reload, close, and focus", async ({
    page,
}) => {
    if (!seed) throw new Error("Completion seed is unavailable");
    await page.setViewportSize({ height: 900, width: 1366 });
    await openDashboard(page);

    const target = row(page, seed.expectedNewestOrder[1]);
    await target.hover();
    await target.focus();
    await expect(target).toBeFocused();
    await target.press("Enter");
    await expect(target).toHaveAttribute("data-state", "selected");
    await expect(page).toHaveURL(/recording=/);
    await expect(detail(page)).toBeVisible();
    await expect(
        page.locator('[data-control="dashboard-detail-scrim"]'),
    ).toBeHidden();
    expect((await list(page).boundingBox())?.width ?? 0).toBeGreaterThan(240);

    const selectedUrl = page.url();
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page).toHaveURL(selectedUrl);
    await expect(target).toHaveAttribute("data-state", "selected");

    await page.goBack({ waitUntil: "domcontentloaded" });
    await expect(page).not.toHaveURL(/recording=/);
    await expect(target).not.toHaveAttribute("data-state", "selected");
    await expect(row(page, seed.expectedNewestOrder[0])).toHaveAttribute(
        "data-state",
        "selected",
    );
    await page.goForward({ waitUntil: "domcontentloaded" });
    await expect(page).toHaveURL(/recording=/);
    await expect(target).toHaveAttribute("data-state", "selected");
    await expect(detail(page)).toBeVisible();
    await expect(
        page.locator('[data-control="dashboard-detail-close"]'),
    ).toHaveCount(0);

    await page.setViewportSize({ height: 844, width: 390 });
    const back = page.locator('[data-control="dashboard-detail-back"]');
    await expect(back).toBeVisible();
    await back.click();
    await expect(page).not.toHaveURL(/recording=/);
    await expect(target).toBeFocused();
    await page.setViewportSize({ height: 900, width: 1366 });
    // A link to a recording opens the page that contains it, with or without
    // the page in the link.
    const thirdPageId = seed.expectedNewestOrder[20];
    for (const query of [
        `recording=${encodeURIComponent(thirdPageId)}`,
        `page=3&recording=${encodeURIComponent(thirdPageId)}`,
    ]) {
        await page.goto(`/dashboard?${query}`, {
            waitUntil: "domcontentloaded",
        });
        await expect(row(page, thirdPageId)).toHaveAttribute(
            "data-state",
            "selected",
        );
        await expect(detail(page)).toHaveAttribute("data-empty", "false");
        await expect(page).toHaveURL((url) => {
            return (
                url.searchParams.get("page") === "3" &&
                url.searchParams.get("recording") === thirdPageId
            );
        });
    }
});

test("real tag data preserves color, icon, untagged, grouping, and reload semantics", async ({
    page,
}) => {
    if (!seed) throw new Error("Completion seed is unavailable");
    const payload = await query(
        page,
        "includeTranscript=1&page=1&pageSize=10&sort=newest",
    );
    const multiTagged = payload.recordings.find(
        (recording) => recording.id === seed?.ids[0],
    );
    expect(multiTagged?.tags).toEqual([
        { color: "blue", icon: "grid", ...seed.tags.alpha },
        { color: "purple", icon: "star", ...seed.tags.beta },
    ]);

    await page.setViewportSize({ height: 900, width: 1440 });
    await openDashboard(page);
    const timelineChip = row(page, seed.ids[0]).locator(
        '[data-slot="user-tag"]',
    );
    await expect(timelineChip).toHaveCount(1);
    await expect(timelineChip).toHaveAttribute("data-tag-color", "blue");
    await expect(timelineChip).toHaveAttribute("data-tag-icon", "grid");
    await expect(timelineChip.locator("svg")).toHaveCount(1);

    await page.getByRole("tab", { name: /^(标签|Tags)$/ }).click();
    await expect(list(page)).toHaveAttribute("data-list-mode", "tags");
    await expect(row(page, seed.ids[0])).toHaveCount(2);

    const alphaChip = list(page)
        .locator(
            `[data-group="recording-list"][aria-labelledby="recording-list-group-${seed.tags.alpha.id}"]`,
        )
        .locator(
            `[data-control="dashboard-recording-row"][data-recording-id="${seed.ids[0]}"] [data-slot="user-tag"]`,
        );
    const betaChip = list(page)
        .locator(
            `[data-group="recording-list"][aria-labelledby="recording-list-group-${seed.tags.beta.id}"]`,
        )
        .locator(
            `[data-control="dashboard-recording-row"][data-recording-id="${seed.ids[0]}"] [data-slot="user-tag"]`,
        );
    await expect(alphaChip).toHaveAttribute("data-tag-color", "blue");
    await expect(alphaChip).toHaveAttribute("data-tag-icon", "grid");
    await expect(betaChip).toHaveAttribute("data-tag-color", "purple");
    await expect(betaChip).toHaveAttribute("data-tag-icon", "star");
    await expect(alphaChip.locator("svg")).toHaveCount(1);
    await expect(betaChip.locator("svg")).toHaveCount(1);

    const untaggedRow = list(page)
        .locator(
            '[data-group="recording-list"][aria-labelledby="recording-list-group-untagged"]',
        )
        .locator(
            `[data-control="dashboard-recording-row"][data-recording-id="${seed.ids[8]}"]`,
        );
    await expect(untaggedRow).toHaveCount(1);
    await expect(untaggedRow.locator('[data-slot="user-tag"]')).toHaveCount(0);

    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(list(page)).toHaveAttribute("data-list-state", "ready");
    await expect(list(page)).toHaveAttribute("data-list-mode", "tags");
    await expect(row(page, seed.ids[0])).toHaveCount(2);
    await expect(
        list(page).locator(
            `[data-group="recording-list"][aria-labelledby="recording-list-group-${seed.tags.alpha.id}"] [data-recording-id="${seed.ids[0]}"] [data-slot="user-tag"]`,
        ),
    ).toHaveAttribute("data-tag-color", "blue");
    await expect(
        list(page).locator(
            `[data-group="recording-list"][aria-labelledby="recording-list-group-${seed.tags.beta.id}"] [data-recording-id="${seed.ids[0]}"] [data-slot="user-tag"]`,
        ),
    ).toHaveAttribute("data-tag-icon", "star");
});

test("real UI exposes statuses, filter-empty recovery, Data Sources, groups, and pagination", async ({
    page,
}) => {
    if (!fixture || !seed) throw new Error("Completion fixture is unavailable");
    await page.setViewportSize({ height: 900, width: 1440 });
    await openDashboard(page);
    await expect(previousPage(page)).toBeDisabled();
    await expect(nextPage(page)).toBeEnabled();
    await expect(list(page)).toContainText(/(已更新|Updated)/);
    await expect(list(page)).toContainText(/(本地排队中|Queued locally)/);
    await expect(list(page)).toContainText(/(转写失败|Transcription failed)/);
    await expect(list(page)).toContainText(/(仅本地|Local only)/);
    await expect(list(page)).toContainText(/(待处理|Pending)/);

    await page.getByRole("tab", { name: /^(标签|Tags)$/ }).click();
    await page
        .locator('[data-control="recording-list-tag-filter-trigger"]')
        .click();
    await page
        .locator('[data-control="recording-list-tag-filter"][data-filter="all"]')
        .click();
    await expect(row(page, seed.ids[0])).toHaveCount(2);

    await page.getByRole("tab", { name: /^(时间|Time)$/ }).click();
    const earlierForNoMatchResponse = recordingQueryResponse(
        page,
        (url) =>
            !url.searchParams.has("favorite") &&
            url.searchParams.get("timeline") === "earlier",
    );
    await page
        .locator(
            '[data-control="dashboard-recording-time-filter"][data-filter="earlier"]',
        )
        .click();
    expect((await earlierForNoMatchResponse).status()).toBe(200);
    const noMatchResponse = recordingQueryResponse(
        page,
        (url) =>
            url.searchParams.get("favorite") === "transcribed" &&
            url.searchParams.get("timeline") === "earlier",
    );
    await page
        .locator('[data-control="dashboard-favorite"][data-favorite="transcribed"]')
        .click();
    expect((await noMatchResponse).status()).toBe(200);
    await expect(list(page)).toHaveAttribute("data-list-state", "no-match");
    await expect(listStateTitle(page)).toContainText(
        /(当前筛选下没有录音|No recordings match these filters)/,
    );
    const clearNoMatchResponse = recordingQueryResponse(
        page,
        (url) =>
            !url.searchParams.has("favorite") &&
            !url.searchParams.has("timeline"),
    );
    await page
        .locator('[data-control="recording-list-clear-filters"]')
        .click();
    expect((await clearNoMatchResponse).status()).toBe(200);
    await expect(list(page)).toHaveAttribute("data-list-state", "ready");

    const earlierResponse = recordingQueryResponse(
        page,
        (url) => url.searchParams.get("timeline") === "earlier",
    );
    await page
        .locator(
            '[data-control="dashboard-recording-time-filter"][data-filter="earlier"]',
        )
        .click();
    expect((await earlierResponse).status()).toBe(200);
    await expect(list(page)).toHaveAttribute("data-list-state", "ready");
    const timelineEmptyResponse = recordingQueryResponse(
        page,
        (url) =>
            url.searchParams.get("favorite") === "tags" &&
            url.searchParams.get("timeline") === "earlier",
    );
    await page
        .locator(
            '[data-control="dashboard-favorite"][data-favorite="tags"]',
        )
        .click();
    expect((await timelineEmptyResponse).status()).toBe(200);
    await expect(list(page)).toHaveAttribute(
        "data-list-state",
        "timeline-empty",
    );
    await expect(listStateTitle(page)).toContainText(
        /(所选时间段内没有录音|No recordings in this timeline)/,
    );
    const clearTimelineResponse = recordingQueryResponse(
        page,
        (url) =>
            url.searchParams.get("favorite") === "tags" &&
            !url.searchParams.has("timeline"),
    );
    await page
        .locator('[data-control="recording-list-clear-timeline"]')
        .click();
    expect((await clearTimelineResponse).status()).toBe(200);
    await expect(list(page)).toHaveAttribute("data-list-state", "ready");

    const tagOverflow = await query(
        page,
        new URLSearchParams({
            favorite: "tags",
            includeTranscript: "1",
            page: "2",
            pageSize: "10",
            tagId: seed.tags.beta.id,
        }).toString(),
    );
    expect(tagOverflow.pagination).toEqual({ page: 1, pageSize: 10, total: 4 });
    const betaIds = new Set([
        seed.ids[0],
        seed.ids[5],
        seed.ids[6],
        seed.ids[7],
    ]);
    expect(tagOverflow.recordings.map((recording) => recording.id)).toEqual(
        seed.expectedNewestOrder.filter((id) => betaIds.has(id)),
    );
    const overflowUiResponse = recordingQueryResponse(
        page,
        (url) =>
            url.searchParams.get("page") === "2" &&
            url.searchParams.get("favorite") === "tags" &&
            url.searchParams.get("tagId") === seed?.tags.beta.id,
    );
    await page.goto(
        `/dashboard?page=2&favorite=tags&mode=tags&tagId=${encodeURIComponent(seed.tags.beta.id)}`,
        { waitUntil: "domcontentloaded" },
    );
    const overflowResponse = await overflowUiResponse;
    expect(overflowResponse.status()).toBe(200);
    expect(
        ((await overflowResponse.json()) as QueryPayload).pagination,
    ).toEqual({ page: 1, pageSize: 10, total: 4 });
    await expect(page).toHaveURL((url) => {
        return (
            url.pathname === "/dashboard" &&
            !url.searchParams.has("page") &&
            url.searchParams.get("favorite") === "tags" &&
            url.searchParams.get("mode") === "tags" &&
            url.searchParams.get("tagId") === seed?.tags.beta.id
        );
    });
    await expect(list(page)).toHaveAttribute("data-list-state", "ready");
    await expect(listRows(page)).toHaveCount(4);
    await expect(
        page.locator('[data-panel="recording-list-pagination"]'),
    ).toHaveCount(0);

    const tagEmpty = await query(
        page,
        "includeTranscript=1&page=1&pageSize=10&favorite=tags&untagged=1",
    );
    expect(tagEmpty.pagination).toEqual({ page: 1, pageSize: 10, total: 0 });
    expect(tagEmpty.recordings).toEqual([]);
    expect(tagEmpty.facets.tags).toEqual({
        all: 24,
        items: [
            { color: "blue", count: 5, icon: "grid", ...seed.tags.alpha },
            { color: "purple", count: 4, icon: "star", ...seed.tags.beta },
        ],
        untagged: 16,
    });
    const tagEmptyUiResponse = recordingQueryResponse(
        page,
        (url) =>
            url.searchParams.get("page") === "1" &&
            url.searchParams.get("favorite") === "tags" &&
            url.searchParams.get("untagged") === "1",
    );
    await page.goto(
        "/dashboard?favorite=tags&mode=tags&untagged=1",
        { waitUntil: "domcontentloaded" },
    );
    const emptyResponse = await tagEmptyUiResponse;
    expect(emptyResponse.status()).toBe(200);
    expect(((await emptyResponse.json()) as QueryPayload).pagination).toEqual({
        page: 1,
        pageSize: 10,
        total: 0,
    });
    await expect(list(page)).toHaveAttribute("data-list-state", "tag-empty");
    await expect(
        page.locator('[data-panel="recording-list-pagination"]'),
    ).toHaveCount(0);
    await expect(listStateTitle(page)).toContainText(
        /(该标签下还没有录音|No recordings for this tag)/,
    );
    const clearTagResponse = recordingQueryResponse(
        page,
        (url) =>
            url.searchParams.get("page") === "1" &&
            !url.searchParams.has("favorite") &&
            !url.searchParams.has("tagId") &&
            !url.searchParams.has("untagged"),
    );
    await page.locator('[data-control="recording-list-clear-tag"]').click();
    const clearedResponse = await clearTagResponse;
    expect(clearedResponse.status()).toBe(200);
    expect(((await clearedResponse.json()) as QueryPayload).pagination).toEqual({
        page: 1,
        pageSize: 10,
        total: 24,
    });
    await expect(list(page)).toHaveAttribute("data-list-state", "ready");
    await expect(
        page.locator('[data-panel="recording-list-pagination"]'),
    ).toHaveAttribute("data-state", "paginated-first");
    await expect(previousPage(page)).toBeDisabled();
    await expect(nextPage(page)).toBeEnabled();

    await fixture.clearSeed();
    await expect.poll(() => fixture?.readOwnedState()).toEqual({
        recordings: [],
        tags: [],
    });
    await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
    await expect(list(page)).toHaveAttribute("data-list-state", "empty");
    await expect(
        listStateTitle(page),
    ).toContainText(/(还没有录音|No recordings yet)/);
    await page
        .locator('[data-control="recording-list-open-data-sources"]')
        .click();
    const settingsDialog = page.getByRole("dialog", {
        name: /^(设置|Settings)$/,
    });
    await expect(settingsDialog).toBeVisible();
    await expect(
        settingsDialog.getByRole("button", { name: /^(数据源|Data Sources)$/ }),
    ).toHaveAttribute("aria-current", "page");
    await settingsDialog
        .getByRole("button", { name: /^(关闭设置|Close settings)$/ })
        .click();
    await expect(settingsDialog).toBeHidden();
});

test("detail a11y lifecycle follows live crossings of the 860px breakpoint", async ({
    page,
}) => {
    if (!seed) throw new Error("Completion seed is unavailable");
    const target = row(page, seed.expectedNewestOrder[0]);
    const body = page.locator("body");
    const scrim = page.locator('[data-control="dashboard-detail-scrim"]');
    const back = page.locator('[data-control="dashboard-detail-back"]');

    await page.setViewportSize({ height: 900, width: 861 });
    await openDashboard(page);
    await target.focus();
    await target.press("Enter");
    await expect(detail(page)).toBeVisible();
    await expect(scrim).toBeHidden();
    await expect(back).toBeHidden();
    await expect(body).not.toHaveCSS("overflow", "hidden");

    await page.setViewportSize({ height: 900, width: 860 });
    await expect(scrim).toBeVisible();
    await expect(back).toBeVisible();
    await expect(back).toBeFocused();
    await expect(body).toHaveCSS("overflow", "hidden");
    const mobileDetailBox = await detail(page).boundingBox();
    expect(mobileDetailBox?.x).toBe(8);
    expect(mobileDetailBox?.width).toBe(844);
    const mobileFocusable = detail(page).locator(DETAIL_TABBABLE_SELECTOR);
    await mobileFocusable.last().focus();
    await page.keyboard.press("Tab");
    await expect(mobileFocusable.first()).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(detail(page)).toBeHidden();
    await expect(body).not.toHaveCSS("overflow", "hidden");
    await expect(target).toBeFocused();

    await target.press("Enter");
    await expect(back).toBeFocused();
    await expect(body).toHaveCSS("overflow", "hidden");
    await page.setViewportSize({ height: 900, width: 861 });
    await expect(scrim).toBeHidden();
    await expect(back).toBeHidden();
    await expect(detail(page)).toBeVisible();
    await expect(detail(page)).toBeFocused();
    await expect(body).not.toHaveCSS("overflow", "hidden");
    await page.keyboard.press("Escape");
    await expect(detail(page)).toBeVisible();
});

test("a short real database lock stays loading and the same request naturally succeeds", async ({
    page,
}) => {
    if (!fixture) throw new Error("Completion fixture is unavailable");
    await page.setViewportSize({ height: 900, width: 1440 });
    await openDashboard(page);

    const release = await fixture.holdLibraryWriteLock();
    let released = false;
    try {
        const pageTwoResponse = recordingQueryResponse(
            page,
            (url) => url.searchParams.get("page") === "2",
        );
        await nextPage(page).click();

        let loadingObservations = 0;
        await expect
            .poll(
                async () => {
                    loadingObservations += 1;
                    const state = await list(page).getAttribute(
                        "data-list-state",
                    );
                    return loadingObservations >= 3 ? state : "sampling";
                },
                {
                    intervals: [50, 100, 150],
                    timeout: REQUIRED_LIBRARY_BUSY_TIMEOUT_MS - 100,
                },
            )
            .toBe("loading");

        await release();
        released = true;
        expect((await pageTwoResponse).status()).toBe(200);
        await expect(list(page)).toHaveAttribute("data-list-state", "ready");
        await expect(previousPage(page)).toBeEnabled();
    } finally {
        if (!released) await release();
    }
});

test("a recoverable SQLite schema outage returns generic 500 and Retry recovers", async ({
    page,
}) => {
    if (!fixture) throw new Error("Completion fixture is unavailable");
    await page.setViewportSize({ height: 900, width: 1440 });
    await openDashboard(page);

    const callbackFailure = new Error(
        "Recording-list completion synthetic outage callback failure",
    );
    await expect(
        fixture.withLibrarySchemaOutage(async () => {
            throw callbackFailure;
        }),
    ).rejects.toBe(callbackFailure);
    expect(
        (
            await query(
                page,
                "includeTranscript=1&page=1&pageSize=10&sort=newest",
            )
        ).pagination,
    ).toEqual({ page: 1, pageSize: 10, total: 24 });

    await fixture.withLibrarySchemaOutage(async () => {
        const outageQuery = new URLSearchParams({
            includeTranscript: "1",
            page: "2",
            pageSize: "10",
            sort: "newest",
        });
        const directResponse = await page.request.get(
            `/api/recordings/query?${outageQuery.toString()}`,
            { timeout: REQUIRED_LIBRARY_BUSY_TIMEOUT_MS + 4_000 },
        );
        expect(directResponse.status()).toBe(500);
        expect(directResponse.headers()["cache-control"]).toContain(
            "private, no-store",
        );
        expect(directResponse.headers()["content-type"]).toContain(
            "application/json",
        );
        const directBody = await directResponse.text();
        expect(directBody).toBe(
            JSON.stringify({ error: "Failed to query recordings" }),
        );
        expect(directBody).not.toMatch(
            /SQLITE|no such table|betterainote-library|file:|\.db\b|\/Users\/|\/tmp\//i,
        );

        const failedResponse = recordingQueryResponse(
            page,
            (url) =>
                url.searchParams.get("includeTranscript") === "1" &&
                url.searchParams.get("page") === "2" &&
                url.searchParams.get("pageSize") === "10" &&
                url.searchParams.get("sort") === "newest",
            REQUIRED_LIBRARY_BUSY_TIMEOUT_MS + 4_000,
        );
        await nextPage(page).click();
        const response = await failedResponse;
        expect(response.status()).toBe(500);
        expect(response.headers()["cache-control"]).toContain(
            "private, no-store",
        );
        expect(response.headers()["content-type"]).toContain(
            "application/json",
        );
        await expect(list(page)).toHaveAttribute("data-list-state", "error");
    });
    await expect(list(page)).toHaveAttribute("data-list-state", "error");

    const retryResponse = recordingQueryResponse(
        page,
        (url) => url.searchParams.get("page") === "2",
    );
    const retry = page.locator('[data-control="recording-list-retry"]');
    await retry.focus();
    await retry.press("Enter");
    const response = await retryResponse;
    expect(response.status()).toBe(200);
    expect(response.headers()["cache-control"]).toContain("private, no-store");
    await expect(list(page)).toHaveAttribute("data-list-state", "ready");
    await expect(previousPage(page)).toBeEnabled();
});
