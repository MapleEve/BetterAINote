import { expect, type Page } from "@playwright/test";

/** The dashboard avatar; it opens the account menu and gets the focus back. */
export function accountMenuTrigger(page: Page) {
    return page.locator('[data-control="dashboard-account-menu"]');
}

export async function openSettingsFromAccountMenu(page: Page) {
    const settingsItem = page.locator('[data-control="dashboard-settings"]');
    await expect(async () => {
        if (!(await settingsItem.isVisible())) {
            await accountMenuTrigger(page).click({ timeout: 2_000 });
        }
        await settingsItem.click({ timeout: 2_000 });
    }).toPass({ timeout: 15_000 });
}
