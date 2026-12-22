import { expect, type Page, test } from "@playwright/test";
import { ensureSignedIn, putJsonWithRetry } from "./helpers/auth";
import { createRecordingListCompletionFixture } from "./helpers/recording-list-completion-database";

const SOURCE_FILTER_STORAGE_KEY = "dashboard-source-filter-provider";

const rows = (page: Page) =>
    page.locator('[data-control="dashboard-recording-row"]');
const row = (page: Page, id: string) =>
    page.locator(
        `[data-control="dashboard-recording-row"][data-recording-id="${id}"]`,
    );

async function expectFavorites(
    page: Page,
    expected: { all: number; tags: number; transcribed: number },
) {
    for (const [value, count] of Object.entries(expected)) {
        await expect(
            page.locator(
                `[data-favorite="${value}"] [data-part="dashboard-favorite-count"]`,
            ),
        ).toHaveText(String(count));
    }
}

async function selectStoredSource(page: Page, provider: string | null) {
    await page.evaluate(
        ({ key, value }) => {
            if (value) window.localStorage.setItem(key, value);
            else window.localStorage.removeItem(key);
        },
        { key: SOURCE_FILTER_STORAGE_KEY, value: provider },
    );
    await page.reload({ waitUntil: "domcontentloaded" });
}

test("sidebar favorites show library totals across paging, filters, source, and deletion", async ({
    page,
}) => {
    const fixture = await createRecordingListCompletionFixture();
    let savedDisplay: {
        itemsPerPage: number;
        recordingListSortOrder: string;
        uiLanguage: string;
    } | null = null;
    try {
        await ensureSignedIn(page);
        const seed = await fixture.seed(await fixture.getUserId());
        const saved = await page.request.get("/api/settings/display");
        expect(saved.ok()).toBe(true);
        savedDisplay = await saved.json();
        const display = await putJsonWithRetry(page, "/api/settings/display", {
            itemsPerPage: 10,
            recordingListSortOrder: "newest",
            uiLanguage: "zh-CN",
        });
        expect(display.ok()).toBe(true);

        const library = { all: 24, tags: 2, transcribed: 1 };

        await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
        await expect(rows(page)).toHaveCount(10);
        await expectFavorites(page, library);

        // Page 3 holds four untagged recordings without a transcript.
        await page.locator('[data-control="recording-list-next-page"]').click();
        await expect(row(page, seed.expectedNewestOrder[10])).toBeVisible();
        await page.locator('[data-control="recording-list-next-page"]').click();
        await expect(rows(page)).toHaveCount(4);
        await expectFavorites(page, library);

        await page.locator('[data-favorite="transcribed"]').click();
        await expect(rows(page)).toHaveCount(1);
        await expectFavorites(page, library);
        await page.locator('[data-favorite="tags"]').click();
        await expect(rows(page)).toHaveCount(8);
        await expectFavorites(page, library);

        // Plaud owns the odd-indexed half of the library.
        await selectStoredSource(page, "plaud");
        await expect(rows(page)).toHaveCount(4);
        await expectFavorites(page, { all: 12, tags: 2, transcribed: 0 });
        await selectStoredSource(page, null);
        await expect(rows(page)).toHaveCount(8);
        await page.locator('[data-favorite="all"]').click();
        await expect(rows(page)).toHaveCount(10);
        await expectFavorites(page, library);

        const deletable = row(page, seed.ids[4]);
        await deletable.click();
        await expect(deletable).toHaveAttribute("data-state", "selected");
        await page.getByRole("button", { name: "更多操作" }).click();
        await page.getByRole("menuitem", { name: /删除本地副本/ }).click();
        await page
            .getByRole("dialog", { name: /删除本地副本/ })
            .getByRole("button", { exact: true, name: "永久删除" })
            .click();
        await expect(deletable).toHaveCount(0);
        await expectFavorites(page, { ...library, all: 23 });
        // The page refills from the server instead of staying one row short.
        await expect(rows(page)).toHaveCount(10);
        await page.reload({ waitUntil: "domcontentloaded" });
        await expectFavorites(page, { ...library, all: 23 });
    } finally {
        if (savedDisplay) {
            const { itemsPerPage, recordingListSortOrder, uiLanguage } =
                savedDisplay;
            await putJsonWithRetry(page, "/api/settings/display", {
                itemsPerPage,
                recordingListSortOrder,
                uiLanguage,
            });
        }
        await fixture.dispose();
    }
});
