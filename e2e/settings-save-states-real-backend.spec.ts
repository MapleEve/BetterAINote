import path from "node:path";
import { pathToFileURL } from "node:url";
import { createClient } from "@libsql/client";
import { expect, type Page, test } from "@playwright/test";
import { ensureSignedIn, putJsonWithRetry } from "./helpers/auth";

const E2E_ROOT = path.resolve(
    process.env.PLAYWRIGHT_E2E_ROOT ?? path.join(process.cwd(), "tmp/e2e"),
);
const CORE_DB = path.resolve(
    process.env.DATABASE_PATH ??
        path.join(E2E_ROOT, "data", "betterainote-e2e.db"),
);

const DISPLAY_DEFAULTS = {
    dateTimeFormat: "relative",
    displayDensity: "comfy",
    itemsPerPage: 50,
    recordingListSortOrder: "newest",
    theme: "light",
    uiLanguage: "zh-CN",
};

async function lockCoreDatabase() {
    if (!CORE_DB.startsWith(`${E2E_ROOT}${path.sep}`)) {
        throw new Error(`Refusing to lock a non-E2E database: ${CORE_DB}`);
    }
    const client = createClient({ url: pathToFileURL(CORE_DB).href });
    await client.execute("PRAGMA busy_timeout = 5000");
    await client.execute("BEGIN EXCLUSIVE");
    return async () => {
        await client.execute("COMMIT");
        client.close();
    };
}

async function resetSettings(page: Page) {
    for (const [endpoint, data] of [
        ["display", DISPLAY_DEFAULTS],
        [
            "transcription",
            { autoTranscribe: true, defaultTranscriptionLanguage: null },
        ],
    ] as const) {
        const response = await putJsonWithRetry(
            page,
            `/api/settings/${endpoint}`,
            data,
        );
        expect(response.ok()).toBe(true);
    }
}

async function openSection(page: Page, _section: string, name: string) {
    const dialog = page.getByRole("dialog", { name: /^(设置|Settings)$/ });
    if (!(await dialog.isVisible())) {
        await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
        await expect(
            page.locator(
                '[data-surface="dashboard-workstation"][data-hydrated="true"]',
            ),
        ).toBeVisible();
        await page.locator('[data-control="dashboard-settings"]').click();
        await expect(dialog).toBeVisible();
    }
    const navButton = dialog.getByRole("button", { exact: true, name });
    if (await navButton.isVisible()) {
        await navButton.click();
    }
    const panel = dialog.getByRole("region", { exact: true, name });
    await expect(panel).toHaveAttribute("aria-busy", "false");
    return panel;
}

const status = (page: Page) =>
    page.locator('[data-slot="save-status"]');

test.beforeEach(async ({ page }) => {
    await ensureSignedIn(page);
    await resetSettings(page);
});

test.afterEach(async ({ page }) => {
    await resetSettings(page);
});

test("a locked database shows the save error, restores the value, and a retry persists", async ({
    page,
}) => {
    const panel = await openSection(page, "transcription", "转录设置");
    const toggle = panel.getByRole("switch", { name: "自动转录新录音" });
    await expect(toggle).toBeChecked();

    const release = await lockCoreDatabase();
    try {
        await toggle.click();
        await expect(status(page)).toHaveText("保存中");
        await expect(toggle).toBeDisabled();
        await expect(status(page)).toHaveAttribute("data-state", "error", {
            timeout: 30_000,
        });
    } finally {
        await release();
    }
    await expect(panel.getByRole("alert")).toHaveText(
        "保存失败，已恢复原值",
    );
    await expect(toggle).toBeChecked();
    await expect(toggle).toBeEnabled();

    await toggle.click();
    await expect(status(page)).toHaveText("已保存");
    await expect(status(page)).toHaveCount(0);
    await page.reload({ waitUntil: "domcontentloaded" });
    const reloaded = await openSection(page, "transcription", "转录设置");
    await expect(
        reloaded.getByRole("switch", { name: "自动转录新录音" }),
    ).not.toBeChecked();
});

test("keyboard saves keep focus on the control and typed numbers persist whole", async ({
    page,
}) => {
    const panel = await openSection(page, "appearance", "显示设置");
    const itemsPerPage = panel.locator("#display-items-per-page");
    await itemsPerPage.click();
    await page.keyboard.press("ControlOrMeta+A");
    const saved = page.waitForRequest(
        (request) =>
            request.method() === "PUT" &&
            request.url().endsWith("/api/settings/display"),
    );
    await page.keyboard.type("25", { delay: 60 });
    expect((await saved).postDataJSON()).toEqual({ itemsPerPage: 25 });
    await expect(status(page)).toHaveText("已保存");
    await expect(itemsPerPage).toBeFocused();

    const order = panel.getByRole("combobox", { name: "列表排序" });
    await order.focus();
    await page.keyboard.press("Enter");
    await page.getByRole("option", { name: "按名称" }).press("Enter");
    await expect(order).toHaveText("按名称");
    await expect(order).toBeEnabled();
    await expect(order).toBeFocused();

    await itemsPerPage.click();
    await order.click();
    await page.getByRole("option", { name: "最早在前" }).click();
    await expect(order).toHaveText("最早在前");
    await expect(order).toBeEnabled();
    await expect(order).toBeFocused();

    const misc = await openSection(page, "misc", "杂项");
    const toggle = misc.getByRole("switch", { name: "启用后台同步" });
    const original = await toggle.isChecked();
    await toggle.focus();
    await page.keyboard.press("Space");
    await expect(status(page)).toHaveText("已保存");
    await expect(toggle).toBeFocused();
    await page.keyboard.press("Space");
    await expect(toggle).toBeChecked({ checked: original });
    await expect(status(page)).toHaveText("已保存");

    await openSection(page, "appearance", "显示设置");
    await expect(itemsPerPage).toHaveValue("25");
});

test("theme and language apply at once and the next document is already English", async ({
    page,
}) => {
    const panel = await openSection(page, "appearance", "显示设置");
    const root = page.locator("html");
    await panel.getByRole("radio", { name: "深色" }).click();
    await expect(root).toHaveAttribute("data-theme", "dark");
    await expect(status(page)).toHaveText("已保存");

    await panel.getByRole("combobox", { name: "界面语言" }).click();
    await page.getByRole("option", { name: "English" }).click();
    await expect(
        page.getByRole("heading", { name: "Display Settings" }),
    ).toBeVisible();
    await expect(root).toHaveAttribute("lang", "en");
    await expect(status(page)).toHaveText("Saved");

    // What the server sends before any script runs, so nothing can flash.
    const html = await (await page.request.get("/dashboard")).text();
    expect(html).toContain('<html lang="en"');
    expect(html).toContain("All recordings");
    expect(html).not.toContain("全部录音");

    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(root).toHaveAttribute("data-theme", "dark");
    const reloaded = await openSection(page, "appearance", "Display Settings");
    await expect(
        reloaded.getByRole("heading", { name: "Display Settings" }),
    ).toBeVisible();
});

test("a second open tab follows a theme change instead of reverting it", async ({
    context,
    page,
}) => {
    const panel = await openSection(page, "appearance", "显示设置");
    const other = await context.newPage();
    await openSection(other, "misc", "杂项");
    await expect(other.locator("html")).toHaveAttribute("data-theme", "light");

    await panel.getByRole("radio", { name: "深色" }).click();
    await expect(status(page)).toHaveText("已保存");
    await expect(other.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(status(page)).toHaveCount(0);
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await page.reload({ waitUntil: "domcontentloaded" });
    const reloaded = await openSection(page, "appearance", "显示设置");
    await expect(reloaded.getByRole("radio", { name: "深色" })).toBeChecked();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await other.close();
});

test("the dashboard top bar never covers the settings header", async ({
    page,
}) => {
    for (const viewport of [
        { height: 900, width: 1440 },
        { height: 844, width: 390 },
    ]) {
        await page.setViewportSize(viewport);
        await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
        await expect(
            page.locator('[data-surface="dashboard-workstation"]'),
        ).toHaveAttribute("data-state", "ready");
        await page.locator('[data-control="dashboard-settings"]').click();
        const dialog = page.getByRole("dialog", { name: "设置" });
        const title = dialog.getByText("本地部署", { exact: true });
        await expect(title).toBeVisible();
        const box = await title.boundingBox();
        if (!box) throw new Error("Settings title has no box");
        // A real pointer hit fails when another layer covers the point.
        await title.hover({ position: { x: 4, y: 2 } });
        expect(box.y).toBeGreaterThanOrEqual(0);
    }
});

test("a default provider without a connected source is rejected and changes nothing", async ({
    page,
}) => {
    const endpoint = "/api/settings/transcription";
    const sources = (await (
        await page.request.get("/api/data-sources")
    ).json()) as { sources: Array<{ connected: boolean; provider: string }> };
    expect(
        sources.sources.find((source) => source.provider === "dingtalk-a1")
            ?.connected,
    ).toBe(false);
    const before = await (await page.request.get(endpoint)).json();

    const response = await page.request.put(endpoint, {
        data: { defaultTranscriptionProvider: "dingtalk-a1" },
    });
    expect(response.status()).toBe(400);
    expect(await (await page.request.get(endpoint)).json()).toEqual(before);
});

test("VoScript keeps the form after a locked save, then stores it without exposing the key", async ({
    page,
}) => {
    const apiKey = "fake-voscript-e2e-key";
    const parameters = {
        privateTranscriptionDenoiseModel: "none",
        privateTranscriptionMaxInflightJobs: 1,
        privateTranscriptionMaxSpeakers: 0,
        privateTranscriptionMinSpeakers: 0,
        privateTranscriptionNoRepeatNgramSize: 0,
        privateTranscriptionSnrThreshold: null,
    };
    const resetVoScript = async () => {
        const response = await putJsonWithRetry(
            page,
            "/api/settings/voscript",
            {
                ...parameters,
                privateTranscriptionApiKey: null,
                privateTranscriptionBaseUrl: null,
            },
        );
        expect(response.ok()).toBe(true);
    };

    await resetVoScript();
    try {
        const panel = await openSection(page, "voscript", "VoScript 服务");
        const connection = panel.getByRole("group", { name: "服务连接操作" });
        const runtime = panel.getByRole("group", {
            name: "转录运行参数操作",
        });
        const url = panel.locator("#voscript-base-url");
        const key = panel.locator("#voscript-api-key");
        const snr = panel.locator("#voscript-snr-threshold");
        await expect(panel.locator("#voscript-connection-status")).toBeVisible();

        await url.fill("http://127.0.0.1:9");
        await key.fill(apiKey);
        await snr.fill("12.5");
        const release = await lockCoreDatabase();
        try {
            await connection
                .getByRole("button", { name: "保存服务连接" })
                .click();
            await expect(status(page)).toHaveText("保存中");
            await expect(url).toBeDisabled();
            await expect(status(page)).toHaveAttribute("data-state", "error", {
                timeout: 30_000,
            });
        } finally {
            await release();
        }
        await expect(connection.getByRole("alert")).toHaveText(
            "保存失败，已保留填写内容",
        );
        await expect(url).toHaveValue("http://127.0.0.1:9");
        await expect(key).toHaveValue(apiKey);

        await connection.getByRole("button", { name: "保存服务连接" }).click();
        await expect(status(page)).toHaveText("已保存");
        await expect(key).toHaveValue("");
        await expect(snr).toHaveValue("12.5");
        await runtime.getByRole("button", { name: "保存转录运行参数" }).click();
        await expect(runtime.getByRole("status")).toHaveText("已保存");

        const readback = await page.request.get("/api/settings/voscript");
        const body = await readback.text();
        expect(JSON.parse(body)).toEqual({
            ...parameters,
            privateTranscriptionApiKeySet: true,
            privateTranscriptionBaseUrl: "http://127.0.0.1:9",
            privateTranscriptionSnrThreshold: 12.5,
        });
        expect(body).not.toContain(apiKey);

        await page.reload({ waitUntil: "domcontentloaded" });
        const reloadedPanel = await openSection(
            page,
            "voscript",
            "VoScript 服务",
        );
        const reloadedSnr = reloadedPanel.locator("#voscript-snr-threshold");
        const reloadedRuntime = reloadedPanel.getByRole("group", {
            name: "转录运行参数操作",
        });
        await expect(reloadedSnr).toHaveValue("12.5");
        await reloadedSnr.fill("");
        // Blank falls back to the default instead of lifting the job limit.
        await reloadedPanel.locator("#voscript-max-inflight-jobs").fill("");
        await reloadedRuntime
            .getByRole("button", { name: "保存转录运行参数" })
            .click();
        await expect(reloadedRuntime.getByRole("status")).toHaveText("已保存");
        await page.reload({ waitUntil: "domcontentloaded" });
        const finalPanel = await openSection(page, "voscript", "VoScript 服务");
        await expect(finalPanel).toHaveAttribute("aria-busy", "false");
        await expect(finalPanel.locator("#voscript-snr-threshold")).toHaveValue(
            "",
        );
        await expect(
            finalPanel.locator("#voscript-max-inflight-jobs"),
        ).toHaveValue("1");
        expect(await page.content()).not.toContain(apiKey);
    } finally {
        await resetVoScript();
    }
});
