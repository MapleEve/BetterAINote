import { expect, test } from "@playwright/test";
import { ensureSignedIn } from "./helpers/auth";

test("first-run setup stands alone and leads back to the workspace", async ({
    page,
}) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await ensureSignedIn(page);
    await page.goto("/onboarding", { waitUntil: "domcontentloaded" });

    await expect(page.getByRole("main", { name: /^第 \d 步 · / })).toBeVisible();
    await expect(page.locator('[data-control="app-route-shell"]')).toHaveCount(
        0,
    );
    await expect(page.getByRole("navigation", { name: "主导航" })).toHaveCount(0);

    await page.getByRole("link", { exact: true, name: "返回工作台" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
});
