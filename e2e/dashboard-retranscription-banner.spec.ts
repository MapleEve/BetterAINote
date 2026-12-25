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
const RETX_RECORDING_ID = "e2e-retx-recording";
const RETX_JOB_ID = "e2e-retx-job";
const RETX_TRANSCRIPT_ID = "e2e-retx-transcript";
const SOURCE_RACE_PREFIX = "e2e-source-report-race-";

type RetranscriptionSeedStatus = "processing" | "failed" | "succeeded" | null;

function databaseUrl(filePath: string) {
    return pathToFileURL(filePath).href;
}

function openDb(filePath: string) {
    const client = createClient({ url: databaseUrl(filePath) });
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
    const client = openDb(CORE_DB);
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

async function enablePrivateTranscriptionCapability(userId: string) {
    const now = Date.now();
    const core = openDb(CORE_DB);
    try {
        await core.execute({
            sql: `
                INSERT INTO user_settings (
                    id, user_id, private_transcription_base_url,
                    private_transcription_min_speakers,
                    private_transcription_max_speakers,
                    private_transcription_denoise_model,
                    private_transcription_no_repeat_ngram_size,
                    private_transcription_max_inflight_jobs,
                    created_at, updated_at
                ) VALUES (?, ?, ?, 0, 0, 'none', 0, 1, ?, ?)
                ON CONFLICT(user_id) DO UPDATE SET
                    private_transcription_base_url = excluded.private_transcription_base_url,
                    updated_at = excluded.updated_at
            `,
            args: [
                "e2e-retx-user-settings",
                userId,
                "https://transcribe.e2e.example",
                now,
                now,
            ],
        });
    } finally {
        await core.close();
    }
}

async function resetPrivateTranscriptionCapability(userId: string) {
    const now = Date.now();
    const core = openDb(CORE_DB);
    try {
        await core.execute({
            sql: `
                UPDATE user_settings
                SET private_transcription_base_url = NULL,
                    updated_at = ?
                WHERE user_id = ?
            `,
            args: [now, userId],
        });
    } finally {
        await core.close();
    }
}

async function cleanupRunningRetranscriptionSeed() {
    const library = openDb(LIBRARY_DB);
    const transcripts = openDb(TRANSCRIPTS_DB);
    try {
        await transcripts.execute({
            sql: "DELETE FROM source_artifacts WHERE recording_id = ?",
            args: [RETX_RECORDING_ID],
        });
        await transcripts.execute({
            sql: "DELETE FROM transcript_segments WHERE recording_id = ?",
            args: [RETX_RECORDING_ID],
        });
        await transcripts.execute({
            sql: "DELETE FROM transcriptions WHERE id = ? OR recording_id = ?",
            args: [RETX_TRANSCRIPT_ID, RETX_RECORDING_ID],
        });
        await library.execute({
            sql: "DELETE FROM transcription_jobs WHERE id = ? OR recording_id = ?",
            args: [RETX_JOB_ID, RETX_RECORDING_ID],
        });
        await library.execute({
            sql: "DELETE FROM recordings WHERE id = ?",
            args: [RETX_RECORDING_ID],
        });
    } finally {
        await library.close();
        await transcripts.close();
    }
}

async function seedRetranscriptionScenario(
    userId: string,
    options: {
        filename: string;
        hasAudio?: boolean;
        status?: RetranscriptionSeedStatus;
        remoteStatus?: string | null;
        lastError?: string | null;
        oldText?: string | null;
        durationMs?: number;
        sourceProvider?: string;
        startTimeMs?: number;
        sourceArtifacts?: {
            transcriptText: string;
            summaryMarkdown: string;
        };
        segments?: Array<{
            text: string;
            rawSpeakerLabel?: string | null;
            startMs?: number | null;
            endMs?: number | null;
            sortSeqMs: number;
        }>;
    },
) {
    const now = Date.now();
    const start = options.startTimeMs ?? now - 3_600_000;
    const duration = options.durationMs ?? 180_000;
    const storagePath =
        options.hasAudio === false ? "" : "e2e/retx-fixture.mp3";
    const library = openDb(LIBRARY_DB);
    const transcripts = openDb(TRANSCRIPTS_DB);

    try {
        await cleanupRunningRetranscriptionSeed();
        if (storagePath) {
            const fixturePath = path.join(E2E_STORAGE_DIR, storagePath);
            await mkdir(path.dirname(fixturePath), { recursive: true });
            await writeFile(fixturePath, Buffer.from("ID3"));
        }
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
                RETX_RECORDING_ID,
                userId,
                options.sourceProvider ?? "ticnote",
                "e2e-retx-source",
                "1",
                "{}",
                "e2e-device",
                options.filename,
                duration,
                start,
                start + duration,
                1024,
                "e2e",
                "local",
                storagePath,
                now,
                0,
                0,
                now,
                now,
            ],
        });
        if (options.status) {
            await library.execute({
                sql: `
                    INSERT OR REPLACE INTO transcription_jobs (
                        id, user_id, recording_id, status, force, provider, model,
                        provider_job_id, remote_status, attempts, last_error,
                        requested_at, started_at, completed_at, next_poll_at,
                        created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                `,
                args: [
                    RETX_JOB_ID,
                    userId,
                    RETX_RECORDING_ID,
                    options.status,
                    1,
                    "voice-transcribe",
                    "e2e",
                    options.status === "processing" ? "e2e-remote-job" : null,
                    options.remoteStatus ??
                        (options.status === "processing"
                            ? "transcribing"
                            : null),
                    1,
                    options.lastError ?? null,
                    now - 120_000,
                    now - 100_000,
                    options.status === "processing" ? null : now - 10_000,
                    options.status === "processing" ? now + 30_000 : null,
                    now - 120_000,
                    now,
                ],
            });
        }
        if (options.oldText !== null) {
            const text =
                options.oldText ??
                "Speaker 1: 旧的本地转写结果在重新转写期间仍然可读。";
            await transcripts.execute({
                sql: `
                    INSERT OR REPLACE INTO transcriptions (
                        id, recording_id, user_id, text, detected_language,
                        transcription_type, provider, model, provider_job_id,
                        speaker_map, provider_payload, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                `,
                args: [
                    RETX_TRANSCRIPT_ID,
                    RETX_RECORDING_ID,
                    userId,
                    text,
                    "zh",
                    "server",
                    "voice-transcribe",
                    "e2e",
                    "e2e-provider-job",
                    "{}",
                    "{}",
                    now - 60_000,
                ],
            });
            for (const [index, segment] of (options.segments ?? []).entries()) {
                await transcripts.execute({
                    sql: `
                        INSERT OR REPLACE INTO transcript_segments (
                            id, recording_id, user_id, transcription_id,
                            transcript_origin, provider_segment_id,
                            raw_speaker_label, start_ms, end_ms, sort_seq_ms,
                            text, content_hash, created_at, updated_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    `,
                    args: [
                        `${RETX_TRANSCRIPT_ID}:local:segment-${index}`,
                        RETX_RECORDING_ID,
                        userId,
                        RETX_TRANSCRIPT_ID,
                        "local",
                        `segment-${index}`,
                        segment.rawSpeakerLabel ?? null,
                        segment.startMs ?? null,
                        segment.endMs ?? null,
                        segment.sortSeqMs,
                        segment.text,
                        `${RETX_TRANSCRIPT_ID}:hash:${index}`,
                        now - 60_000,
                        now - 60_000,
                    ],
                });
            }
        }
        if (options.sourceArtifacts) {
            await transcripts.execute({
                sql: `
                    INSERT OR REPLACE INTO source_artifacts (
                        id, recording_id, user_id, provider, artifact_type, title,
                        text_content, markdown_content, payload, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                `,
                args: [
                    `${RETX_RECORDING_ID}-source-detail`,
                    RETX_RECORDING_ID,
                    userId,
                    options.sourceProvider ?? "ticnote",
                    "official-detail",
                    "来源详情",
                    null,
                    null,
                    JSON.stringify({
                        provider: options.sourceProvider ?? "ticnote",
                        title: options.filename,
                    }),
                    now - 50_000,
                    now - 40_000,
                ],
            });
            await transcripts.execute({
                sql: `
                    INSERT OR REPLACE INTO source_artifacts (
                        id, recording_id, user_id, provider, artifact_type, title,
                        text_content, markdown_content, payload, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                `,
                args: [
                    `${RETX_RECORDING_ID}-source-transcript`,
                    RETX_RECORDING_ID,
                    userId,
                    options.sourceProvider ?? "ticnote",
                    "official-transcript",
                    "来源逐字稿",
                    options.sourceArtifacts.transcriptText,
                    null,
                    JSON.stringify({
                        segments: [
                            {
                                speaker: "Speaker 1",
                                startMs: 0,
                                endMs: 1200,
                                text: options.sourceArtifacts.transcriptText,
                            },
                        ],
                    }),
                    now - 50_000,
                    now - 40_000,
                ],
            });
            await transcripts.execute({
                sql: `
                    INSERT OR REPLACE INTO source_artifacts (
                        id, recording_id, user_id, provider, artifact_type, title,
                        text_content, markdown_content, payload, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                `,
                args: [
                    `${RETX_RECORDING_ID}-source-summary`,
                    RETX_RECORDING_ID,
                    userId,
                    options.sourceProvider ?? "ticnote",
                    "official-summary",
                    "来源报告",
                    null,
                    options.sourceArtifacts.summaryMarkdown,
                    "{}",
                    now - 50_000,
                    now - 40_000,
                ],
            });
        }
    } finally {
        await library.close();
        await transcripts.close();
    }
}

async function seedSourceRaceRecordings(userId: string) {
    const library = openDb(LIBRARY_DB);
    const transcripts = openDb(TRANSCRIPTS_DB);
    const now = Date.now();
    try {
        await cleanupSourceRaceRecordings();
        for (const item of [
            {
                id: `${SOURCE_RACE_PREFIX}a`,
                title: "E2E source race A",
                transcriptText: "STALE_RACE_A_TRANSCRIPT",
                summaryMarkdown: "STALE_RACE_A_SUMMARY",
                start: now - 120_000,
            },
            {
                id: `${SOURCE_RACE_PREFIX}b`,
                title: "E2E source race B",
                transcriptText: "FRESH_RACE_B_TRANSCRIPT",
                summaryMarkdown: "FRESH_RACE_B_SUMMARY",
                start: now - 60_000,
            },
        ]) {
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
                    item.id,
                    userId,
                    "ticnote",
                    `${item.id}-src`,
                    "1",
                    "{}",
                    "e2e-device",
                    item.title,
                    60_000,
                    item.start,
                    item.start + 60_000,
                    0,
                    item.id,
                    "local",
                    "",
                    now,
                    0,
                    0,
                    now,
                    now,
                ],
            });
            await transcripts.execute({
                sql: `
                    INSERT OR REPLACE INTO source_artifacts (
                        id, recording_id, user_id, provider, artifact_type, title,
                        text_content, markdown_content, payload, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                `,
                args: [
                    `${item.id}-source-detail`,
                    item.id,
                    userId,
                    "ticnote",
                    "official-detail",
                    "来源详情",
                    null,
                    null,
                    JSON.stringify({ language: "zh-CN" }),
                    now - 50_000,
                    now - 40_000,
                ],
            });
            await transcripts.execute({
                sql: `
                    INSERT OR REPLACE INTO source_artifacts (
                        id, recording_id, user_id, provider, artifact_type, title,
                        text_content, markdown_content, payload, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                `,
                args: [
                    `${item.id}-source-transcript`,
                    item.id,
                    userId,
                    "ticnote",
                    "official-transcript",
                    "来源逐字稿",
                    item.transcriptText,
                    null,
                    JSON.stringify({
                        language: "zh-CN",
                        segments: [
                            {
                                speaker: "Speaker 1",
                                startMs: 0,
                                endMs: 1_000,
                                text: item.transcriptText,
                            },
                        ],
                    }),
                    now - 50_000,
                    now - 40_000,
                ],
            });
            await transcripts.execute({
                sql: `
                    INSERT OR REPLACE INTO source_artifacts (
                        id, recording_id, user_id, provider, artifact_type, title,
                        text_content, markdown_content, payload, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                `,
                args: [
                    `${item.id}-source-summary`,
                    item.id,
                    userId,
                    "ticnote",
                    "official-summary",
                    "来源报告",
                    null,
                    item.summaryMarkdown,
                    "{}",
                    now - 50_000,
                    now - 40_000,
                ],
            });
        }
    } finally {
        await library.close();
        await transcripts.close();
    }
}

async function cleanupSourceRaceRecordings() {
    const library = openDb(LIBRARY_DB);
    const transcripts = openDb(TRANSCRIPTS_DB);
    try {
        await transcripts.execute({
            sql: "DELETE FROM source_artifacts WHERE recording_id LIKE ?",
            args: [`${SOURCE_RACE_PREFIX}%`],
        });
        await library.execute({
            sql: "DELETE FROM recordings WHERE id LIKE ?",
            args: [`${SOURCE_RACE_PREFIX}%`],
        });
    } finally {
        await library.close();
        await transcripts.close();
    }
}

async function installToggleableClipboardCapture(page: Page) {
    await page.addInitScript(() => {
        const copiedTexts: string[] = [];
        Object.defineProperty(window, "__betterainoteCopiedTexts", {
            value: copiedTexts,
            configurable: true,
        });
        Object.defineProperty(window, "__betterainoteRejectClipboardWrites", {
            value: true,
            writable: true,
            configurable: true,
        });
        Object.defineProperty(navigator, "clipboard", {
            configurable: true,
            value: {
                writeText: async (text: string) => {
                    if (
                        (
                            window as unknown as {
                                __betterainoteRejectClipboardWrites: boolean;
                            }
                        ).__betterainoteRejectClipboardWrites
                    ) {
                        throw new Error("Clipboard write rejected by E2E");
                    }
                    copiedTexts.push(String(text));
                },
            },
        });
        Object.defineProperty(document, "execCommand", {
            value: () => false,
            configurable: true,
        });
    });
}

async function readCopiedTexts(page: Page) {
    return page.evaluate(
        () =>
            (
                window as unknown as {
                    __betterainoteCopiedTexts: string[];
                }
            ).__betterainoteCopiedTexts,
    );
}

async function setClipboardRejectWrites(page: Page, shouldReject: boolean) {
    await page.evaluate((nextValue) => {
        (
            window as unknown as {
                __betterainoteRejectClipboardWrites: boolean;
            }
        ).__betterainoteRejectClipboardWrites = nextValue;
    }, shouldReject);
}

function selectedRecordingTitle(page: Page, title: string | RegExp) {
    return page
        .locator('[data-panel="dashboard-detail-header"]')
        .getByRole("heading", { name: title });
}

function dashboardRetranscriptionBanner(page: Page, state?: string) {
    const selector = '[data-panel="dashboard-retranscription"]';
    return page.locator(
        state ? `${selector}[data-retx-state="${state}"]` : selector,
    );
}

function retranscribeButton(page: Page) {
    return page.locator('[data-control="retranscribe-recording"]');
}

function retranscriptionConfirmDialog(page: Page) {
    return page.getByRole("dialog", { name: "重新转写这条录音？" });
}

function transcriptionRegion(page: Page) {
    return page.locator('[data-panel="dashboard-transcript-shell"]');
}

function transcriptTabPanel(page: Page) {
    return page.getByRole("tabpanel", { name: "转写", exact: true });
}

function speakersTabPanel(page: Page) {
    return page.getByRole("tabpanel", { name: "说话人", exact: true });
}

function sourceTabPanel(page: Page) {
    return page.getByRole("tabpanel", { name: "来源详情", exact: true });
}

function dashboardTranscriptTab(page: Page) {
    return page.getByRole("tab", { name: "转写", exact: true });
}

function dashboardSourceTab(page: Page) {
    return page.getByRole("tab", { name: "来源详情", exact: true });
}

function localCopyButton(page: Page) {
    return page.locator('[data-control="copy-local-transcript"]');
}

function sourceTranscriptCopyAction(page: Page) {
    return page.getByTestId("source-report-copy-source-transcript");
}

function sourceReportCopyAction(page: Page) {
    return page.getByTestId("source-report-copy-source-report");
}

async function gotoHydratedDashboard(page: Page) {
    await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
    await expect(
        page.locator(
            '[data-surface="dashboard-workstation"][data-hydrated="true"]',
        ),
    ).toBeVisible();
}

async function dispatchSystemBanner(
    page: Page,
    detail: { id?: string; state: string | null },
) {
    await page.evaluate((payload) => {
        window.dispatchEvent(
            new CustomEvent("betterainote:system-banner", { detail: payload }),
        );
    }, detail);
}

test("dashboard keeps the old transcript visible while retranscription is running", async ({
    page,
}) => {
    let userId: string | null = null;
    try {
        await ensureSignedIn(page);
        userId = await getPlaywrightUserId();
        await enablePrivateTranscriptionCapability(userId);
        await seedRetranscriptionScenario(userId, {
            filename: "E2E retranscription running",
            status: "processing",
        });

        await gotoHydratedDashboard(page);
        await page
            .getByRole("button", { name: /E2E retranscription running/ })
            .click();
        await expect(
            selectedRecordingTitle(page, /E2E retranscription running/),
        ).toBeVisible();
        const banner = dashboardRetranscriptionBanner(page, "running");
        await expect(banner).toContainText("正在重新转写");
        await expect(banner).toContainText("当前结果仍可阅读");
        await expect(
            page.getByText("旧的本地转写结果在重新转写期间仍然可读。"),
        ).toBeVisible();
    } finally {
        await cleanupRunningRetranscriptionSeed();
        if (userId) {
            await resetPrivateTranscriptionCapability(userId);
        }
    }
});

test("dashboard queues initial private transcription from the empty transcript state", async ({
    page,
}) => {
    let userId: string | null = null;
    try {
        await ensureSignedIn(page);
        userId = await getPlaywrightUserId();
        await enablePrivateTranscriptionCapability(userId);
        await seedRetranscriptionScenario(userId, {
            filename: "E2E initial transcription empty",
            status: null,
            oldText: null,
        });

        await gotoHydratedDashboard(page);
        await page
            .getByRole("button", { name: /E2E initial transcription empty/ })
            .click();
        await expect(
            selectedRecordingTitle(page, /E2E initial transcription empty/),
        ).toBeVisible();
        await expect(transcriptTabPanel(page)).toContainText("还没有逐字稿");

        const queueResponse = page.waitForResponse(
            (response) =>
                response
                    .url()
                    .includes(`/api/recordings/${RETX_RECORDING_ID}/transcribe`) &&
                response.request().method() === "POST",
        );
        await retranscribeButton(page).click();
        const dialog = retranscriptionConfirmDialog(page);
        await expect(dialog).toBeVisible();
        await dialog
            .getByRole("button", { name: "确认重新转写", exact: true })
            .click();
        expect((await queueResponse).status()).toBe(202);
        await expect(
            dashboardRetranscriptionBanner(page, "queued"),
        ).toContainText("转写任务已加入队列");
    } finally {
        await cleanupRunningRetranscriptionSeed();
        if (userId) {
            await resetPrivateTranscriptionCapability(userId);
        }
    }
});

test("dashboard retries retranscription through the visible confirmation flow", async ({
    page,
}) => {
    let userId: string | null = null;
    let retryPosts = 0;

    page.on("request", (request) => {
        if (
            request.method() === "POST" &&
            new URL(request.url()).pathname ===
                `/api/recordings/${RETX_RECORDING_ID}/transcribe`
        ) {
            retryPosts += 1;
        }
    });

    try {
        await ensureSignedIn(page);
        userId = await getPlaywrightUserId();
        await enablePrivateTranscriptionCapability(userId);
        await seedRetranscriptionScenario(userId, {
            filename: "E2E retranscription failed",
            status: "failed",
            lastError: "E2E transcription failed safely",
        });

        await gotoHydratedDashboard(page);
        await page
            .getByRole("button", { name: /E2E retranscription failed/ })
            .click();
        await expect(
            selectedRecordingTitle(page, /E2E retranscription failed/),
        ).toBeVisible();
        const failedBanner = dashboardRetranscriptionBanner(page, "failed");
        await expect(failedBanner).toContainText("本次重新转写失败");
        await expect(failedBanner).toContainText("原稿未被覆盖。");
        await expect(failedBanner).not.toContainText(
            "E2E transcription failed safely",
        );

        await retranscribeButton(page).click();
        const confirmDialog = retranscriptionConfirmDialog(page);
        await expect(confirmDialog).toBeVisible();
        await expect(confirmDialog.getByRole("listitem")).toHaveText([
            "已保存的说话人命名会保留；新结果的编号可能不同，请核对",
            "开启自动重命名时，标题也会换新，包括手动改过的",
            "来源的录音和逐字稿不变；开启标题回写时会写回新标题",
        ]);
        await expect(
            confirmDialog.getByRole("button", { name: "取消" }),
        ).toBeFocused();
        await confirmDialog.getByRole("button", { name: "取消" }).click();
        await expect(confirmDialog).not.toBeVisible();
        await expect(retranscribeButton(page)).toBeFocused();
        expect(retryPosts).toBe(0);

        await retranscribeButton(page).click();
        const escapeDialog = retranscriptionConfirmDialog(page);
        await expect(escapeDialog).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(escapeDialog).not.toBeVisible();
        await expect(retranscribeButton(page)).toBeFocused();
        expect(retryPosts).toBe(0);

        await retranscribeButton(page).click();
        const backdropDialog = retranscriptionConfirmDialog(page);
        await expect(backdropDialog).toBeVisible();
        await expect(async () => {
            await page.mouse.click(8, 8);
            await expect(backdropDialog).not.toBeVisible({ timeout: 1000 });
        }).toPass({ timeout: 10_000 });
        await expect(retranscribeButton(page)).toBeFocused();
        expect(retryPosts).toBe(0);

        const retryResponse = page.waitForResponse(
            (response) =>
                response
                    .url()
                    .includes(`/api/recordings/${RETX_RECORDING_ID}/transcribe`) &&
                response.request().method() === "POST",
        );
        await retranscribeButton(page).click();
        const submitDialog = retranscriptionConfirmDialog(page);
        await expect(submitDialog).toBeVisible();
        await submitDialog
            .getByRole("button", { name: "确认重新转写", exact: true })
            .click();
        expect((await retryResponse).ok()).toBe(true);
        expect(retryPosts).toBe(1);
        await expect(
            dashboardRetranscriptionBanner(page, "queued"),
        ).toContainText("转写任务已加入队列");
    } finally {
        await cleanupRunningRetranscriptionSeed();
        if (userId) {
            await resetPrivateTranscriptionCapability(userId);
        }
    }
});

test("dashboard shows and dismisses completed retranscription state", async ({
    page,
}) => {
    let userId: string | null = null;
    try {
        await ensureSignedIn(page);
        userId = await getPlaywrightUserId();
        await enablePrivateTranscriptionCapability(userId);
        await seedRetranscriptionScenario(userId, {
            filename: "E2E retranscription completed",
            status: "succeeded",
        });

        await gotoHydratedDashboard(page);
        await page
            .getByRole("button", { name: /E2E retranscription completed/ })
            .click();
        await expect(
            selectedRecordingTitle(page, /E2E retranscription completed/),
        ).toBeVisible();

        const completedBanner = dashboardRetranscriptionBanner(
            page,
            "completed",
        );
        await expect(completedBanner).toContainText("转写完成");
        await expect(completedBanner).toContainText("逐字稿已生成。");
        await expect(retranscribeButton(page)).toHaveAttribute(
            "data-retx-state",
            "completed",
        );

        await completedBanner.getByRole("button", { name: "收起" }).click();
        await expect(
            dashboardRetranscriptionBanner(page, "completed"),
        ).not.toBeVisible();
        await expect(retranscribeButton(page)).toHaveAttribute(
            "data-retx-state",
            "idle",
        );
    } finally {
        await cleanupRunningRetranscriptionSeed();
        if (userId) {
            await resetPrivateTranscriptionCapability(userId);
        }
    }
});

test("dashboard exposes unavailable retranscription state for sources without local audio", async ({
    page,
}) => {
    let userId: string | null = null;
    try {
        await ensureSignedIn(page);
        userId = await getPlaywrightUserId();
        await enablePrivateTranscriptionCapability(userId);
        await seedRetranscriptionScenario(userId, {
            filename: "E2E retranscription no local audio",
            hasAudio: false,
        });

        await gotoHydratedDashboard(page);
        await page
            .getByRole("button", {
                name: /E2E retranscription no local audio/,
            })
            .click();
        await expect(
            selectedRecordingTitle(page, /E2E retranscription no local audio/),
        ).toBeVisible();

        await expect(dashboardRetranscriptionBanner(page)).toHaveCount(0);
        const disabledHint = transcriptionRegion(page).getByText(
            "当前来源不支持私有重转写",
            { exact: true },
        );
        await expect(disabledHint).toBeVisible();
        await expect(retranscribeButton(page)).toHaveAttribute(
            "data-retx-state",
            "unavailable",
        );
        await expect(retranscribeButton(page)).toHaveAttribute(
            "title",
            "当前来源不支持私有重转写",
        );
        await expect(retranscribeButton(page)).toBeDisabled();
        await expect(page.getByRole("dialog")).not.toBeVisible();
    } finally {
        await cleanupRunningRetranscriptionSeed();
        if (userId) {
            await resetPrivateTranscriptionCapability(userId);
        }
    }
});

test("dashboard keeps retranscription visible while system banners are stacked", async ({
    page,
}) => {
    let userId: string | null = null;
    try {
        await page.setViewportSize({ width: 1440, height: 980 });
        await ensureSignedIn(page);
        userId = await getPlaywrightUserId();
        await enablePrivateTranscriptionCapability(userId);
        await seedRetranscriptionScenario(userId, {
            filename: "E2E retx system stack",
            status: "processing",
        });

        await gotoHydratedDashboard(page);
        await page
            .getByRole("button", { name: /E2E retx system stack/ })
            .click();
        await expect(
            selectedRecordingTitle(page, /E2E retx system stack/),
        ).toBeVisible();
        await dashboardTranscriptTab(page).click();

        await dispatchSystemBanner(page, {
            id: "retx-stack-db-locked",
            state: "db-locked",
        });
        await dispatchSystemBanner(page, {
            id: "retx-stack-offline",
            state: "offline",
        });

        const systemBanners = page.locator('[data-control="system-banner"]');
        await expect(systemBanners).toHaveCount(2);
        await expect(systemBanners.nth(0)).toHaveAttribute(
            "data-state",
            "db-locked",
        );
        await expect(systemBanners.nth(1)).toHaveAttribute(
            "data-state",
            "offline",
        );

        const retxBanner = dashboardRetranscriptionBanner(page, "running");
        await expect(retxBanner).toBeVisible();
        await expect(retxBanner).toContainText("正在重新转写");

        const [systemBoxes, retxBox] = await Promise.all([
            systemBanners.evaluateAll((elements) =>
                elements.map((element) => element.getBoundingClientRect()),
            ),
            retxBanner.boundingBox(),
        ]);
        expect(retxBox).not.toBeNull();
        const systemBottom = Math.max(...systemBoxes.map((rect) => rect.bottom));
        expect(systemBottom).toBeLessThan(retxBox?.y ?? 0);
    } finally {
        await dispatchSystemBanner(page, { state: null });
        await cleanupRunningRetranscriptionSeed();
        if (userId) {
            await resetPrivateTranscriptionCapability(userId);
        }
    }
});

test("dashboard local transcript renders backend segment timestamps", async ({
    page,
}) => {
    try {
        await ensureSignedIn(page);
        const userId = await getPlaywrightUserId();
        const displayResponse = await putJsonWithRetry(
            page,
            "/api/settings/display",
            {
                dateTimeFormat: "relative",
                itemsPerPage: 50,
                recordingListSortOrder: "newest",
                theme: "dark",
                uiLanguage: "zh-CN",
            },
        );
        expect(displayResponse.ok()).toBe(true);

        const segments = [
            {
                text: "第一段带真实时间戳的本地转写内容。",
                rawSpeakerLabel: "志远 · CEO",
                startMs: 12_000,
                endMs: 108_000,
                sortSeqMs: 12_000,
            },
            {
                text: "第二段用于确认说话人与起止时间按顺序渲染。",
                rawSpeakerLabel: "文丽 · PM",
                startMs: 110_000,
                endMs: 154_000,
                sortSeqMs: 110_000,
            },
        ];

        await seedRetranscriptionScenario(userId, {
            filename: "E2E segment timestamps recording",
            status: null,
            startTimeMs: Date.now() + 120_000,
            oldText: segments
                .map((segment) => `${segment.rawSpeakerLabel}: ${segment.text}`)
                .join("\n"),
            segments,
        });

        await gotoHydratedDashboard(page);
        await page
            .getByRole("button", { name: /E2E segment timestamps recording/ })
            .click();
        await expect(
            selectedRecordingTitle(page, /E2E segment timestamps recording/),
        ).toBeVisible();
        await dashboardTranscriptTab(page).click();

        const turns = transcriptTabPanel(page).locator(
            '[data-slot="transcript-turn"]',
        );
        await expect(turns).toHaveCount(2);
        await expect(turns.nth(0)).toContainText("志远 · CEO");
        await expect(turns.nth(0)).toContainText("00:12");
        await expect(turns.nth(0)).toContainText(
            "第一段带真实时间戳的本地转写内容。",
        );
        await expect(turns.nth(1)).toContainText("文丽 · PM");
        await expect(turns.nth(1)).toContainText("01:50");
        await expect(turns.nth(1)).toContainText(
            "第二段用于确认说话人与起止时间按顺序渲染。",
        );
    } finally {
        await cleanupRunningRetranscriptionSeed();
    }
});

test("dashboard transcription panel copies text and switches speaker/source tabs", async ({
    page,
}) => {
    let copiedText = "";
    await page.exposeFunction(
        "__captureBetterAiNoteClipboardText",
        (text: string) => {
            copiedText = text;
        },
    );
    await page.addInitScript(() => {
        Object.defineProperty(navigator, "clipboard", {
            configurable: true,
            value: {
                writeText: async (text: string) => {
                    await (
                        window as Window & {
                            __captureBetterAiNoteClipboardText: (
                                text: string,
                            ) => Promise<void>;
                        }
                    ).__captureBetterAiNoteClipboardText(text);
                },
            },
        });
    });

    try {
        await ensureSignedIn(page);
        const userId = await getPlaywrightUserId();
        await seedRetranscriptionScenario(userId, {
            filename: "E2E transcript tabs and copy",
            status: null,
            oldText: "Speaker 1: 复制这段转录。\nSpeaker 2: 切换标签也要稳定。",
            sourceArtifacts: {
                transcriptText: "来源原始转录。",
                summaryMarkdown: "来源原始报告。",
            },
        });

        await gotoHydratedDashboard(page);
        await page
            .getByRole("button", { name: /E2E transcript tabs and copy/ })
            .click();

        const transcriptPane = transcriptTabPanel(page);
        const speakersPane = speakersTabPanel(page);
        const sourceReportPane = sourceTabPanel(page);
        await expect(transcriptionRegion(page)).toHaveCount(1);
        await expect(dashboardRetranscriptionBanner(page)).toHaveCount(0);
        await expect(transcriptPane).toBeVisible();
        await expect(speakersPane).toBeHidden();
        await expect(sourceReportPane).toBeHidden();
        await expect(page.getByText("复制这段转录")).toBeVisible();
        await expect(localCopyButton(page)).toBeEnabled();
        await expect(sourceTranscriptCopyAction(page)).toBeHidden();
        await expect(sourceReportCopyAction(page)).toBeHidden();

        await localCopyButton(page).click();
        await expect(localCopyButton(page)).toHaveText("已复制");
        await expect.poll(() => copiedText).toContain("切换标签也要稳定");

        await page.getByRole("tab", { name: "说话人" }).click();
        await expect(transcriptPane).toBeHidden();
        await expect(speakersPane).toBeVisible();
        await expect(sourceReportPane).toBeHidden();
        await expect(
            speakersPane.getByText(
                /(\d+ 位说话人|当前转录还没有可映射的说话人标签)/,
            ),
        ).toBeVisible({ timeout: 25_000 });
        await expect(localCopyButton(page)).toBeHidden();
        await expect(sourceTranscriptCopyAction(page)).toBeHidden();
        await expect(sourceReportCopyAction(page)).toBeHidden();
        await expect(retranscribeButton(page)).toBeVisible();

        await dashboardSourceTab(page).click();
        await expect(transcriptPane).toBeHidden();
        await expect(speakersPane).toBeHidden();
        await expect(sourceReportPane).toBeVisible();
        await expect(
            sourceReportPane.getByRole("heading", { level: 4 }).first(),
        ).toHaveText("来源转写");
        await expect(sourceReportPane).toContainText("来源原始转录");
        await expect(localCopyButton(page)).toBeHidden();
        await expect(sourceTranscriptCopyAction(page)).toBeEnabled();
        await expect(sourceReportCopyAction(page)).toBeEnabled();
        await expect(retranscribeButton(page)).toBeVisible();

        await sourceTranscriptCopyAction(page).click();
        await expect(sourceTranscriptCopyAction(page)).toHaveText("已复制");
        await expect.poll(() => copiedText).toContain("来源原始转录");
        await expect.poll(() => copiedText).toContain("0:00 - 0:01 · Speaker 1");

        await sourceReportCopyAction(page).click();
        await expect(sourceReportCopyAction(page)).toHaveText("已复制");
        await expect.poll(() => copiedText).toContain("来源原始报告");
    } finally {
        await cleanupRunningRetranscriptionSeed();
    }
});

test("dashboard transcription copy actions recover after clipboard write rejection", async ({
    page,
}) => {
    await installToggleableClipboardCapture(page);

    try {
        await ensureSignedIn(page);
        const userId = await getPlaywrightUserId();
        await seedRetranscriptionScenario(userId, {
            filename: "E2E dashboard clipboard rejection",
            status: null,
            oldText: "Speaker 1: 仪表盘复制失败后必须可以恢复。",
            sourceArtifacts: {
                transcriptText: "来源恢复转录。",
                summaryMarkdown: "来源恢复报告。",
            },
        });

        await gotoHydratedDashboard(page);
        await page
            .getByRole("button", {
                name: /E2E dashboard clipboard rejection/,
            })
            .click();

        await expect(page.getByText("复制失败后必须可以恢复")).toBeVisible();

        const localCopy = localCopyButton(page);
        await localCopy.click();
        await expect(localCopy).toHaveText("复制失败");
        await expect(
            page.getByText("复制转录失败，请检查浏览器剪贴板权限。"),
        ).toBeVisible();
        await expect(localCopy).toBeEnabled();
        await expect(localCopy).toContainText("复制转录", {
            timeout: 2500,
        });
        expect(await readCopiedTexts(page)).toEqual([]);

        await dashboardSourceTab(page).click();
        await expect(sourceTabPanel(page)).toContainText("摘要状态");
        await expect(sourceTabPanel(page)).toContainText("来源信息");

        const sourceTranscriptButton = sourceTranscriptCopyAction(page);
        await sourceTranscriptButton.click();
        await expect(sourceTranscriptButton).toHaveText("复制失败");
        await expect(
            page.getByText("复制失败，请检查浏览器剪贴板权限。"),
        ).toBeVisible();
        await expect(sourceTranscriptButton).toBeEnabled();
        await expect(sourceTranscriptButton).toContainText("复制原始转录", {
            timeout: 2500,
        });
        expect(await readCopiedTexts(page)).toEqual([]);

        await setClipboardRejectWrites(page, false);
        await sourceReportCopyAction(page).click();
        await expect(sourceReportCopyAction(page)).toHaveText("已复制");
        await expect
            .poll(async () => (await readCopiedTexts(page)).at(-1) ?? "")
            .toContain("来源恢复报告");
    } finally {
        await cleanupRunningRetranscriptionSeed();
    }
});

test("dashboard source report ignores stale auto-load responses after recording changes", async ({
    page,
}) => {
    const firstReportPath = `/api/recordings/${SOURCE_RACE_PREFIX}a/source-report`;
    let releaseFirstRequest: (() => void) | null = null;
    const firstRequestGate = new Promise<void>((resolve) => {
        releaseFirstRequest = resolve;
    });
    let markFirstRequestIntercepted: (() => void) | null = null;
    const firstRequestIntercepted = new Promise<void>((resolve) => {
        markFirstRequestIntercepted = resolve;
    });

    await page.route(`**${firstReportPath}`, async (route) => {
        markFirstRequestIntercepted?.();
        await firstRequestGate;
        await route.continue().catch(() => {});
    });

    try {
        await ensureSignedIn(page);
        const userId = await getPlaywrightUserId();
        await seedSourceRaceRecordings(userId);

        await gotoHydratedDashboard(page);
        await page.getByRole("button", { name: /E2E source race A/ }).click();
        const firstRequestSettled = new Promise<void>((resolve) => {
            const matches = (url: string) =>
                new URL(url).pathname === firstReportPath;
            const onResponse = (response: { url: () => string }) => {
                if (matches(response.url())) {
                    cleanup();
                    resolve();
                }
            };
            const onFailed = (request: { url: () => string }) => {
                if (matches(request.url())) {
                    cleanup();
                    resolve();
                }
            };
            const cleanup = () => {
                page.off("response", onResponse);
                page.off("requestfailed", onFailed);
            };
            page.on("response", onResponse);
            page.on("requestfailed", onFailed);
        });
        await dashboardSourceTab(page).click();
        await firstRequestIntercepted;

        await page.getByRole("button", { name: /E2E source race B/ }).click();
        await expect(sourceTabPanel(page)).toContainText(
            "FRESH_RACE_B_TRANSCRIPT",
        );

        releaseFirstRequest?.();
        await firstRequestSettled;

        await expect(sourceTabPanel(page)).toContainText(
            "FRESH_RACE_B_TRANSCRIPT",
        );
        await expect(sourceTabPanel(page)).not.toContainText(
            "STALE_RACE_A_TRANSCRIPT",
        );
    } finally {
        releaseFirstRequest?.();
        await cleanupSourceRaceRecordings();
    }
});
