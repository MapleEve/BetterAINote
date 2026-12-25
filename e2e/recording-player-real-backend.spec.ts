import path from "node:path";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { createClient } from "@libsql/client";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { ensureSignedIn } from "./helpers/auth";

const E2E_ROOT = path.resolve(
    process.env.PLAYWRIGHT_E2E_ROOT ?? path.join(process.cwd(), "tmp/e2e"),
);
const E2E_STORAGE_DIR = process.env.PLAYWRIGHT_E2E_STORAGE_DIR
    ? path.resolve(process.cwd(), process.env.PLAYWRIGHT_E2E_STORAGE_DIR)
    : path.join(E2E_ROOT, "storage");
const RECORDING_ID = "e2e-recording-player-real-backend";
const RECORDING_PREFIX = "e2e-recording-player-real-%";
const AUDIO_STORAGE_PATH = "e2e/recording-player-real-backend.wav";
const PLAYWRIGHT_USER_EMAIL = "playwright-admin@example.com";

function resolveDatabasePath() {
    return process.env.DATABASE_PATH
        ? path.resolve(process.cwd(), process.env.DATABASE_PATH)
        : path.join(E2E_ROOT, "data", "betterainote-e2e.db");
}

function deriveSiblingDatabasePath(databasePath: string, suffix: string) {
    const parsed = path.parse(databasePath);
    return path.resolve(
        parsed.dir,
        `${parsed.name}-${suffix}${parsed.ext || ".db"}`,
    );
}

function databaseUrl(filePath: string) {
    return pathToFileURL(filePath).href;
}

const CORE_DB = resolveDatabasePath();
const LIBRARY_DB = deriveSiblingDatabasePath(CORE_DB, "library");

function assertE2EPath(filePath: string) {
    const resolved = path.resolve(filePath);
    if (resolved !== E2E_ROOT && !resolved.startsWith(`${E2E_ROOT}${path.sep}`)) {
        throw new Error(`Refusing to mutate non-E2E path: ${resolved}`);
    }
}

for (const filePath of [CORE_DB, LIBRARY_DB, E2E_STORAGE_DIR]) {
    assertE2EPath(filePath);
}

async function executeWithBusyRetry<T>(operation: () => Promise<T>): Promise<T> {
    let lastError: unknown;

    for (let attempt = 0; attempt < 8; attempt += 1) {
        try {
            return await operation();
        } catch (error) {
            lastError = error;
            if (
                !(error instanceof Error) ||
                !error.message.includes("SQLITE_BUSY") ||
                attempt === 7
            ) {
                throw error;
            }
            await new Promise((resolve) => setTimeout(resolve, 80 * (attempt + 1)));
        }
    }

    throw lastError;
}

function createWavFixture() {
    const sampleRate = 8_000;
    const durationSeconds = 12;
    const sampleCount = sampleRate * durationSeconds;
    const bytesPerSample = 2;
    const dataSize = sampleCount * bytesPerSample;
    const buffer = Buffer.alloc(44 + dataSize);

    buffer.write("RIFF", 0);
    buffer.writeUInt32LE(36 + dataSize, 4);
    buffer.write("WAVE", 8);
    buffer.write("fmt ", 12);
    buffer.writeUInt32LE(16, 16);
    buffer.writeUInt16LE(1, 20);
    buffer.writeUInt16LE(1, 22);
    buffer.writeUInt32LE(sampleRate, 24);
    buffer.writeUInt32LE(sampleRate * bytesPerSample, 28);
    buffer.writeUInt16LE(bytesPerSample, 32);
    buffer.writeUInt16LE(16, 34);
    buffer.write("data", 36);
    buffer.writeUInt32LE(dataSize, 40);

    for (let index = 0; index < sampleCount; index += 1) {
        const sample = Math.sin((index / sampleRate) * 440 * Math.PI * 2);
        buffer.writeInt16LE(Math.round(sample * 12_000), 44 + index * 2);
    }

    return buffer;
}

async function getPlaywrightUserId() {
    const client = createClient({ url: databaseUrl(CORE_DB) });
    try {
        const result = await client.execute({
            sql: "SELECT id FROM users WHERE email = ? LIMIT 1",
            args: [PLAYWRIGHT_USER_EMAIL],
        });
        const userId = result.rows[0]?.id;
        if (typeof userId !== "string") {
            throw new Error("Playwright user not found");
        }
        return userId;
    } finally {
        await client.close();
    }
}

async function cleanupRecordingPlayerSeed() {
    const library = createClient({ url: databaseUrl(LIBRARY_DB) });
    const audioPath = path.join(E2E_STORAGE_DIR, AUDIO_STORAGE_PATH);
    assertE2EPath(audioPath);

    try {
        await executeWithBusyRetry(() =>
            library.execute({
                sql: "DELETE FROM transcription_jobs WHERE recording_id LIKE ?",
                args: [RECORDING_PREFIX],
            }),
        );
        await executeWithBusyRetry(() =>
            library.execute({
                sql: "DELETE FROM recordings WHERE id LIKE ?",
                args: [RECORDING_PREFIX],
            }),
        );
    } finally {
        await library.close();
    }

    await rm(audioPath, { force: true });
}

async function seedRecordingPlayer(userId: string, recordingId = RECORDING_ID) {
    const library = createClient({ url: databaseUrl(LIBRARY_DB) });
    const audioPath = path.join(E2E_STORAGE_DIR, AUDIO_STORAGE_PATH);
    const now = Date.now();
    assertE2EPath(audioPath);

    try {
        await mkdir(path.dirname(audioPath), { recursive: true });
        await writeFile(audioPath, createWavFixture());
        await executeWithBusyRetry(() =>
            library.execute({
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
                    "ticnote",
                    `${recordingId}-source`,
                    "1",
                    "{}",
                    "e2e-recording-player-device",
                    "E2E recording player backend WAV",
                    12_000,
                    now - 12_000,
                    now,
                    createWavFixture().byteLength,
                    "e2e-recording-player-wav",
                    "local",
                    AUDIO_STORAGE_PATH,
                    now,
                    0,
                    0,
                    now,
                    now,
                ],
            }),
        );
    } finally {
        await library.close();
    }
}

function player(page: Page) {
    return page.locator('[data-panel="dashboard-recording-player-controls"]');
}

function seekControl(page: Page) {
    return page.locator('[data-control="dashboard-player-seek"]');
}

function seekThumb(page: Page) {
    return seekControl(page).getByRole("slider", { name: "播放进度" });
}

function volumeControl(page: Page) {
    return page.locator('[data-control="dashboard-player-volume-slider"]');
}

function volumeThumb(page: Page) {
    return volumeControl(page).getByRole("slider", { name: "音量" });
}

test.afterEach(async () => {
    await cleanupRecordingPlayerSeed();
});

test("recording player uses the isolated SQLite audio record through real browser controls", async ({
    page,
}) => {
    await ensureSignedIn(page);
    const userId = await getPlaywrightUserId();
    await cleanupRecordingPlayerSeed();
    await seedRecordingPlayer(userId);

    const audioResponsePromise = page.waitForResponse((response) => {
        const url = new URL(response.url());
        return (
            url.pathname === `/api/recordings/${RECORDING_ID}/audio` &&
            response.request().resourceType() === "media"
        );
    });
    await page.goto(`/dashboard?recording=${RECORDING_ID}`, {
        waitUntil: "domcontentloaded",
    });
    const audioResponse = await audioResponsePromise;

    expect(audioResponse.ok()).toBe(true);
    expect(audioResponse.headers()["content-type"]).toContain("audio/wav");
    await expect(
        page.locator('[data-shell="dashboard-workstation"][data-hydrated="true"]'),
    ).toBeVisible();
    // The streamed server copy can linger for a moment after hydration.
    await expect(player(page)).toHaveCount(1);
    await expect(player(page)).toBeVisible();

    const playPause = page.getByRole("button", { name: "播放", exact: true });
    await expect(playPause).toBeEnabled();
    await expect(seekThumb(page)).toHaveAttribute("aria-valuenow", "0");

    await playPause.click();
    await expect(player(page)).toHaveAttribute("data-state", "playing");
    await expect(
        page.getByRole("button", { name: "暂停", exact: true }),
    ).toBeVisible();

    await page.keyboard.press("Space");
    await expect(player(page)).not.toHaveAttribute("data-state", "playing");
    await expect(playPause).toBeVisible();

    const seekBox = await seekControl(page).boundingBox();
    if (!seekBox) {
        throw new Error("Playback seek control has no visible layout box");
    }
    // Browsers floor click coordinates, so aim at the whole pixel at or after 70%.
    const seekTargetX = Math.ceil(seekBox.x + seekBox.width * 0.7);
    await seekControl(page).click({
        position: { x: seekTargetX - seekBox.x, y: seekBox.height / 2 },
    });
    await expect
        .poll(async () => Number(await seekThumb(page).getAttribute("aria-valuenow")))
        .toBeGreaterThanOrEqual(65);

    await page.getByRole("button", { name: /^(音量 \d+)$/ }).click();
    await expect(volumeControl(page)).toBeVisible();
    await volumeThumb(page).focus();
    await page.keyboard.press("End");
    await expect(volumeThumb(page)).toHaveAttribute("aria-valuenow", "100");
    await expect(
        page.getByRole("button", { name: "静音切换", exact: true }),
    ).toHaveAttribute("aria-pressed", "false");

    const toggleMute = page.getByRole("button", {
        name: "静音切换",
        exact: true,
    });
    await toggleMute.click();
    await expect(toggleMute).toHaveAttribute("aria-pressed", "true");
    await expect(volumeThumb(page)).toHaveAttribute("aria-valuenow", "0");

    await toggleMute.click();
    await expect(toggleMute).toHaveAttribute("aria-pressed", "false");
    await expect(volumeThumb(page)).toHaveAttribute("aria-valuenow", "100");
});

test("Escape in the mobile volume popover keeps the detail sheet open", async ({
    page,
}) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await ensureSignedIn(page);
    const userId = await getPlaywrightUserId();
    await cleanupRecordingPlayerSeed();
    await seedRecordingPlayer(userId);

    await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
    await expect(page.locator('[data-hydrated="true"]')).toBeVisible();
    await page.locator(`[data-recording-id="${RECORDING_ID}"]`).click();
    const volumeButton = page.locator('[data-control="dashboard-player-volume"]');
    const popover = page.locator('[data-panel="dashboard-player-volume-popover"]');
    // The streamed server copy can linger for a moment after hydration.
    await expect(volumeButton).toHaveCount(1);
    await volumeButton.click();
    await expect(popover).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(popover).toHaveCount(0);
    await expect(volumeButton).toBeFocused();
    await expect(volumeButton).toBeInViewport();

    await page.keyboard.press("Escape");
    await expect(volumeButton).toBeHidden();
});

test("dashboard player follows the saved defaults and keeps its own changes local", async ({
    page,
}) => {
    await ensureSignedIn(page);
    const userId = await getPlaywrightUserId();
    await cleanupRecordingPlayerSeed();
    const secondId = `${RECORDING_ID}-second`;
    await seedRecordingPlayer(userId);
    await seedRecordingPlayer(userId, secondId);
    const reset = await page.request.put("/api/settings/playback", {
        data: { autoPlayNext: false, defaultPlaybackSpeed: 1.25, defaultVolume: 60 },
    });
    expect(reset.ok()).toBe(true);

    const settingsWrites: string[] = [];
    page.on("request", (request) => {
        if (
            request.method() === "PUT" &&
            new URL(request.url()).pathname === "/api/settings/playback"
        ) {
            settingsWrites.push(request.postData() ?? "");
        }
    });
    const volumeButton = page.locator('[data-control="dashboard-player-volume"]');
    const speedButton = page.locator('[data-control="dashboard-player-speed"]');
    const expectPlayer = async (volume: number, speed: number) => {
        await expect(volumeButton).toHaveAttribute("aria-label", `音量 ${volume}`);
        await expect(speedButton).toHaveText(`${Number.isInteger(speed) ? speed.toFixed(1) : speed}×`);
        await expect
            .poll(() =>
                page.locator("audio").evaluate((audio: HTMLAudioElement) => [
                    Math.round(audio.volume * 100),
                    audio.playbackRate,
                ]),
            )
            .toEqual([volume, speed]);
    };

    await page.goto(`/dashboard?recording=${RECORDING_ID}`, {
        waitUntil: "domcontentloaded",
    });
    await expect(page.locator("audio")).toHaveAttribute("src", new RegExp(`${RECORDING_ID}/audio`));
    await expectPlayer(60, 1.25);

    await speedButton.click();
    await volumeButton.click();
    await page
        .locator('[data-control="dashboard-player-volume-slider"]')
        .getByRole("slider")
        .press("ArrowDown");
    await expectPlayer(59, 1.5);
    const mute = page.locator('[data-control="dashboard-player-volume-mute"]');
    await mute.click();
    await expectPlayer(0, 1.5);
    await mute.click();
    await expectPlayer(59, 1.5);
    await page.keyboard.press("Escape");

    await page.locator(`[data-recording-id="${secondId}"]`).click();
    await expect(page.locator("audio")).toHaveAttribute("src", new RegExp(`${secondId}/audio`));
    await expectPlayer(59, 1.5);
    expect(settingsWrites).toEqual([]);

    await page.reload({ waitUntil: "domcontentloaded" });
    await expectPlayer(60, 1.25);

    await page.locator('[data-control="dashboard-settings"]').click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: /杂项/ }).click();
    const speedSelect = dialog.locator("#playback-speed");
    await speedSelect.focus();
    await speedSelect.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Escape");
    await expect(volumeButton).toHaveAttribute("aria-label", "音量 60");
    const saved = page.waitForResponse(
        (response) =>
            new URL(response.url()).pathname === "/api/settings/playback" &&
            response.request().method() === "PUT",
    );
    await dialog.locator("#playback-volume").getByRole("slider").press("ArrowUp");
    await saved;
    expect(settingsWrites).toEqual([JSON.stringify({ defaultVolume: 61 })]);
    // The new default applies as before; the shortcut adds nothing on top.
    await expect(volumeButton).toHaveAttribute("aria-label", "音量 61");
});
