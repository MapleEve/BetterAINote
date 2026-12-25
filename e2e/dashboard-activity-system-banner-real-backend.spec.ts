import path from "node:path";
import { pathToFileURL } from "node:url";
import { createClient } from "@libsql/client";
import { expect, test, type Page, type Response } from "@playwright/test";
import { ensureSignedIn } from "./helpers/auth";

const E2E_ROOT = path.resolve(
    process.env.PLAYWRIGHT_E2E_ROOT ?? path.join(process.cwd(), "tmp/e2e"),
);
const CORE_DB = path.join(E2E_ROOT, "data", "betterainote-e2e.db");
const LIBRARY_DB = path.join(E2E_ROOT, "data", "betterainote-e2e-library.db");
const PLAYWRIGHT_USER_EMAIL = "playwright-admin@example.com";
const ACTIVITY_RECORDING_ID = "e2e-activity-system-banner-recording";
const ACTIVITY_JOB_ID = "e2e-activity-system-banner-job";

type WorkerStateSnapshot = {
    createdAt: number;
    id: string;
    isRunning: number;
    lastError: string | null;
    lastFinishedAt: number | null;
    lastHeartbeatAt: number | null;
    lastStartedAt: number | null;
    lastSummary: string | null;
    manualTriggerRequestedAt: number | null;
    nextRunAt: number | null;
    updatedAt: number;
    userId: string;
} | null;

function databaseUrl(databasePath: string) {
    const resolved = path.resolve(databasePath);
    if (resolved !== E2E_ROOT && !resolved.startsWith(`${E2E_ROOT}${path.sep}`)) {
        throw new Error(`Refusing to access database outside E2E root: ${resolved}`);
    }
    return pathToFileURL(resolved).href;
}

function openDb(databasePath: string) {
    const client = createClient({ url: databaseUrl(databasePath) });
    const rawExecute = client.execute.bind(client);
    const executeWithRetry = (async (
        ...args: Parameters<typeof rawExecute>
    ) => {
        const delays = [50, 100, 200, 400, 800, 1200];
        for (let attempt = 0; ; attempt += 1) {
            try {
                return await rawExecute(...args);
            } catch (error) {
                const delay = delays[attempt];
                const message =
                    error instanceof Error ? error.message : String(error);
                if (
                    delay == null ||
                    !/SQLITE_BUSY|database is locked/i.test(message)
                ) {
                    throw error;
                }
                await new Promise((resolve) => setTimeout(resolve, delay));
            }
        }
    }) as typeof client.execute;
    client.execute = executeWithRetry;
    return client;
}

async function getPlaywrightUserId() {
    const core = openDb(CORE_DB);
    try {
        const result = await core.execute({
            sql: "SELECT id FROM users WHERE email = ? LIMIT 1",
            args: [PLAYWRIGHT_USER_EMAIL],
        });
        const userId = result.rows[0]?.id;
        if (typeof userId !== "string") {
            throw new Error("Playwright user was not created");
        }
        return userId;
    } finally {
        await core.close();
    }
}

async function snapshotWorkerState(userId: string): Promise<WorkerStateSnapshot> {
    const core = openDb(CORE_DB);
    try {
        const result = await core.execute({
            sql: `
                SELECT id, user_id, last_heartbeat_at, last_started_at,
                    last_finished_at, next_run_at, manual_trigger_requested_at,
                    is_running, last_error, last_summary, created_at, updated_at
                FROM sync_worker_state
                WHERE user_id = ?
                LIMIT 1
            `,
            args: [userId],
        });
        const row = result.rows[0];
        if (!row) return null;
        return {
            createdAt: Number(row.created_at),
            id: String(row.id),
            isRunning: Number(row.is_running),
            lastError: row.last_error === null ? null : String(row.last_error),
            lastFinishedAt:
                row.last_finished_at === null
                    ? null
                    : Number(row.last_finished_at),
            lastHeartbeatAt:
                row.last_heartbeat_at === null
                    ? null
                    : Number(row.last_heartbeat_at),
            lastStartedAt:
                row.last_started_at === null ? null : Number(row.last_started_at),
            lastSummary:
                row.last_summary === null ? null : String(row.last_summary),
            manualTriggerRequestedAt:
                row.manual_trigger_requested_at === null
                    ? null
                    : Number(row.manual_trigger_requested_at),
            nextRunAt:
                row.next_run_at === null ? null : Number(row.next_run_at),
            updatedAt: Number(row.updated_at),
            userId: String(row.user_id),
        };
    } finally {
        await core.close();
    }
}

async function restoreWorkerState(userId: string, snapshot: WorkerStateSnapshot) {
    const core = openDb(CORE_DB);
    try {
        await core.execute({
            sql: "DELETE FROM sync_worker_state WHERE user_id = ?",
            args: [userId],
        });
        if (!snapshot) return;
        await core.execute({
            sql: `
                INSERT INTO sync_worker_state (
                    id, user_id, last_heartbeat_at, last_started_at,
                    last_finished_at, next_run_at, manual_trigger_requested_at,
                    is_running, last_error, last_summary, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `,
            args: [
                snapshot.id,
                snapshot.userId,
                snapshot.lastHeartbeatAt,
                snapshot.lastStartedAt,
                snapshot.lastFinishedAt,
                snapshot.nextRunAt,
                snapshot.manualTriggerRequestedAt,
                snapshot.isRunning,
                snapshot.lastError,
                snapshot.lastSummary,
                snapshot.createdAt,
                snapshot.updatedAt,
            ],
        });
    } finally {
        await core.close();
    }
}

async function seedWorkerState(
    userId: string,
    options: {
        lastError?: string | null;
        lastSummary?: {
            errorCount: number;
            newRecordings: number;
            removedRecordings: number;
            updatedRecordings: number;
        } | null;
        manualTriggerRequested?: boolean;
        running?: boolean;
        stale?: boolean;
    },
) {
    const core = openDb(CORE_DB);
    const now = Date.now();
    const heartbeatAt = options.stale ? now - 180_000 : now;
    const running = options.running ?? false;
    try {
        await core.execute({
            sql: `
                INSERT INTO sync_worker_state (
                    id, user_id, last_heartbeat_at, last_started_at,
                    last_finished_at, next_run_at, manual_trigger_requested_at,
                    is_running, last_error, last_summary, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(user_id) DO UPDATE SET
                    last_heartbeat_at = excluded.last_heartbeat_at,
                    last_started_at = excluded.last_started_at,
                    last_finished_at = excluded.last_finished_at,
                    next_run_at = excluded.next_run_at,
                    manual_trigger_requested_at = excluded.manual_trigger_requested_at,
                    is_running = excluded.is_running,
                    last_error = excluded.last_error,
                    last_summary = excluded.last_summary,
                    updated_at = excluded.updated_at
            `,
            args: [
                "e2e-activity-system-banner-worker",
                userId,
                heartbeatAt,
                running ? now : now - 1_000,
                running ? null : now,
                now + 300_000,
                options.manualTriggerRequested ? now : null,
                running ? 1 : 0,
                options.lastError ?? null,
                options.lastSummary ? JSON.stringify(options.lastSummary) : null,
                now,
                now,
            ],
        });
    } finally {
        await core.close();
    }
}

async function seedActiveRecording(userId: string) {
    const library = openDb(LIBRARY_DB);
    const now = Date.now();
    try {
        await library.execute({
            sql: "DELETE FROM transcription_jobs WHERE id = ? OR recording_id = ?",
            args: [ACTIVITY_JOB_ID, ACTIVITY_RECORDING_ID],
        });
        await library.execute({
            sql: "DELETE FROM recordings WHERE id = ?",
            args: [ACTIVITY_RECORDING_ID],
        });
        await library.execute({
            sql: `
                INSERT INTO recordings (
                    id, user_id, source_provider, source_recording_id,
                    source_version, source_metadata, provider_device_id,
                    filename, duration, start_time, end_time, filesize,
                    file_md5, storage_type, storage_path, downloaded_at,
                    upstream_trashed, upstream_deleted, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `,
            args: [
                ACTIVITY_RECORDING_ID,
                userId,
                "ticnote",
                `${ACTIVITY_RECORDING_ID}-source`,
                "1",
                "{}",
                "e2e-activity-device",
                "E2E Activity progress",
                120_000,
                now - 120_000,
                now,
                2_048,
                ACTIVITY_RECORDING_ID,
                "local",
                "",
                null,
                0,
                0,
                now,
                now,
            ],
        });
        await library.execute({
            sql: `
                INSERT INTO transcription_jobs (
                    id, user_id, recording_id, status, force, provider,
                    model, provider_job_id, remote_status, attempts,
                    last_error, requested_at, started_at, completed_at,
                    next_poll_at, created_at, updated_at
                ) VALUES (?, ?, ?, 'processing', 0, 'voice-transcribe',
                    'e2e', 'e2e-activity-remote-job', 'transcribing', 1,
                    NULL, ?, ?, NULL, ?, ?, ?)
            `,
            args: [
                ACTIVITY_JOB_ID,
                userId,
                ACTIVITY_RECORDING_ID,
                now - 60_000,
                now - 45_000,
                now + 60_000,
                now - 60_000,
                now,
            ],
        });
    } finally {
        await library.close();
    }
}

/** Only recordings with local audio can have an active transcription job. */
async function giveActiveRecordingAudio() {
    const library = openDb(LIBRARY_DB);
    try {
        await library.execute({
            sql: "UPDATE recordings SET storage_path = ? WHERE id = ?",
            args: ["e2e/activity-progress.m4a", ACTIVITY_RECORDING_ID],
        });
    } finally {
        await library.close();
    }
}

async function clearActiveRecording() {
    const library = openDb(LIBRARY_DB);
    try {
        await library.execute({
            sql: "DELETE FROM transcription_jobs WHERE id = ? OR recording_id = ?",
            args: [ACTIVITY_JOB_ID, ACTIVITY_RECORDING_ID],
        });
        await library.execute({
            sql: "DELETE FROM recordings WHERE id = ?",
            args: [ACTIVITY_RECORDING_ID],
        });
    } finally {
        await library.close();
    }
}

function systemBanner(page: Page, state: string) {
    return page.locator(`[data-control="system-banner"][data-state="${state}"]`);
}

function activityItem(page: Page, title: string) {
    return page
        .locator('[data-panel="dashboard-activity"] li')
        .filter({ hasText: title });
}

async function openDashboard(page: Page) {
    await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
    await expect(
        page.locator('[data-surface="dashboard-workstation"]'),
    ).toHaveAttribute("data-state", "ready");
}

async function openActivity(page: Page) {
    await page.locator('[data-control="dashboard-activity"]').click();
    await expect(page.locator('[data-panel="dashboard-activity"]')).toBeVisible();
}

function isManualSyncPost(response: Response) {
    return (
        new URL(response.url()).pathname === "/api/data-sources/sync" &&
        response.request().method() === "POST"
    );
}

function waitForManualSyncPost(page: Page) {
    return page.waitForResponse(
        (response) =>
            isManualSyncPost(response) && response.request().postData() === null,
    );
}

test("Activity and system banner render real SQLite worker states", async ({
    page,
}) => {
    await ensureSignedIn(page);
    const userId = await getPlaywrightUserId();
    const workerState = await snapshotWorkerState(userId);

    try {
        await seedWorkerState(userId, {
            lastError: "Worker runtime unavailable while starting source sync",
        });
        await openDashboard(page);
        await expect(systemBanner(page, "runtime-unavailable")).toBeVisible();

        await seedWorkerState(userId, { lastError: "database is locked" });
        await openDashboard(page);
        await expect(systemBanner(page, "db-locked")).toBeVisible();

        await seedWorkerState(userId, {
            lastError: "EACCES: permission denied, scandir source cache",
        });
        await openDashboard(page);
        await expect(systemBanner(page, "permission-denied")).toBeVisible();

        await seedWorkerState(userId, { manualTriggerRequested: true });
        await openDashboard(page);
        await openActivity(page);
        await expect(activityItem(page, "更新请求已加入队列")).toBeVisible();
        await expect(activityItem(page, "正在更新来源")).toHaveCount(0);

        await seedWorkerState(userId, { running: true });
        await openDashboard(page);
        await openActivity(page);
        await expect(activityItem(page, "正在更新来源")).toBeVisible();

        await seedWorkerState(userId, {
            lastSummary: {
                errorCount: 0,
                newRecordings: 2,
                removedRecordings: 1,
                updatedRecordings: 3,
            },
        });
        await openDashboard(page);
        await openActivity(page);
        await expect(activityItem(page, "最近一次更新完成")).toContainText(
            "新增 2，更新 3，移除 1。",
        );

        await page.context().setOffline(true);
        await expect(systemBanner(page, "offline")).toBeVisible();
        await page.context().setOffline(false);
        await expect(systemBanner(page, "offline")).toHaveCount(0);
    } finally {
        await page.context().setOffline(false);
        await restoreWorkerState(userId, workerState);
    }
});

test("a dismissed sync result returns only with the next result", async ({
    page,
}) => {
    // The page polls the worker state every 30s.
    test.setTimeout(150_000);
    await ensureSignedIn(page);
    const userId = await getPlaywrightUserId();
    const workerState = await snapshotWorkerState(userId);
    const partialFailure = {
        errorCount: 1,
        newRecordings: 0,
        removedRecordings: 0,
        updatedRecordings: 0,
    };

    try {
        await seedWorkerState(userId, { lastSummary: partialFailure });
        await openDashboard(page);
        await openActivity(page);
        const panel = page.locator('[data-panel="dashboard-activity"]');
        const item = activityItem(page, "部分来源更新失败");
        await item
            .getByRole("button", { name: "忽略 部分来源更新失败" })
            .click();
        await expect(item).toHaveCount(0);
        await expect(panel).not.toContainText(
            "来源同步与转写任务都在正常运行",
        );

        const statusPoll = () =>
            page.waitForResponse(
                (response) =>
                    new URL(response.url()).pathname ===
                        "/api/data-sources/sync" &&
                    response.request().method() === "GET",
                { timeout: 60_000 },
            );
        await statusPoll();
        await expect(item).toHaveCount(0);

        await seedWorkerState(userId, { lastSummary: partialFailure });
        await statusPoll();
        await expect(item).toBeVisible();
    } finally {
        await restoreWorkerState(userId, workerState);
    }
});

test("Activity actions and banner actions use real dashboard manual-sync POSTs", async ({
    page,
}) => {
    test.setTimeout(120_000);
    await ensureSignedIn(page);
    const userId = await getPlaywrightUserId();
    const workerState = await snapshotWorkerState(userId);
    const manualSyncResponses: Response[] = [];
    const captureManualSyncPost = (response: Response) => {
        if (isManualSyncPost(response)) {
            manualSyncResponses.push(response);
        }
    };
    page.on("response", captureManualSyncPost);

    try {
        await seedActiveRecording(userId);
        await seedWorkerState(userId, {
            lastError: "Worker runtime unavailable while starting source sync",
        });
        await openDashboard(page);
        const noAudioNotice = page.locator(
            '[data-surface="dashboard-recording-player"] [data-part="dashboard-recording-player-no-audio"]',
        );
        await expect(noAudioNotice).toBeVisible();
        await expect(systemBanner(page, "runtime-unavailable")).toBeVisible();

        const retrySyncResponse = waitForManualSyncPost(page);
        await systemBanner(page, "runtime-unavailable")
            .getByRole("button", { name: "重试同步", exact: true })
            .click();
        expect((await retrySyncResponse).status()).toBe(400);

        await openActivity(page);
        const retryItem = activityItem(page, "来源更新失败");
        await expect(retryItem).toBeVisible();
        const immediateUpdateButton = page.locator(
            '[data-control="dashboard-activity-sync"]',
        );
        await expect(immediateUpdateButton).toBeVisible();
        await expect(immediateUpdateButton).toHaveText("立即更新");
        const immediateUpdateResponse = waitForManualSyncPost(page);
        await immediateUpdateButton.click();
        expect((await immediateUpdateResponse).status()).toBe(400);

        const noAudioPlayer = page.locator(
            '[data-surface="dashboard-recording-player"]',
        );
        const retryButton = retryItem.getByRole("button", {
            name: "重试",
            exact: true,
        });
        await expect(noAudioPlayer).toBeVisible();
        await expect(retryButton).toBeVisible();
        const detailPanel = page.locator('[data-panel="dashboard-detail"]');
        const activityPanel = page.locator('[data-panel="dashboard-activity"]');
        const [detailBox, playerBox, activityBox, retryButtonBox] =
            await Promise.all([
                detailPanel.boundingBox(),
                noAudioPlayer.boundingBox(),
                activityPanel.boundingBox(),
                retryButton.boundingBox(),
            ]);
        if (!detailBox || !playerBox || !activityBox || !retryButtonBox) {
            throw new Error(
                `Expected visible detail, no-audio player, Activity panel, and retry boxes; detail=${JSON.stringify(detailBox)}, player=${JSON.stringify(playerBox)}, activity=${JSON.stringify(activityBox)}, retry=${JSON.stringify(retryButtonBox)}`,
            );
        }
        const panelOverlapsPlayer =
            Math.min(
                activityBox.x + activityBox.width,
                playerBox.x + playerBox.width,
            ) > Math.max(activityBox.x, playerBox.x) &&
            Math.min(
                activityBox.y + activityBox.height,
                playerBox.y + playerBox.height,
            ) > Math.max(activityBox.y, playerBox.y);
        if (!panelOverlapsPlayer) {
            throw new Error(
                `Expected Activity overlay panel to overlap the no-audio player; activity=${JSON.stringify(activityBox)}, player=${JSON.stringify(playerBox)}`,
            );
        }
        const intersectionLeft = Math.max(detailBox.x, retryButtonBox.x);
        const intersectionTop = Math.max(detailBox.y, retryButtonBox.y);
        const intersectionRight = Math.min(
            detailBox.x + detailBox.width,
            retryButtonBox.x + retryButtonBox.width,
        );
        const intersectionBottom = Math.min(
            detailBox.y + detailBox.height,
            retryButtonBox.y + retryButtonBox.height,
        );
        if (
            !(
                intersectionRight > intersectionLeft &&
                intersectionBottom > intersectionTop
            )
        ) {
            throw new Error(
                `Expected Activity retry button to overlap the dashboard detail pane so pointer z-index stacking is verified; detail=${JSON.stringify(detailBox)}, retry=${JSON.stringify(retryButtonBox)}`,
            );
        }
        const retryResponse = waitForManualSyncPost(page);
        await retryButton.click({
            position: {
                x: (intersectionLeft + intersectionRight) / 2 - retryButtonBox.x,
                y: (intersectionTop + intersectionBottom) / 2 - retryButtonBox.y,
            },
        });
        expect((await retryResponse).status()).toBe(400);

        await seedWorkerState(userId, { lastError: "database is locked" });
        await openDashboard(page);
        const reconnectResponse = waitForManualSyncPost(page);
        await systemBanner(page, "db-locked")
            .getByRole("button", { name: "重试同步", exact: true })
            .click();
        expect((await reconnectResponse).status()).toBe(400);
        expect(manualSyncResponses).toHaveLength(4);
        for (const response of manualSyncResponses) {
            expect(response.request().postData()).toBeNull();
            expect(response.status()).toBe(400);
        }

        await giveActiveRecordingAudio();
        await openDashboard(page);
        await openActivity(page);
        const progressItem = activityItem(page, "E2E Activity progress");
        await expect(progressItem).toBeVisible();
        await progressItem
            .getByRole("button", { name: "查看", exact: true })
            .click();
        await expect(page.locator('[data-panel="dashboard-activity"]')).toHaveCount(0);
        await expect(
            page.getByRole("heading", { name: "E2E Activity progress" }),
        ).toBeVisible();

        await seedWorkerState(userId, { stale: true });
        await openDashboard(page);
        await openActivity(page);
        const settingsItem = activityItem(page, "本地转写服务未响应");
        await expect(settingsItem).toBeVisible();
        await settingsItem
            .getByRole("button", { name: "查看设置", exact: true })
            .click();
        await expect(page.getByRole("dialog", { name: "设置" })).toBeVisible();
        await expect(
            page.getByRole("button", { name: "数据源", exact: true }),
        ).toHaveAttribute("aria-current", "page");

        await seedWorkerState(userId, {
            lastError: "Worker runtime unavailable while starting source sync",
        });
        await openDashboard(page);
        await page.context().setOffline(true);
        await expect(systemBanner(page, "runtime-unavailable")).toBeVisible();
        await expect(systemBanner(page, "offline")).toBeVisible();
        await systemBanner(page, "runtime-unavailable")
            .getByRole("button", { name: "收起", exact: true })
            .click();
        await expect(systemBanner(page, "runtime-unavailable")).toHaveCount(0);
        await expect(systemBanner(page, "offline")).toBeVisible();
    } finally {
        page.off("response", captureManualSyncPost);
        await page.context().setOffline(false).catch(() => {});
        await clearActiveRecording();
        await restoreWorkerState(userId, workerState);
    }
});
