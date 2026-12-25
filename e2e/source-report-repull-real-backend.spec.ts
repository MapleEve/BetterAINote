import { createCipheriv, randomBytes } from "node:crypto";
import {
    createServer,
    type IncomingMessage,
    type ServerResponse,
} from "node:http";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createClient } from "@libsql/client";
import { expect, type Page, test } from "@playwright/test";
import { ensureSignedIn } from "./helpers/auth";

// Re-pull source runs against the real backend; the only fake is a local
// Plaud-protocol upstream reached through the saved connection base URL.

const E2E_DATA_DIR = path.resolve(process.cwd(), "tmp/e2e/data");
const SOURCE_PREFIX = "e2e-repull-plaud-";
const TARGET_SOURCE_ID = `${SOURCE_PREFIX}target`;
const OTHER_SOURCE_ID = `${SOURCE_PREFIX}other`;
const E2E_ENCRYPTION_KEY =
    "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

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

function assertE2EPath(filePath: string) {
    const e2eRoot = path.resolve(
        process.env.PLAYWRIGHT_E2E_ROOT ?? path.join(process.cwd(), "tmp/e2e"),
    );
    const resolved = path.resolve(filePath);
    if (resolved !== e2eRoot && !resolved.startsWith(`${e2eRoot}${path.sep}`)) {
        throw new Error(`Refusing to touch non-E2E path: ${resolved}`);
    }
}

function databaseUrl(filePath: string) {
    assertE2EPath(filePath);
    return pathToFileURL(filePath).href;
}

const CORE_DB = resolveDatabasePath();
const LIBRARY_DB = deriveSiblingDatabasePath(CORE_DB, "library");
const TRANSCRIPTS_DB = deriveSiblingDatabasePath(CORE_DB, "transcripts");
const SEARCH_DB = deriveSiblingDatabasePath(CORE_DB, "search");

function encryptWithE2EKey(plaintext: string) {
    const iv = randomBytes(16);
    const cipher = createCipheriv(
        "aes-256-gcm",
        Buffer.from(process.env.ENCRYPTION_KEY || E2E_ENCRYPTION_KEY, "hex"),
        iv,
    );
    const encrypted = Buffer.concat([
        cipher.update(plaintext, "utf8"),
        cipher.final(),
    ]);
    return [
        iv.toString("hex"),
        cipher.getAuthTag().toString("hex"),
        encrypted.toString("hex"),
    ].join(":");
}

async function withRetry<T>(operation: () => Promise<T>, attempts = 8) {
    let lastError: unknown;
    for (let attempt = 0; attempt < attempts; attempt += 1) {
        try {
            return await operation();
        } catch (error) {
            lastError = error;
            if (
                !(error instanceof Error) ||
                !/SQLITE_BUSY|database is locked/i.test(error.message)
            ) {
                throw error;
            }
            await new Promise((resolve) =>
                setTimeout(resolve, 80 * (attempt + 1)),
            );
        }
    }
    throw lastError;
}

async function sql(
    databasePath: string,
    statement: string,
    args: Array<string | number | null> = [],
) {
    const client = createClient({ url: databaseUrl(databasePath) });
    try {
        return await withRetry(() => client.execute({ sql: statement, args }));
    } finally {
        client.close();
    }
}

async function getPlaywrightUserId() {
    const result = await sql(
        CORE_DB,
        "SELECT id FROM users WHERE email = ? LIMIT 1",
        ["playwright-admin@example.com"],
    );
    const id = result.rows[0]?.id;
    if (typeof id !== "string") {
        throw new Error("Playwright user not found");
    }
    return id;
}

async function seedPlaudConnection(userId: string, baseUrl: string) {
    const now = Date.now();
    await sql(
        CORE_DB,
        `INSERT INTO source_connections (
            id, user_id, provider, enabled, auth_mode, base_url,
            config, secret_config, last_sync, created_at, updated_at
        ) VALUES (?, ?, 'plaud', 1, 'bearer', ?, ?, ?, NULL, ?, ?)
        ON CONFLICT(user_id, provider) DO UPDATE SET
            enabled = 1, auth_mode = 'bearer', base_url = excluded.base_url,
            config = excluded.config, secret_config = excluded.secret_config,
            last_sync = NULL, updated_at = excluded.updated_at`,
        [
            "e2e-repull-plaud-connection",
            userId,
            baseUrl,
            JSON.stringify({
                server: "custom",
                customApiBase: baseUrl,
                syncTitleToSource: false,
            }),
            encryptWithE2EKey(
                JSON.stringify({ bearerToken: "e2e-repull-plaud-token" }),
            ),
            now,
            now,
        ],
    );
}

async function setConnectionEnabled(userId: string, enabled: boolean) {
    await sql(
        CORE_DB,
        "UPDATE source_connections SET enabled = ? WHERE user_id = ? AND provider = 'plaud'",
        [enabled ? 1 : 0, userId],
    );
}

async function readConnectionLastSync(userId: string) {
    const result = await sql(
        CORE_DB,
        "SELECT last_sync FROM source_connections WHERE user_id = ? AND provider = 'plaud'",
        [userId],
    );
    return result.rows[0]?.last_sync ?? null;
}

async function readRecording(userId: string, sourceRecordingId: string) {
    const result = await sql(
        LIBRARY_DB,
        `SELECT id, updated_at FROM recordings
         WHERE user_id = ? AND source_provider = 'plaud' AND source_recording_id = ?`,
        [userId, sourceRecordingId],
    );
    const row = result.rows[0];
    if (!row || typeof row.id !== "string") {
        throw new Error(`Recording ${sourceRecordingId} was not imported`);
    }
    return { id: row.id, updatedAt: Number(row.updated_at) };
}

async function cleanupRepullSeeds(userId: string) {
    const result = await sql(
        LIBRARY_DB,
        `SELECT id FROM recordings
         WHERE user_id = ? AND source_provider = 'plaud' AND source_recording_id LIKE ?`,
        [userId, `${SOURCE_PREFIX}%`],
    );
    for (const row of result.rows) {
        const recordingId = String(row.id);
        for (const table of ["source_artifact_segments", "source_artifacts"]) {
            await sql(
                TRANSCRIPTS_DB,
                `DELETE FROM ${table} WHERE recording_id = ?`,
                [recordingId],
            );
        }
        await sql(
            LIBRARY_DB,
            "DELETE FROM transcription_jobs WHERE recording_id = ?",
            [recordingId],
        );
        for (const table of [
            "search_content_fts",
            "search_chunks",
            "search_documents",
        ]) {
            await sql(SEARCH_DB, `DELETE FROM ${table} WHERE recording_id = ?`, [
                recordingId,
            ]);
        }
    }
    await sql(
        LIBRARY_DB,
        `DELETE FROM recordings
         WHERE user_id = ? AND source_provider = 'plaud' AND source_recording_id LIKE ?`,
        [userId, `${SOURCE_PREFIX}%`],
    );
    await sql(
        LIBRARY_DB,
        "DELETE FROM source_devices WHERE user_id = ? AND provider = 'plaud'",
        [userId],
    );
    await sql(
        CORE_DB,
        "DELETE FROM source_connections WHERE user_id = ? AND provider = 'plaud'",
        [userId],
    );
}

type PlaudStubControl = {
    delayMs: number;
    failList: boolean;
    summaryVersion: number;
    sourceVersion: number;
};

function writeJson(response: ServerResponse, body: unknown, status = 200) {
    response.writeHead(status, { "content-type": "application/json" });
    response.end(JSON.stringify(body));
}

async function readBody(request: IncomingMessage) {
    const chunks: Buffer[] = [];
    for await (const chunk of request) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    return Buffer.concat(chunks).toString("utf8");
}

async function startPlaudStub() {
    const control: PlaudStubControl = {
        delayMs: 0,
        failList: false,
        summaryVersion: 1,
        sourceVersion: 1,
    };
    const recordings = [
        { id: TARGET_SOURCE_ID, title: "E2E repull target", offset: 0 },
        { id: OTHER_SOURCE_ID, title: "E2E repull other", offset: 60_000 },
    ];
    const item = (recording: (typeof recordings)[number]) => {
        const start = Date.UTC(2026, 11, 20, 6, 0, 0) - recording.offset;
        const duration = 120_000;
        return {
            id: recording.id,
            filename: recording.title,
            keywords: [],
            filesize: 1024,
            filetype: "mp3",
            fullname: recording.title,
            file_md5: recording.id,
            ori_ready: true,
            version: start + control.sourceVersion,
            version_ms: start + control.sourceVersion,
            edit_time: start + duration,
            edit_from: "web",
            is_trash: false,
            start_time: start,
            end_time: start + duration,
            duration,
            timezone: 8,
            zonemins: 480,
            scene: 0,
            filetag_id_list: [],
            serial_number: "e2e-repull-device",
            is_trans: true,
            is_summary: true,
        };
    };

    const server = createServer(async (request, response) => {
        const url = new URL(request.url ?? "/", "http://127.0.0.1");
        if (control.delayMs) {
            await new Promise((resolve) =>
                setTimeout(resolve, control.delayMs),
            );
        }
        if (url.pathname === "/device/list") {
            writeJson(response, {
                status: 0,
                msg: "ok",
                data_devices: [
                    {
                        sn: "e2e-repull-device",
                        name: "E2E Plaud",
                        model: "NotePin",
                        version_number: 1,
                    },
                ],
            });
            return;
        }
        if (url.pathname === "/file/simple/web") {
            if (control.failList) {
                writeJson(response, { status: 500, msg: "unavailable" }, 500);
                return;
            }
            const skip = Number(url.searchParams.get("skip") ?? 0);
            writeJson(response, {
                status: 0,
                msg: "ok",
                data_file_total: recordings.length,
                data_file_list: skip === 0 ? recordings.map(item) : [],
            });
            return;
        }
        if (url.pathname === "/file/list") {
            const ids = JSON.parse((await readBody(request)) || "[]") as string[];
            writeJson(response, {
                status: 0,
                msg: "ok",
                data_file_list: ids.map((id) => ({ id, trans_result: [] })),
            });
            return;
        }
        const id = decodeURIComponent(url.pathname.split("/").at(-1) ?? "");
        if (url.pathname.startsWith("/ai/transsumm/")) {
            writeJson(response, {
                status: 0,
                msg: "ok",
                data_result: [
                    {
                        speaker: "Speaker 1",
                        content: `transcript for ${id}`,
                        start_time: 0,
                        end_time: 1800,
                    },
                ],
                data_result_summ: {
                    content: {
                        markdown: `## ${id} summary v${control.summaryVersion}`,
                    },
                },
                data_result_summ_mul: null,
                outline_result: null,
            });
            return;
        }
        if (url.pathname.startsWith("/file/detail/")) {
            writeJson(response, {
                status: 0,
                msg: "ok",
                data: {
                    file_id: id,
                    file_name: id,
                    file_version: 1,
                    duration: 120_000,
                    is_trash: false,
                    start_time: Date.UTC(2026, 11, 20, 6, 0, 0),
                    scene: 0,
                    serial_number: "e2e-repull-device",
                    session_id: 1,
                    filetag_id_list: [],
                    content_list: [],
                },
            });
            return;
        }
        if (url.pathname.startsWith("/file/temp-url/")) {
            writeJson(response, { status: 404, msg: "no audio" }, 404);
            return;
        }
        writeJson(response, { status: 404, msg: "not found" }, 404);
    });

    const baseUrl = await new Promise<string>((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", () => {
            const address = server.address();
            if (!address || typeof address === "string") {
                reject(new Error("Unable to start Plaud stub"));
                return;
            }
            resolve(`http://127.0.0.1:${address.port}`);
        });
    });

    return {
        baseUrl,
        control,
        close: () =>
            new Promise<void>((resolve) => {
                server.close(() => resolve());
            }),
    };
}

function repullButton(page: Page) {
    return page.getByTestId("source-report-repull");
}

function repullError(page: Page) {
    return page.getByTestId("source-report-repull-error");
}

async function openDashboardSourceReport(page: Page, recordingId: string) {
    await page.goto(`/dashboard?recording=${recordingId}`, {
        waitUntil: "domcontentloaded",
    });
    await expect(
        page.locator(
            '[data-surface="dashboard-workstation"][data-hydrated="true"]',
        ),
    ).toBeVisible();
    await page.getByRole("tab", { name: "来源详情", exact: true }).click();
    await expect(
        page.getByTestId("dashboard-source-report-state"),
    ).toHaveAttribute("data-state", "loaded");
}

function countRepullPosts(page: Page, recordingId: string) {
    const counter = { value: 0 };
    page.on("request", (request) => {
        if (
            request.method() === "POST" &&
            new URL(request.url()).pathname ===
                `/api/recordings/${recordingId}/source-report`
        ) {
            counter.value += 1;
        }
    });
    return counter;
}

test.describe("source report repull against the real backend", () => {
    test.describe.configure({ mode: "serial" });

    let stub: Awaited<ReturnType<typeof startPlaudStub>>;
    let userId: string;
    let target: { id: string; updatedAt: number };
    let other: { id: string; updatedAt: number };

    test.beforeAll(async () => {
        stub = await startPlaudStub();
    });

    test.afterAll(async () => {
        if (userId) {
            await cleanupRepullSeeds(userId);
        }
        await stub?.close();
    });

    test.beforeEach(async ({ page }) => {
        await ensureSignedIn(page);
        userId = await getPlaywrightUserId();
        await cleanupRepullSeeds(userId);
        Object.assign(stub.control, {
            delayMs: 0,
            failList: false,
            summaryVersion: 1,
            sourceVersion: 1,
        });
        await page.request.put("/api/settings/display", {
            data: { uiLanguage: "zh-CN" },
        });
        await seedPlaudConnection(userId, stub.baseUrl);
        const sync = await page.request.post("/api/data-sources/sync");
        expect(sync.ok()).toBe(true);
        target = await readRecording(userId, TARGET_SOURCE_ID);
        other = await readRecording(userId, OTHER_SOURCE_ID);
    });

    test("re-pulls only the selected recording and shows the refreshed report", async ({
        page,
    }) => {
        await openDashboardSourceReport(page, target.id);
        await expect(page.getByText(`${TARGET_SOURCE_ID} summary v1`)).toBeVisible();
        const lastSyncBefore = await readConnectionLastSync(userId);
        const posts = countRepullPosts(page, target.id);

        stub.control.summaryVersion = 2;
        stub.control.delayMs = 400;
        await repullButton(page).click();
        await expect(repullButton(page)).toHaveAttribute("aria-busy", "true");
        await expect(repullButton(page)).toBeEnabled();
        await expect(repullButton(page)).not.toHaveAttribute(
            "aria-busy",
            "true",
        );

        await expect(page.getByText(`${TARGET_SOURCE_ID} summary v2`)).toBeVisible();
        expect(posts.value).toBe(1);
        expect((await readRecording(userId, TARGET_SOURCE_ID)).updatedAt).toBeGreaterThan(
            target.updatedAt,
        );
        expect((await readRecording(userId, OTHER_SOURCE_ID)).updatedAt).toBe(
            other.updatedAt,
        );
        expect(await readConnectionLastSync(userId)).toBe(lastSyncBefore);
    });

    test("refreshing during a repull joins the run instead of re-pulling twice", async ({
        page,
    }) => {
        await openDashboardSourceReport(page, target.id);
        const posts = countRepullPosts(page, target.id);

        stub.control.summaryVersion = 3;
        stub.control.delayMs = 1500;
        await repullButton(page).click();
        await expect(repullButton(page)).toHaveAttribute("aria-busy", "true");
        await page.getByTestId("source-report-refresh").first().click();
        await expect(repullButton(page)).toBeEnabled({ timeout: 30_000 });
        await expect(repullButton(page)).not.toHaveAttribute(
            "aria-busy",
            "true",
            { timeout: 30_000 },
        );

        await expect(page.getByText(`${TARGET_SOURCE_ID} summary v3`)).toBeVisible();
        await expect(
            page.locator("[data-sonner-toast]", { hasText: "来源记录已重新拉取" }),
        ).toHaveCount(1);
        expect(posts.value).toBe(1);
    });

    test("a failed repull survives reload until the source data is updated", async ({
        page,
    }) => {
        await openDashboardSourceReport(page, target.id);

        stub.control.failList = true;
        await repullButton(page).click();
        await expect(repullError(page)).toHaveText(
            "重新拉取来源失败，请稍后重试。",
        );
        await expect(repullError(page)).toHaveAttribute(
            "data-state",
            "source-repull-failed",
        );

        await openDashboardSourceReport(page, target.id);
        await expect(repullError(page)).toBeVisible();

        stub.control.failList = false;
        stub.control.sourceVersion = 2;
        const sync = await page.request.post("/api/data-sources/sync");
        expect(sync.ok()).toBe(true);

        await openDashboardSourceReport(page, target.id);
        await expect(repullError(page)).toHaveCount(0);
    });

    test("the standalone recording page reports an unavailable connection", async ({
        page,
    }) => {
        await setConnectionEnabled(userId, false);
        await page.goto(`/recordings/${target.id}`, {
            waitUntil: "domcontentloaded",
        });
        const panel = page.getByTestId("recording-source-report");
        await expect(panel).toHaveAttribute("data-state", "loaded");
        await panel.getByTestId("source-report-repull").click();

        await expect(panel.getByTestId("source-report-repull-error")).toHaveText(
            "这个来源的连接未启用或不可同步，请先在数据源设置中检查连接。",
        );
        await expect(
            panel.getByTestId("source-report-repull-error"),
        ).toHaveAttribute("data-state", "source-connection-unavailable");
    });
});
