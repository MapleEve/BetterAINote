import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createClient } from "@libsql/client";
import { expect, type Page, test } from "@playwright/test";
import { ensureSignedIn, putJsonWithRetry } from "./helpers/auth";

const E2E_DATA_DIR = path.resolve(process.cwd(), "tmp/e2e/data");
const E2E_STORAGE_DIR = process.env.PLAYWRIGHT_E2E_STORAGE_DIR
    ? path.resolve(process.cwd(), process.env.PLAYWRIGHT_E2E_STORAGE_DIR)
    : path.resolve(process.cwd(), "tmp/e2e/storage");
const ACTION_RECORDING_PREFIX = "e2e-dashboard-actions-";
let actionRecordingId = `${ACTION_RECORDING_PREFIX}recording`;
const ACTION_RECORDING_TITLE = "E2E dashboard actions source";
const ACTION_RENAMED_TITLE = "E2E dashboard actions renamed";
const ACTION_KEYBOARD_RENAMED_TITLE = "E2E dashboard keyboard renamed";
const ACTION_TAG_NAME = "E2E操作标签";

function nextActionRecordingId() {
    actionRecordingId = `${ACTION_RECORDING_PREFIX}${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    return actionRecordingId;
}

function resolveDatabasePath() {
    return process.env.DATABASE_PATH
        ? path.resolve(process.cwd(), process.env.DATABASE_PATH)
        : path.join(E2E_DATA_DIR, "betterainote-e2e.db");
}

function deriveSiblingDatabasePath(databasePath: string, suffix: string) {
    const parsed = path.parse(databasePath);
    return path.resolve(
        parsed.dir || ".",
        `${parsed.name || "betterainote"}-${suffix}${parsed.ext || ".db"}`,
    );
}

const CORE_DB = resolveDatabasePath();
const LIBRARY_DB = deriveSiblingDatabasePath(CORE_DB, "library");
const TRANSCRIPTS_DB = deriveSiblingDatabasePath(CORE_DB, "transcripts");

function databaseUrl(filePath: string) {
    return pathToFileURL(filePath).href;
}

async function getPlaywrightUserId() {
    const client = createClient({ url: databaseUrl(CORE_DB) });
    try {
        const result = await client.execute({
            sql: "SELECT id FROM `users` WHERE email = ? LIMIT 1",
            args: ["playwright-admin@example.com"],
        });
        const id = result.rows[0]?.id;
        if (typeof id !== "string") {
            throw new Error("Playwright user not found");
        }
        return id;
    } finally {
        await client.close();
    }
}

async function cleanupDashboardActionSeed(userId?: string) {
    const library = createClient({ url: databaseUrl(LIBRARY_DB) });
    const transcripts = createClient({ url: databaseUrl(TRANSCRIPTS_DB) });
    const likePrefix = `${ACTION_RECORDING_PREFIX}%`;
    try {
        await library.execute("PRAGMA busy_timeout = 5000");
        await transcripts.execute("PRAGMA busy_timeout = 5000");
        await transcripts.execute({
            sql: "DELETE FROM transcriptions WHERE recording_id LIKE ?",
            args: [likePrefix],
        });
        await library.execute({
            sql: "DELETE FROM recording_tag_assignments WHERE recording_id LIKE ?",
            args: [likePrefix],
        });
        await library.execute({
            sql: "DELETE FROM transcription_jobs WHERE recording_id LIKE ?",
            args: [likePrefix],
        });
        await library.execute({
            sql: "DELETE FROM recordings WHERE id LIKE ?",
            args: [likePrefix],
        });
        if (userId) {
            await library.execute({
                sql: "DELETE FROM recording_tags WHERE user_id = ? AND name = ?",
                args: [userId, ACTION_TAG_NAME],
            });
        }
    } finally {
        await library.close();
        await transcripts.close();
    }
}

async function seedDashboardActionRecording(
    userId: string,
    options: {
        includeTranscript?: boolean;
        sourceProvider?: string;
        upstreamDeleted?: boolean;
    } = {},
) {
    const now = Date.now();
    const start = now + 60 * 60 * 1000;
    const duration = 180_000;
    // Recording ids are never reused because deletion leaves a tombstone.
    const recordingId = nextActionRecordingId();
    const storagePath = `${userId}/${recordingId}.mp3`;
    const library = createClient({ url: databaseUrl(LIBRARY_DB) });
    const transcripts = createClient({ url: databaseUrl(TRANSCRIPTS_DB) });

    try {
        await cleanupDashboardActionSeed(userId);
        const fixturePath = path.join(E2E_STORAGE_DIR, storagePath);
        await mkdir(path.dirname(fixturePath), { recursive: true });
        await writeFile(fixturePath, Buffer.from("ID3"));

        await library.execute({
            sql: `
                INSERT OR REPLACE INTO recordings (
                    id, user_id, source_provider, source_recording_id, source_version,
                    source_metadata, provider_device_id, filename, duration, start_time,
                    end_time, filesize, file_md5, storage_type, storage_path,
                    downloaded_at, upstream_trashed, upstream_deleted, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `,
            args: [
                recordingId,
                userId,
                options.sourceProvider ?? "ticnote",
                `${recordingId}-source`,
                "1",
                "{}",
                "e2e-device",
                ACTION_RECORDING_TITLE,
                duration,
                start,
                start + duration,
                1024,
                recordingId,
                "local",
                storagePath,
                now,
                0,
                options.upstreamDeleted === false ? 0 : 1,
                now,
                now,
            ],
        });

        if (options.includeTranscript) {
            await transcripts.execute({
                sql: `
                    INSERT OR REPLACE INTO transcriptions (
                        id, recording_id, user_id, text, detected_language,
                        transcription_type, provider, model, provider_job_id,
                        speaker_map, provider_payload, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                `,
                args: [
                    `${recordingId}-transcript`,
                    recordingId,
                    userId,
                    "Speaker 1: 本次产品周会对齐了标题复核和本地删除确认流程。",
                    "zh",
                    "server",
                    "voice-transcribe",
                    "e2e",
                    `${recordingId}-job`,
                    "{}",
                    "{}",
                    now,
                ],
            });
        }
    } finally {
        await library.close();
        await transcripts.close();
    }
}

async function getRecordingSnapshot(userId: string) {
    const library = createClient({ url: databaseUrl(LIBRARY_DB) });
    try {
        const recResult = await library.execute({
            sql: "SELECT filename FROM recordings WHERE id = ? AND user_id = ? LIMIT 1",
            args: [actionRecordingId, userId],
        });
        const tagResult = await library.execute({
            sql: `
                SELECT t.name
                FROM recording_tag_assignments a
                JOIN recording_tags t ON t.id = a.tag_id
                WHERE a.recording_id = ? AND a.user_id = ?
                ORDER BY t.name ASC
            `,
            args: [actionRecordingId, userId],
        });
        return {
            filename: (recResult.rows[0]?.filename as string | undefined) ?? null,
            tags: tagResult.rows.map((row) => String(row.name)),
        };
    } finally {
        await library.close();
    }
}

async function resetDisplayToChinese(page: Page) {
    const response = await putJsonWithRetry(page, "/api/settings/display", {
        dateTimeFormat: "relative",
        itemsPerPage: 50,
        recordingListSortOrder: "newest",
        theme: "dark",
        uiLanguage: "zh-CN",
    });
    expect(response.ok()).toBe(true);
}

async function gotoHydratedDashboard(page: Page) {
    await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
    await expect(
        page.locator(
            '[data-surface="dashboard-workstation"][data-hydrated="true"]',
        ),
    ).toBeVisible();
}

function selectedRecordingTitle(page: Page, title: string | RegExp) {
    return page
        .locator('[data-panel="dashboard-detail-header"]')
        .getByRole("heading", { name: title });
}

function moreActionsMenu(page: Page) {
    return page.locator('[data-menu="recording-more-actions"]');
}

function tagDialog(page: Page) {
    return page.locator('[data-panel="recording-tag-manager"]');
}

function tagDialogCreateInput(page: Page) {
    return tagDialog(page).locator('[data-control="recording-tag-create-name"]');
}

function tagDialogToggle(page: Page, name: string) {
    return tagDialog(page).getByRole("button", { name, exact: true });
}

async function openDashboardRenameEditor(page: Page) {
    await page.locator('[data-control="rename-recording-title"]').click();
    await expect(page.getByLabel("录音标题")).toBeVisible();
}

async function openDashboardTagManager(page: Page) {
    await page.locator('[data-control="recording-tag-manager"]').click();
    await expect(tagDialog(page)).toBeVisible();
}

async function openDeleteLocalConfirmDialog(page: Page) {
    await page.getByRole("button", { name: "更多操作" }).click();
    await moreActionsMenu(page)
        .getByRole("menuitem", { name: /删除本地副本/ })
        .click();
    const dialog = page.getByRole("dialog", { name: /删除本地副本/ });
    await expect(dialog).toBeVisible();
    return dialog;
}

test("dashboard renames, tags, and deletes an upstream-deleted local copy through the new UI", async ({
    page,
}) => {
    let userId: string | null = null;

    try {
        await ensureSignedIn(page);
        userId = await getPlaywrightUserId();
        await resetDisplayToChinese(page);
        await seedDashboardActionRecording(userId);

        await gotoHydratedDashboard(page);
        await page
            .getByRole("button", { name: new RegExp(ACTION_RECORDING_TITLE) })
            .click();
        await expect(
            selectedRecordingTitle(page, ACTION_RECORDING_TITLE),
        ).toHaveText(ACTION_RECORDING_TITLE);

        await openDashboardRenameEditor(page);
        await page.getByLabel("录音标题").fill(ACTION_RENAMED_TITLE);
        await Promise.all([
            page.waitForResponse(
                (response) =>
                    response
                        .url()
                        .includes(`/api/recordings/${actionRecordingId}/rename`) &&
                    response.request().method() === "PATCH" &&
                    response.ok(),
            ),
            page.locator('[data-control="save-recording-title"]').click(),
        ]);
        await expect(
            selectedRecordingTitle(page, ACTION_RENAMED_TITLE),
        ).toHaveText(ACTION_RENAMED_TITLE);
        await expect
            .poll(async () => (await getRecordingSnapshot(userId ?? "")).filename)
            .toBe(ACTION_RENAMED_TITLE);

        await openDashboardTagManager(page);
        await tagDialogCreateInput(page).fill(ACTION_TAG_NAME);
        await Promise.all([
            page.waitForResponse(
                (response) =>
                    response.url().includes("/api/recording-tags") &&
                    response.request().method() === "POST" &&
                    response.ok(),
            ),
            page.waitForResponse(
                (response) =>
                    response
                        .url()
                        .includes(`/api/recordings/${actionRecordingId}/tags`) &&
                    response.request().method() === "PUT" &&
                    response.ok(),
            ),
            tagDialogCreateInput(page).press("Enter"),
        ]);

        const selectedTag = tagDialogToggle(page, ACTION_TAG_NAME);
        await expect(selectedTag).toBeVisible();
        await expect(selectedTag).toHaveAttribute("aria-pressed", "true");
        await expect
            .poll(async () => (await getRecordingSnapshot(userId ?? "")).tags)
            .toEqual([ACTION_TAG_NAME]);

        await Promise.all([
            page.waitForResponse(
                (response) =>
                    response
                        .url()
                        .includes(`/api/recordings/${actionRecordingId}/tags`) &&
                    response.request().method() === "PUT" &&
                    response.ok(),
            ),
            selectedTag.click(),
        ]);
        await expect(selectedTag).toHaveAttribute("aria-pressed", "false");
        await expect
            .poll(async () => (await getRecordingSnapshot(userId ?? "")).tags)
            .toEqual([]);
        await page.keyboard.press("Escape");

        const cancelDeleteDialog = await openDeleteLocalConfirmDialog(page);
        await expect(cancelDeleteDialog).toContainText(
            "这条录音在来源系统中已被删除，本地仅留存缓存副本。",
        );
        await expect(cancelDeleteDialog).toContainText(
            "删除后转写、标签与 AI 标题都会一并清除，且无法恢复。",
        );
        await cancelDeleteDialog
            .getByRole("button", { name: "取消", exact: true })
            .click();
        await expect(
            selectedRecordingTitle(page, ACTION_RENAMED_TITLE),
        ).toHaveText(ACTION_RENAMED_TITLE);
        await expect
            .poll(async () => (await getRecordingSnapshot(userId ?? "")).filename)
            .toBe(ACTION_RENAMED_TITLE);

        const confirmDeleteDialog = await openDeleteLocalConfirmDialog(page);
        await Promise.all([
            page.waitForResponse(
                (response) =>
                    response
                        .url()
                        .includes(`/api/recordings/${actionRecordingId}`) &&
                    response.request().method() === "DELETE" &&
                    response.ok(),
            ),
            confirmDeleteDialog
                .getByRole("button", { name: "永久删除", exact: true })
                .click(),
        ]);

        await expect
            .poll(async () => (await getRecordingSnapshot(userId ?? "")).filename)
            .toBeNull();
        await expect(page.getByText(ACTION_RENAMED_TITLE)).toBeHidden();
    } finally {
        await cleanupDashboardActionSeed(userId ?? undefined);
    }
});

test("dashboard local delete confirmation cancels with Escape or backdrop", async ({
    page,
}) => {
    let userId: string | null = null;
    let deleteAttempts = 0;

    page.on("request", (request) => {
        if (
            request.method() === "DELETE" &&
            new URL(request.url()).pathname ===
                `/api/recordings/${actionRecordingId}`
        ) {
            deleteAttempts += 1;
        }
    });

    async function openDeleteDialog() {
        const moreButton = page.getByRole("button", { name: "更多操作" });
        const dialog = await openDeleteLocalConfirmDialog(page);
        return { dialog, moreButton };
    }

    try {
        await ensureSignedIn(page);
        userId = await getPlaywrightUserId();
        await resetDisplayToChinese(page);
        await seedDashboardActionRecording(userId);

        await gotoHydratedDashboard(page);
        await page
            .getByRole("button", { name: new RegExp(ACTION_RECORDING_TITLE) })
            .click();
        await expect(
            selectedRecordingTitle(page, ACTION_RECORDING_TITLE),
        ).toHaveText(ACTION_RECORDING_TITLE);

        const escapeFlow = await openDeleteDialog();
        await page.keyboard.press("Escape");
        await expect(escapeFlow.dialog).not.toBeVisible();
        await expect(escapeFlow.moreButton).toBeFocused();
        expect(deleteAttempts).toBe(0);
        await expect
            .poll(async () => (await getRecordingSnapshot(userId ?? "")).filename)
            .toBe(ACTION_RECORDING_TITLE);

        const backdropFlow = await openDeleteDialog();
        await expect(async () => {
            await page.mouse.click(8, 8);
            await expect(backdropFlow.dialog).not.toBeVisible({
                timeout: 1000,
            });
        }).toPass({ timeout: 10_000 });
        await expect(backdropFlow.moreButton).toBeFocused();
        expect(deleteAttempts).toBe(0);
        await expect
            .poll(async () => (await getRecordingSnapshot(userId ?? "")).filename)
            .toBe(ACTION_RECORDING_TITLE);
    } finally {
        await cleanupDashboardActionSeed(userId ?? undefined);
    }
});

test("dashboard deletes a source-less local recording through the confirmation flow", async ({
    page,
}) => {
    let userId: string | null = null;

    try {
        await ensureSignedIn(page);
        userId = await getPlaywrightUserId();
        await resetDisplayToChinese(page);
        await seedDashboardActionRecording(userId, {
            sourceProvider: "",
            upstreamDeleted: false,
        });

        await gotoHydratedDashboard(page);
        await page
            .getByRole("button", { name: new RegExp(ACTION_RECORDING_TITLE) })
            .click();
        await expect(
            selectedRecordingTitle(page, ACTION_RECORDING_TITLE),
        ).toHaveText(ACTION_RECORDING_TITLE);

        await page.getByRole("button", { name: "更多操作" }).click();
        const localOnlyMenu = moreActionsMenu(page);
        await expect(
            localOnlyMenu.getByRole("menuitem", { name: "重新转写" }),
        ).toBeVisible();
        const deleteButton = localOnlyMenu.getByRole("menuitem", {
            name: /删除本地副本/,
        });
        await expect(deleteButton).toBeEnabled();
        await deleteButton.click();

        const dialog = page.getByRole("dialog", { name: /删除本地副本/ });
        await expect(dialog).toBeVisible();
        await expect(
            dialog.getByRole("heading", { name: "删除本地副本？" }),
        ).toBeVisible();
        await Promise.all([
            page.waitForResponse(
                (response) =>
                    response
                        .url()
                        .includes(`/api/recordings/${actionRecordingId}`) &&
                    response.request().method() === "DELETE" &&
                    response.ok(),
            ),
            dialog
                .getByRole("button", { name: "永久删除", exact: true })
                .click(),
        ]);

        await expect
            .poll(async () => (await getRecordingSnapshot(userId ?? "")).filename)
            .toBeNull();
        await expect(page.getByText(ACTION_RECORDING_TITLE)).toBeHidden();
    } finally {
        await cleanupDashboardActionSeed(userId ?? undefined);
    }
});

test("dashboard keeps local delete unavailable for synced source recordings", async ({
    page,
}) => {
    let userId: string | null = null;
    let deleteAttempts = 0;

    page.on("request", (request) => {
        if (
            request.method() === "DELETE" &&
            new URL(request.url()).pathname ===
                `/api/recordings/${actionRecordingId}`
        ) {
            deleteAttempts += 1;
        }
    });

    try {
        await ensureSignedIn(page);
        userId = await getPlaywrightUserId();
        await resetDisplayToChinese(page);
        await seedDashboardActionRecording(userId, {
            upstreamDeleted: false,
        });

        await gotoHydratedDashboard(page);
        await page
            .getByRole("button", { name: new RegExp(ACTION_RECORDING_TITLE) })
            .click();
        await expect(
            selectedRecordingTitle(page, ACTION_RECORDING_TITLE),
        ).toHaveText(ACTION_RECORDING_TITLE);

        await page.getByRole("button", { name: "更多操作" }).click();
        const deleteButton = moreActionsMenu(page).getByRole("menuitem", {
            name: /删除本地副本/,
        });
        await expect(deleteButton).toHaveAttribute("aria-disabled", "true");
        await expect(deleteButton).toContainText("来源持有正本");

        await expect(page.getByRole("dialog")).toHaveCount(0);
        expect(deleteAttempts).toBe(0);
    } finally {
        await cleanupDashboardActionSeed(userId ?? undefined);
    }
});

test("dashboard rename keyboard paths cancel on Escape and save on Enter", async ({
    page,
}) => {
    let userId: string | null = null;
    const patchPayloads: unknown[] = [];

    page.on("request", (request) => {
        const requestPath = new URL(request.url()).pathname;
        if (
            request.method() === "PATCH" &&
            requestPath.endsWith(`/api/recordings/${actionRecordingId}/rename`)
        ) {
            patchPayloads.push(request.postDataJSON());
        }
    });

    try {
        await ensureSignedIn(page);
        userId = await getPlaywrightUserId();
        await resetDisplayToChinese(page);
        await seedDashboardActionRecording(userId, {
            includeTranscript: true,
        });

        await gotoHydratedDashboard(page);
        await page
            .getByRole("button", { name: new RegExp(ACTION_RECORDING_TITLE) })
            .click();
        await expect(
            selectedRecordingTitle(page, ACTION_RECORDING_TITLE),
        ).toHaveText(ACTION_RECORDING_TITLE);

        await openDashboardRenameEditor(page);
        await page
            .getByLabel("录音标题")
            .fill("E2E dashboard escape should not save");
        await page.getByLabel("录音标题").press("Escape");
        await expect(page.getByLabel("录音标题")).toHaveCount(0);
        await expect(
            selectedRecordingTitle(page, ACTION_RECORDING_TITLE),
        ).toHaveText(ACTION_RECORDING_TITLE);
        await expect
            .poll(async () => (await getRecordingSnapshot(userId ?? "")).filename)
            .toBe(ACTION_RECORDING_TITLE);
        expect(patchPayloads).toEqual([]);

        await openDashboardRenameEditor(page);
        await page.getByLabel("录音标题").fill(ACTION_KEYBOARD_RENAMED_TITLE);
        await Promise.all([
            page.waitForResponse(
                (response) =>
                    response
                        .url()
                        .includes(`/api/recordings/${actionRecordingId}/rename`) &&
                    response.request().method() === "PATCH" &&
                    response.ok(),
            ),
            page.getByLabel("录音标题").press("Enter"),
        ]);
        await expect(
            selectedRecordingTitle(page, ACTION_KEYBOARD_RENAMED_TITLE),
        ).toHaveText(ACTION_KEYBOARD_RENAMED_TITLE);
        await expect
            .poll(async () => (await getRecordingSnapshot(userId ?? "")).filename)
            .toBe(ACTION_KEYBOARD_RENAMED_TITLE);
        expect(patchPayloads).toEqual([
            { filename: ACTION_KEYBOARD_RENAMED_TITLE },
        ]);
    } finally {
        await cleanupDashboardActionSeed(userId ?? undefined);
    }
});

test("dashboard AI rename configured service blocks recordings without transcripts", async ({
    page,
}) => {
    let userId: string | null = null;

    try {
        await ensureSignedIn(page);
        userId = await getPlaywrightUserId();
        await resetDisplayToChinese(page);
        const configResponse = await putJsonWithRetry(
            page,
            "/api/settings/title-generation",
            {
                titleGenerationApiKey: "e2e-dashboard-actions-key",
                titleGenerationBaseUrl: "http://127.0.0.1:9/v1",
                titleGenerationModel: "e2e-dashboard-actions-model",
            },
        );
        expect(configResponse.ok()).toBe(true);
        await seedDashboardActionRecording(userId, {
            includeTranscript: false,
        });

        await gotoHydratedDashboard(page);
        await page
            .getByRole("button", { name: new RegExp(ACTION_RECORDING_TITLE) })
            .click();

        await page.getByRole("button", { name: "AI 重命名", exact: true }).click();
        const dialog = page.locator('[data-control="ai-rename-preview"]');
        await expect(dialog).toBeVisible();
        await expect(dialog).toHaveAttribute(
            "data-preview-state",
            "unavailable",
        );
        await expect(dialog).toContainText("需要先生成本地转录");
        await expect(
            dialog.getByRole("button", { name: "重新生成" }),
        ).toHaveCount(0);
        await expect(
            dialog.getByRole("button", { name: "应用" }),
        ).toBeDisabled();
    } finally {
        await putJsonWithRetry(page, "/api/settings/title-generation", {
            titleGenerationApiKey: null,
            titleGenerationBaseUrl: null,
            titleGenerationModel: null,
        });
        await cleanupDashboardActionSeed(userId ?? undefined);
    }
});
