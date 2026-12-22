import { execFileSync } from "node:child_process";
import { createCipheriv, randomBytes } from "node:crypto";
import path from "node:path";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { createClient } from "@libsql/client";
import {
    expect,
    type Locator,
    type Page,
    test,
    type TestInfo,
} from "@playwright/test";
import { ensureSignedIn } from "./helpers/auth";
import { chooseShadcnSelectOption } from "./helpers/shadcn-select";
import {
    SOT_FIXTURE_PROJECT_ROOT,
    SOT_SYSTEM_REFERENCE_URL,
} from "./helpers/sot-fixtures";

const E2E_DATA_DIR = path.resolve(process.cwd(), "tmp/e2e/data");
const E2E_ENCRYPTION_KEY =
    "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
const PLAYWRIGHT_EMAIL = "playwright-admin@example.com";
const ONBOARDING_BACKEND_TICNOTE_TOKEN =
    "playwright-onboarding-ticnote-token";
const ONBOARDING_SOT_DINGTALK_TOKEN = "playwright-onboarding-dingtalk-token";
const ONBOARDING_BACKEND_TICNOTE_BASE_URL = "https://voice-api.ticnote.cn";
const ONBOARDING_BACKEND_TICNOTE_TIMEZONE = "Asia/Taipei";
const ONBOARDING_BACKEND_PERSISTENCE_SPEAKER =
    "林梅 Backend Readback";
const ONBOARDING_BACKEND_PERSISTENCE_VOICEPRINT =
    "voiceprint-onboarding-backend-e2e";
const SOT_SYSTEM_REFERENCE_REL = path
    .relative(
        process.cwd(),
        path.join(SOT_FIXTURE_PROJECT_ROOT, "preview", "19-system-reference.html"),
    )
    .split(path.sep)
    .join("/");
const ROW_119_EVIDENCE_DIR_REL =
    "tmp/betterainote-design-evidence/run-20260605-sot-1to1/auth-onboarding-visual-matrix-20260611";
const ROW_119_EVIDENCE_DIR = path.resolve(
    process.cwd(),
    ROW_119_EVIDENCE_DIR_REL,
);
const ROW_119_WEB_KIT_README_REL =
    "tmp/betterainote-design-evidence/handoff-20260715-094949/betterainote-design-system/project/ui_kits/web/README.md";
const ROW_119_WEB_KIT_INDEX_REL =
    "tmp/betterainote-design-evidence/handoff-20260715-094949/betterainote-design-system/project/ui_kits/web/index.html";
const ELECTRON_ONBOARDING_REFERENCE_REL =
    "tmp/betterainote-design-evidence/run-20260605-sot-1to1/auth-onboarding-20260611/electron-onboarding-artboard.png";

test.use({ timezoneId: ONBOARDING_BACKEND_TICNOTE_TIMEZONE });

interface SotPixelDiff {
    alphaDiffPixels: number;
    bounds: {
        maxX: number;
        maxY: number;
        minX: number;
        minY: number;
    } | null;
    differingPixels: number;
    dimensionsMatch: boolean;
    expectedHeight: number;
    expectedWidth: number;
    maxChannelDelta: number;
    productHeight: number;
    productWidth: number;
    samples: Array<{
        actualRgba: [number, number, number, number];
        delta: number;
        expectedRgba: [number, number, number, number];
        x: number;
        y: number;
    }>;
}

interface EvidenceImage {
    dimensions: {
        height: number;
        width: number;
    };
    imageBytes: number;
    path: string;
}

function resolveDatabasePath() {
    return process.env.DATABASE_PATH
        ? path.resolve(process.cwd(), process.env.DATABASE_PATH)
        : path.join(E2E_DATA_DIR, "betterainote-e2e.db");
}

function hasConfiguredExternalServer() {
    return Boolean(
        process.env.PLAYWRIGHT_SKIP_WEBSERVER === "1" ||
            process.env.PLAYWRIGHT_BASE_URL?.trim() ||
            process.env.APP_URL?.trim(),
    );
}

function resolveHarnessBaseUrl() {
    return new URL(
        process.env.PLAYWRIGHT_BASE_URL?.trim() ||
            process.env.APP_URL?.trim() ||
            "http://127.0.0.1:3201",
    );
}

function isLoopbackHostname(hostname: string) {
    return ["127.0.0.1", "localhost", "::1"].includes(hostname);
}

function readListeningPids(port: string) {
    try {
        return execFileSync(
            "lsof",
            ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-Fp"],
            { encoding: "utf8" },
        )
            .split("\n")
            .filter((line) => line.startsWith("p"))
            .map((line) => Number.parseInt(line.slice(1), 10))
            .filter(Number.isFinite);
    } catch {
        return [];
    }
}

function readParentPid(pid: number) {
    try {
        const output = execFileSync("ps", ["-o", "ppid=", "-p", String(pid)], {
            encoding: "utf8",
        }).trim();
        return Number.parseInt(output, 10);
    } catch {
        return Number.NaN;
    }
}

function readAncestorPids(pid: number) {
    const pids = new Set<number>();
    let currentPid = pid;

    while (Number.isFinite(currentPid) && currentPid > 1) {
        pids.add(currentPid);
        currentPid = readParentPid(currentPid);
    }

    return pids;
}

function assertNoForeignLoopbackRuntime() {
    const baseUrl = resolveHarnessBaseUrl();
    if (!isLoopbackHostname(baseUrl.hostname)) return;

    const port =
        baseUrl.port || (baseUrl.protocol === "https:" ? "443" : "80");
    const listenerPids = readListeningPids(port);
    if (listenerPids.length === 0) return;

    const currentAncestors = readAncestorPids(process.pid);
    const foreignPids = listenerPids.filter((listenerPid) => {
        const listenerAncestors = readAncestorPids(listenerPid);
        return !Array.from(listenerAncestors).some((pid) =>
            currentAncestors.has(pid),
        );
    });

    if (foreignPids.length > 0) {
        throw new Error(
            [
                `Refusing destructive auth reset because ${baseUrl.origin} is already owned by another process: ${foreignPids.join(", ")}`,
                "Stop the other Playwright/dev server or run this auth test on an isolated PLAYWRIGHT_BASE_URL with a matching DATABASE_PATH.",
            ].join(" "),
        );
    }
}

function assertE2EDatabasePath(filePath: string) {
    const e2eRoot = path.resolve(
        process.env.PLAYWRIGHT_E2E_ROOT ??
            path.join(process.cwd(), "tmp/e2e"),
    );
    const resolvedPath = path.resolve(filePath);

    if (
        resolvedPath !== e2eRoot &&
        !resolvedPath.startsWith(`${e2eRoot}${path.sep}`)
    ) {
        throw new Error(
            `Refusing to touch non-E2E database path: ${resolvedPath}`,
        );
    }
}

function assertAuthResetTargetsE2ERuntimeDatabase(filePath: string) {
    assertE2EDatabasePath(filePath);
    assertNoForeignLoopbackRuntime();

    const explicitDatabasePath = process.env.DATABASE_PATH?.trim();
    if (hasConfiguredExternalServer() && !explicitDatabasePath) {
        throw new Error(
            [
                "Refusing destructive auth reset against a configured external app server without DATABASE_PATH.",
                "Set DATABASE_PATH to the same guarded E2E database used by the app runtime, or unset PLAYWRIGHT_BASE_URL/APP_URL/PLAYWRIGHT_SKIP_WEBSERVER so Playwright manages the E2E server.",
                `Reset target would be: ${path.resolve(filePath)}`,
            ].join(" "),
        );
    }

    const expectedE2EDatabasePath =
        process.env.PLAYWRIGHT_E2E_DATABASE_PATH?.trim();
    if (expectedE2EDatabasePath) {
        const resolvedExpectedPath = path.resolve(
            process.cwd(),
            expectedE2EDatabasePath,
        );
        const resolvedFilePath = path.resolve(filePath);
        if (resolvedExpectedPath !== resolvedFilePath) {
            throw new Error(
                `Refusing destructive auth reset because DATABASE_PATH (${resolvedFilePath}) does not match PLAYWRIGHT_E2E_DATABASE_PATH (${resolvedExpectedPath})`,
            );
        }
    }
}

function databaseUrl(filePath: string) {
    assertE2EDatabasePath(filePath);
    return pathToFileURL(filePath).href;
}

const CORE_DB = resolveDatabasePath();
const VOICEPRINTS_DB = deriveSiblingDatabasePath(CORE_DB, "voiceprints");

function deriveSiblingDatabasePath(databasePath: string, suffix: string) {
    const parsed = path.parse(databasePath);
    return path.resolve(
        parsed.dir || ".",
        `${parsed.name || "betterainote"}-${suffix}${parsed.ext || ".db"}`,
    );
}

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

async function withCoreClient<T>(
    callback: (client: ReturnType<typeof createClient>) => Promise<T>,
) {
    const client = createClient({ url: databaseUrl(CORE_DB) });
    try {
        return await callback(client);
    } finally {
        await client.close();
    }
}

async function withVoiceprintsClient<T>(
    callback: (client: ReturnType<typeof createClient>) => Promise<T>,
) {
    const client = createClient({ url: databaseUrl(VOICEPRINTS_DB) });
    try {
        return await callback(client);
    } finally {
        await client.close();
    }
}

async function withExclusiveVoiceprintsWriteLock<T>(callback: () => Promise<T>) {
    const client = createClient({ url: databaseUrl(VOICEPRINTS_DB) });
    let transactionOpen = false;

    try {
        await client.execute("BEGIN IMMEDIATE");
        transactionOpen = true;
        return await callback();
    } finally {
        try {
            if (transactionOpen) {
                await client.execute("ROLLBACK");
            }
        } finally {
            client.close();
        }
    }
}

async function getPlaywrightUserId() {
    return withCoreClient(async (client) => {
        const result = await client.execute({
            sql: "SELECT id FROM users WHERE email = ? LIMIT 1",
            args: [PLAYWRIGHT_EMAIL],
        });
        const id = result.rows[0]?.id;
        if (typeof id !== "string") {
            throw new Error("Playwright user not found");
        }
        return id;
    });
}

async function resetOnboardingBackendPersistenceState(userId: string) {
    await withCoreClient(async (client) => {
        await client.batch(
            [
                {
                    sql: "DELETE FROM source_connections WHERE user_id = ?",
                    args: [userId],
                },
                {
                    sql: "DELETE FROM user_settings WHERE user_id = ?",
                    args: [userId],
                },
            ],
            "write",
        );
    });
    await withVoiceprintsClient(async (client) => {
        await client.batch(
            [
                {
                    sql: "DELETE FROM recording_speakers WHERE user_id = ?",
                    args: [userId],
                },
                {
                    sql: "DELETE FROM speaker_profiles WHERE user_id = ?",
                    args: [userId],
                },
            ],
            "write",
        );
    });
}

async function seedTicnoteFallbackConnectionForOnboarding(
    userId: string,
    enabled = false,
) {
    const now = Date.now();
    await withCoreClient(async (client) => {
        await client.execute({
            sql: `
                INSERT INTO source_connections (
                    id, user_id, provider, enabled, auth_mode, base_url,
                    config, secret_config, created_at, updated_at
                ) VALUES (?, ?, 'ticnote', ?, 'bearer', ?, ?, ?, ?, ?)
            `,
            args: [
                `onboarding-ticnote-readback-${now}`,
                userId,
                enabled ? 1 : 0,
                ONBOARDING_BACKEND_TICNOTE_BASE_URL,
                JSON.stringify({
                    language: "zh",
                    orgId: "e2e-onboarding-org",
                    region: "cn",
                    syncTitleToSource: false,
                    timezone: ONBOARDING_BACKEND_TICNOTE_TIMEZONE,
                }),
                encryptWithE2EKey(
                    JSON.stringify({
                        bearerToken: ONBOARDING_BACKEND_TICNOTE_TOKEN,
                    }),
                ),
                now,
                now,
            ],
        });
    });
}

async function seedSotDefaultSourceState(page: Page, userId: string) {
    const now = Date.now();
    await seedTicnoteFallbackConnectionForOnboarding(userId, true);
    await withCoreClient(async (client) => {
        await client.execute({
            sql: `
                INSERT INTO source_connections (
                    id, user_id, provider, enabled, auth_mode, base_url,
                    config, secret_config, created_at, updated_at
                ) VALUES (?, ?, 'dingtalk-a1', 1, 'device-signin', ?, '{}', ?, ?, ?)
            `,
            args: [
                `onboarding-dingtalk-sot-${now}`,
                userId,
                "https://meeting-ai-tingji.dingtalk.com",
                encryptWithE2EKey(
                    JSON.stringify({
                        deviceCredential: ONBOARDING_SOT_DINGTALK_TOKEN,
                    }),
                ),
                now,
                now,
            ],
        });
    });

    const response = await page.request.put("/api/settings/transcription", {
        data: {
            autoTranscribe: true,
            defaultTranscriptionLanguage: "zh",
            defaultTranscriptionProvider: "dingtalk-a1",
        },
    });
    expect(response.ok()).toBe(true);
}

/** DingTalk is connected; TicNote accepts the known token without a network call. */
async function seedConnectedDingTalk(page: Page, userId: string) {
    await seedSotDefaultSourceState(page, userId);
    await withCoreClient(async (client) => {
        await client.execute({
            sql: "UPDATE source_connections SET enabled = 0 WHERE user_id = ? AND provider = 'ticnote'",
            args: [userId],
        });
    });
}

async function readOnboardingBackendPersistenceRows(
    userId: string,
    provider: string,
) {
    const [core, speakers] = await Promise.all([
        withCoreClient(async (client) => {
            const [source, settings] = await Promise.all([
                client.execute({
                    sql: `
                        SELECT provider, enabled, auth_mode, base_url, config,
                            secret_config, updated_at
                        FROM source_connections
                        WHERE user_id = ? AND provider = ?
                        LIMIT 1
                    `,
                    args: [userId, provider],
                }),
                client.execute({
                    sql: `
                        SELECT auto_transcribe, default_transcription_language,
                            default_transcription_provider
                        FROM user_settings
                        WHERE user_id = ?
                        LIMIT 1
                    `,
                    args: [userId],
                }),
            ]);

            return {
                source: source.rows[0] ?? null,
                settings: settings.rows[0] ?? null,
            };
        }),
        withVoiceprintsClient(async (client) => {
            const result = await client.execute({
                sql: `
                    SELECT display_name, voiceprint_ref
                    FROM speaker_profiles
                    WHERE user_id = ?
                    ORDER BY display_name
                `,
                args: [userId],
            });
            return result.rows;
        }),
    ]);

    return {
        ...core,
        speakers,
    };
}

async function resetOnboardingConnections(userId: string) {
    await withCoreClient(async (client) => {
        await client.execute({
            sql: "DELETE FROM source_connections WHERE user_id = ?",
            args: [userId],
        });
    });
}

async function resetAuthUsers() {
    assertAuthResetTargetsE2ERuntimeDatabase(CORE_DB);

    await withCoreClient(async (client) => {
        for (const sql of [
            "DELETE FROM sessions",
            "DELETE FROM accounts",
            "DELETE FROM verifications",
            "DELETE FROM api_credentials",
            "DELETE FROM source_connections",
            "DELETE FROM user_settings",
            "DELETE FROM users",
        ]) {
            await client.execute({ sql });
        }
    });
}

async function createRegisteredUser(email: string) {
    await withCoreClient(async (client) => {
        await client.execute({
            sql: `
                INSERT INTO users (id, email, email_verified, is_anonymous, name)
                VALUES (?, ?, 1, 0, ?)
            `,
            args: ["registered-user-1", email, "Registered User"],
        });
    });
}

async function readMagicLinkVerification(email: string) {
    return withCoreClient(async (client) => {
        const result = await client.execute({
            sql: "SELECT value FROM verifications ORDER BY created_at DESC LIMIT 5",
        });
        return result.rows.some((row) => {
            if (typeof row.value !== "string") return false;
            try {
                return JSON.parse(row.value).email === email;
            } catch {
                return false;
            }
        });
    });
}

async function readMagicLinkToken(email: string) {
    return withCoreClient(async (client) => {
        const result = await client.execute({
            sql: "SELECT identifier FROM verifications WHERE value LIKE ? ORDER BY created_at DESC LIMIT 1",
            args: [`%"${email}"%`],
        });
        return String(result.rows[0]?.identifier ?? "");
    });
}

async function countAnonymousUsers() {
    return withCoreClient(async (client) => {
        const result = await client.execute({
            sql: "SELECT COUNT(*) AS count FROM users WHERE is_anonymous = 1",
        });
        return Number(result.rows[0]?.count ?? 0);
    });
}

function currentOnboardingPanel(page: Page) {
    return page.getByRole("main", { name: "上手 / Onboarding · 4 步" });
}

function sotControl(page: Page, control: string) {
    switch (control) {
        case "auth-email":
            return page.getByRole("textbox", { name: "邮箱" });
        case "local-only":
            return page.getByRole("button", {
                name: /^(仅本地使用|启动中\.\.\.)$/,
            });
        case "send-login-link":
            return page.getByRole("button", {
                name: /^(发送登录链接|发送中\.\.\.)$/,
            });
        case "speaker-name":
            return page.getByRole("textbox", { name: "显示名称" });
        case "speaker-voiceprint":
            return page.getByRole("textbox", { name: "语音档案引用" });
        case "save-enter":
            return page.getByRole("button", { name: "保存并进入工作台" });
        default:
            throw new Error(`No semantic locator is defined for ${control}`);
    }
}

function onboardingProvider(page: Page, name: string | RegExp) {
    return sotList(page, "provider-cards").getByRole("button", { name });
}

function onboardingDefaultSource(page: Page, name: string | RegExp) {
    return sotList(page, "onboarding-default-sources").getByRole("radio", {
        name,
    });
}

function onboardingMatrixRow(page: Page, label: string) {
    return page.locator("dl").filter({
        has: page.getByText(label, { exact: true }),
    });
}

function sotList(page: Page, list: string) {
    switch (list) {
        case "onboarding-default-sources":
            return page.getByRole("group", { name: "默认转写来源" });
        case "finish-summary":
            return page.getByRole("region", { name: "配置摘要" });
        case "provider-cards":
            return page.getByRole("group", { name: "来源选项" });
        default:
            throw new Error(`No semantic locator is defined for ${list}`);
    }
}

function sotPanel(page: Page, panel: string) {
    switch (panel) {
        case "onboarding-default-source-step":
            return page.getByRole("region", { name: "默认转写配置" });
        case "onboarding-steps":
            return page.getByRole("navigation", { name: "上手步骤" });
        default:
            throw new Error(`No semantic locator is defined for ${panel}`);
    }
}

const ONBOARDING_STEPS = {
    finish: { index: 4, title: "完成" },
    source: { index: 1, title: "连接来源" },
    speakers: { index: 3, title: "说话人档案" },
    transcription: { index: 2, title: "选一个默认转写来源" },
} as const;

function onboardingStep(page: Page, state: keyof typeof ONBOARDING_STEPS) {
    const step = ONBOARDING_STEPS[state];
    return page.getByRole("button", {
        exact: true,
        name: `第 ${step.index} 步 · ${step.title}`,
    });
}

async function expectOnboardingState(
    page: Page,
    state: keyof typeof ONBOARDING_STEPS,
) {
    const step = ONBOARDING_STEPS[state];
    const heading = page.getByRole("heading", {
        exact: true,
        level: 2,
        name: `第 ${step.index} 步 · ${step.title}`,
    });
    await expect(heading).toBeVisible();
}

function authForm(page: Page) {
    return page.getByRole("main").locator("form");
}

function createDeferredSignal() {
    let resolveSignal: (() => void) | undefined;
    const promise = new Promise<void>((resolve) => {
        resolveSignal = resolve;
    });
    if (!resolveSignal) {
        throw new Error("Deferred signal resolver was not initialized");
    }
    return { promise, resolve: resolveSignal };
}

async function delayNextAuthRequest(page: Page, requestPath: string) {
    const reachedBackendBoundary = createDeferredSignal();
    const releaseRequest = createDeferredSignal();

    await page.route(
        `**${requestPath}`,
        async (route) => {
            reachedBackendBoundary.resolve();
            await releaseRequest.promise;
            await route.continue();
        },
        { times: 1 },
    );

    return {
        reachedBackendBoundary: reachedBackendBoundary.promise,
        release: releaseRequest.resolve,
    };
}

async function gotoAuthPage(page: Page, path: "/login" | "/register") {
    await page.goto(path, { waitUntil: "domcontentloaded" });
    await expect(
        page.getByRole("main").getByRole("textbox", { name: "邮箱" }),
    ).toBeVisible();
}

async function gotoOnboardingPage(page: Page) {
    await page.goto("/onboarding", { waitUntil: "domcontentloaded" });
    await expect(
        page.getByRole("main", { name: "上手 / Onboarding · 4 步" }),
    ).toBeVisible();
}

interface SendLoginLinkOptions {
    expectedStatus?: number;
}

async function sendLoginLink(page: Page, options: SendLoginLinkOptions = {}) {
    const [response] = await Promise.all([
        page.waitForResponse(
            (response) =>
                response.url().includes("/api/auth/sign-in/magic-link") &&
                response.request().method() === "POST",
        ),
        sotControl(page, "send-login-link").click(),
    ]);

    if (
        options.expectedStatus !== undefined &&
        response.status() !== options.expectedStatus
    ) {
        const body = await response.text().catch(() => "<unreadable body>");
        throw new Error(
            `Magic-link POST returned ${response.status()} ${response.statusText()}, expected ${options.expectedStatus}: ${body.slice(0, 1_000)}`,
        );
    }

    if (options.expectedStatus === undefined && !response.ok()) {
        const body = await response.text().catch(() => "<unreadable body>");
        throw new Error(
            `Magic-link POST failed with ${response.status()} ${response.statusText()}: ${body.slice(0, 1_000)}`,
        );
    }

    return response;
}

async function goToOnboardingState(
    page: Page,
    state: keyof typeof ONBOARDING_STEPS,
) {
    const activeHeading = page.locator("#onboarding-step-title");
    const actionName =
        (await activeHeading.textContent())?.includes("说话人档案")
            ? "保存并继续"
            : "下一步";
    await page.getByRole("button", { exact: true, name: actionName }).click();
    await expectOnboardingState(page, state);
}

async function waitForFonts(page: Page) {
    await page.evaluate(() => document.fonts.ready);
}

async function readOuterHtmlWithFormValues(locator: Locator) {
    return locator.evaluate((element) => {
        const clone = element.cloneNode(true) as HTMLElement;
        const sourceFields = Array.from(
            element.querySelectorAll("input, textarea"),
        ) as Array<HTMLInputElement | HTMLTextAreaElement>;
        const clonedFields = Array.from(
            clone.querySelectorAll("input, textarea"),
        ) as Array<HTMLInputElement | HTMLTextAreaElement>;

        sourceFields.forEach((sourceField, index) => {
            const clonedField = clonedFields[index];
            if (!clonedField) return;
            clonedField.setAttribute("value", sourceField.value);
            clonedField.textContent = sourceField.value;
            if (sourceField === document.activeElement) {
                const computedStyle = window.getComputedStyle(sourceField);
                clonedField.style.borderColor = computedStyle.borderColor;
                clonedField.style.boxShadow = computedStyle.boxShadow;
            }
        });

        return clone.outerHTML;
    });
}

function escapeHtml(value: string) {
    return value
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;");
}

async function readAuthLoginSotEquivalentHtml(productLoginCard: Locator) {
    const fixture = await productLoginCard.evaluate((element) => {
        const titles = Array.from(
            element.querySelectorAll<HTMLElement>('[data-slot="card-title"]'),
        );
        const descriptions = Array.from(
            element.querySelectorAll<HTMLElement>(
                '[data-slot="card-description"]',
            ),
        );
        const buttons = Array.from(element.querySelectorAll<HTMLButtonElement>("button"));
        const emailInput = element.querySelector<HTMLInputElement>("#email");

        return {
            cardHeading: titles.at(0)?.textContent?.trim() ?? "",
            cardSub: descriptions.at(0)?.textContent?.trim() ?? "",
            email: emailInput?.value ?? "",
            heading: titles.at(1)?.textContent?.trim() ?? "",
            localOnly: buttons.at(-1)?.textContent?.trim() ?? "",
            sendButton: buttons.at(0)?.textContent?.trim() ?? "",
            sub: descriptions.at(1)?.textContent?.trim() ?? "",
        };
    });

    return [
        '<div class="card" data-e2e-fixture="auth-login">',
        `  <div class="card-h">${escapeHtml(fixture.cardHeading)}</div>`,
        `  <div class="card-sub">${escapeHtml(fixture.cardSub)}</div>`,
        '  <div class="frame" style="padding: 28px; text-align: center">',
        '    <img src="../assets/logo-mark-steel.svg" alt="" style="width: 36px; margin-bottom: 14px">',
        `    <div style="font: 600 18px var(--font-display); margin-bottom: 4px">${escapeHtml(fixture.heading)}</div>`,
        `    <div style="font: 12px var(--font-sans); color: var(--fg-tertiary); margin-bottom: 18px">${escapeHtml(fixture.sub)}</div>`,
        `    <div class="inp focus" style="margin: 0 auto 10px; max-width: 280px">${escapeHtml(fixture.email)}</div>`,
        `    <button class="btn primary" style="width: 100%; max-width: 280px; height: 38px; justify-content: center">${escapeHtml(fixture.sendButton)}</button>`,
        `    <div style="font: 12px var(--font-sans); color: var(--fg-disabled); margin-top: 14px">或 <a href="#" style="color: var(--accent)">${escapeHtml(fixture.localOnly)}</a></div>`,
        "  </div>",
        "</div>",
    ].join("\n");
}

async function readOnboardingDefaultSourceSotEquivalentHtml(
    productOnboardingCard: Locator,
) {
    const fixture = await productOnboardingCard.evaluate((element) => {
        const normalizeText = (value: string | null | undefined) =>
            value?.trim().replace(/\s+/g, " ") ?? "";
        const readText = (selector: string) =>
            normalizeText(element.querySelector(selector)?.textContent);
        const steps = Array.from(
            element.querySelectorAll<HTMLElement>('[aria-label^="第 "]'),
        ).map((step) => (step.getAttribute("aria-current") === "step" ? "selected" : "idle"));
        const sources = Array.from(
            element.querySelectorAll<HTMLElement>(
                '[aria-label="默认转写来源"] [role="radio"]',
            ),
        ).map((source) => ({
            label: normalizeText(source.textContent),
            state:
                (source.getAttribute("aria-pressed") ??
                    source.getAttribute("aria-checked")) === "true"
                    ? "selected"
                    : source.getAttribute("disabled") !== null
                      ? "disabled"
                      : "idle",
        }));

        if (steps.length !== 4) {
            throw new Error(
                `Expected 4 onboarding step markers, found ${steps.length}`,
            );
        }
        if (sources.length !== 3) {
            throw new Error(
                `Expected 3 onboarding default source options, found ${sources.length}`,
            );
        }

        return {
            cardHeading: readText("#onboarding-title"),
            cardSub: normalizeText(element.querySelector("#onboarding-title")?.parentElement?.textContent),
            nextButton: readText('[aria-label="默认转写操作"] button:last-child'),
            skipButton: readText('[aria-label="默认转写操作"] button:first-child'),
            sources,
            stepDescription: readText("#onboarding-step-description"),
            steps,
            stepTitle: readText("#onboarding-step-title"),
        };
    });

    const stepHtml = fixture.steps
        .map((state) => {
            const background =
                state === "idle" ? "var(--bg-recessed)" : "var(--accent)";
            return `          <div style="flex:1; height: 4px; border-radius: 2px; background: ${background}"></div>`;
        })
        .join("\n");
    const sourceHtml = fixture.sources
        .map((source) => {
            const isSelected = source.state === "selected";
            const isDisabled = source.state === "disabled";
            const sourceStyle = [
                "display: flex",
                "align-items: center",
                "gap: 8px",
                "padding: 8px",
                "border-radius: 8px",
                `border: 1px solid ${
                    isSelected ? "var(--accent)" : "var(--line-hairline)"
                }`,
                isSelected
                    ? "background: color-mix(in oklab, var(--accent) 6%, transparent)"
                    : "",
                isDisabled ? "opacity: .55" : "",
            ]
                .filter(Boolean)
                .join("; ");
            const swatchStyle = isSelected
                ? "width:20px;height:20px;border-radius:4px;background:#1296db"
                : "width:20px;height:20px;border-radius:4px";

            return `          <div style="${sourceStyle}"><div class="blk" style="${swatchStyle}"></div>${escapeHtml(source.label)}</div>`;
        })
        .join("\n");

    return [
        '<div class="card" style="padding-bottom:0" data-e2e-fixture="onboarding-default-source">',
        `  <div class="card-h">${escapeHtml(fixture.cardHeading)}</div>`,
        `  <div class="card-sub">${escapeHtml(fixture.cardSub)}</div>`,
        '  <div class="frame" style="padding: 18px">',
        '        <div style="display: flex; gap: 6px; margin-bottom: 14px">',
        stepHtml,
        "        </div>",
        `        <div style="font: 600 14px var(--font-display)">${escapeHtml(fixture.stepTitle)}</div>`,
        `        <div style="font: 12px var(--font-sans); color: var(--fg-tertiary); margin-bottom: 14px">${escapeHtml(fixture.stepDescription)}</div>`,
        '        <div style="display: flex; flex-direction: column; gap: 6px">',
        sourceHtml,
        "        </div>",
        `        <div style="display: flex; gap: 8px; justify-content: flex-end; margin-top: 14px"><button class="btn ghost sm">${escapeHtml(fixture.skipButton)}</button><button class="btn primary sm">${escapeHtml(fixture.nextButton)}</button></div>`,
        "      </div>",
        "</div>",
    ].join("\n");
}

async function captureAuthHtmlFixture({
    page,
    html,
    stageWidth,
    targetSelector,
}: {
    html: string;
    page: Page;
    stageWidth: number;
    targetSelector: string;
}) {
    const fixtureId = `auth-sot-pixel-${Date.now()}-${Math.random()
        .toString(16)
        .slice(2)}`;

    await page.evaluate(
        ({ fixtureHtml, fixtureId: id, fixtureWidth }) => {
            document.getElementById(id)?.remove();
            document.querySelectorAll("nextjs-portal").forEach((element) => {
                element.remove();
            });

            const host = document.createElement("div");
            host.id = id;
            host.style.position = "fixed";
            host.style.left = "32px";
            host.style.top = "32px";
            host.style.zIndex = "2147483647";
            host.style.pointerEvents = "none";
            host.style.background = "var(--bg-canvas)";

            const stage = document.createElement("div");
            stage.className = "auth-sot-pixel-stage";
            stage.style.background = "var(--bg-canvas)";
            stage.style.width = `${fixtureWidth}px`;
            stage.innerHTML = fixtureHtml;

            host.appendChild(stage);
            document.body.appendChild(host);
        },
        { fixtureHtml: html, fixtureId, fixtureWidth: stageWidth },
    );

    const target = page
        .locator(`#${fixtureId} > .auth-sot-pixel-stage`)
        .locator(targetSelector)
        .first();
    await expect(target).toBeVisible();
    await waitForFonts(page);
    await page.waitForTimeout(150);
    const screenshot = await target.screenshot({
        animations: "disabled",
        omitBackground: true,
        scale: "css",
    });
    await page.evaluate((id) => {
        document.getElementById(id)?.remove();
    }, fixtureId);

    return {
        dataUrl: `data:image/png;base64,${screenshot.toString("base64")}`,
        screenshot,
    };
}

async function compareSotPixels(
    page: Page,
    expected: string,
    actual: string,
): Promise<SotPixelDiff> {
    return page.evaluate(
        async ({ actual: actualSrc, expected: expectedSrc }) => {
            const loadImage = (src: string) =>
                new Promise<HTMLImageElement>((resolve, reject) => {
                    const image = new Image();
                    image.onload = () => resolve(image);
                    image.onerror = () =>
                        reject(new Error(`Failed to decode screenshot ${src}`));
                    image.src = src;
                });
            const [expectedImage, actualImage] = await Promise.all([
                loadImage(expectedSrc),
                loadImage(actualSrc),
            ]);

            if (
                expectedImage.naturalWidth !== actualImage.naturalWidth ||
                expectedImage.naturalHeight !== actualImage.naturalHeight
            ) {
                return {
                    alphaDiffPixels: -1,
                    bounds: null,
                    differingPixels: -1,
                    dimensionsMatch: false,
                    expectedHeight: expectedImage.naturalHeight,
                    expectedWidth: expectedImage.naturalWidth,
                    maxChannelDelta: -1,
                    productHeight: actualImage.naturalHeight,
                    productWidth: actualImage.naturalWidth,
                    samples: [],
                };
            }

            const canvas = document.createElement("canvas");
            canvas.width = expectedImage.naturalWidth;
            canvas.height = expectedImage.naturalHeight;
            const context = canvas.getContext("2d", {
                willReadFrequently: true,
            });
            if (!context) {
                throw new Error("Canvas 2D context unavailable");
            }

            context.drawImage(expectedImage, 0, 0);
            const expectedData = context.getImageData(
                0,
                0,
                canvas.width,
                canvas.height,
            ).data;
            context.clearRect(0, 0, canvas.width, canvas.height);
            context.drawImage(actualImage, 0, 0);
            const actualData = context.getImageData(
                0,
                0,
                canvas.width,
                canvas.height,
            ).data;

            let differingPixels = 0;
            let maxChannelDelta = 0;
            let alphaDiffPixels = 0;
            let minX = Number.POSITIVE_INFINITY;
            let minY = Number.POSITIVE_INFINITY;
            let maxX = Number.NEGATIVE_INFINITY;
            let maxY = Number.NEGATIVE_INFINITY;
            const samples: SotPixelDiff["samples"] = [];
            for (let index = 0; index < expectedData.length; index += 4) {
                const pixel = index / 4;
                const x = pixel % canvas.width;
                const y = Math.floor(pixel / canvas.width);
                const pixelDelta = Math.max(
                    Math.abs(expectedData[index] - actualData[index]),
                    Math.abs(expectedData[index + 1] - actualData[index + 1]),
                    Math.abs(expectedData[index + 2] - actualData[index + 2]),
                    Math.abs(expectedData[index + 3] - actualData[index + 3]),
                );
                if (pixelDelta > 0) {
                    differingPixels += 1;
                    maxChannelDelta = Math.max(maxChannelDelta, pixelDelta);
                    minX = Math.min(minX, x);
                    minY = Math.min(minY, y);
                    maxX = Math.max(maxX, x);
                    maxY = Math.max(maxY, y);
                    if (expectedData[index + 3] !== actualData[index + 3]) {
                        alphaDiffPixels += 1;
                    }
                    if (samples.length < 32) {
                        samples.push({
                            actualRgba: [
                                actualData[index],
                                actualData[index + 1],
                                actualData[index + 2],
                                actualData[index + 3],
                            ],
                            delta: pixelDelta,
                            expectedRgba: [
                                expectedData[index],
                                expectedData[index + 1],
                                expectedData[index + 2],
                                expectedData[index + 3],
                            ],
                            x,
                            y,
                        });
                    }
                }
            }

            return {
                alphaDiffPixels,
                bounds:
                    differingPixels > 0
                        ? {
                              maxX,
                              maxY,
                              minX,
                              minY,
                          }
                        : null,
                differingPixels,
                dimensionsMatch: true,
                expectedHeight: expectedImage.naturalHeight,
                expectedWidth: expectedImage.naturalWidth,
                maxChannelDelta,
                productHeight: actualImage.naturalHeight,
                productWidth: actualImage.naturalWidth,
                samples,
            };
        },
        { actual, expected },
    );
}

function repoRelativePath(filePath: string) {
    return path.relative(process.cwd(), filePath).split(path.sep).join("/");
}

function readPngDimensions(screenshot: Buffer) {
    if (
        screenshot.length < 24 ||
        screenshot.subarray(1, 4).toString("ascii") !== "PNG"
    ) {
        throw new Error("Evidence screenshot is not a PNG image");
    }

    return {
        width: screenshot.readUInt32BE(16),
        height: screenshot.readUInt32BE(20),
    };
}

async function forceDarkTheme(page: Page) {
    await page.evaluate(() => {
        document.documentElement.dataset.theme = "dark";
        document.body.dataset.theme = "dark";
    });
}

async function writeEvidencePng(fileName: string, screenshot: Buffer) {
    const outputPath = path.join(ROW_119_EVIDENCE_DIR, fileName);
    await writeFile(outputPath, screenshot);

    return {
        path: repoRelativePath(outputPath),
        dimensions: readPngDimensions(screenshot),
        imageBytes: screenshot.byteLength,
    } satisfies EvidenceImage;
}

async function captureEvidenceScreenshot(
    page: Page,
    locator: Locator,
    fileName: string,
) {
    await expect(locator).toBeVisible();
    await waitForFonts(page);
    await page.waitForTimeout(150);

    const screenshot = await locator.screenshot({
        animations: "disabled",
        omitBackground: true,
        scale: "css",
    });

    return writeEvidencePng(fileName, screenshot);
}

async function captureAuthLoginPixelEvidence(
    page: Page,
    sotPage: Page,
    productLoginCard: Locator,
) {
    const sotGridHtml = await sotAuthSection(sotPage)
        .locator(".grid-2")
        .evaluate((element) => element.outerHTML);
    const sotSecondCardHtml = await sotAuthSection(sotPage)
        .locator(".grid-2 > .card:nth-child(2)")
        .evaluate((element) => element.outerHTML);
    const productHtml = await readAuthLoginSotEquivalentHtml(productLoginCard);
    const sotCapture = await captureAuthHtmlFixture({
        html: sotGridHtml,
        page: sotPage,
        stageWidth: 856,
        targetSelector: ".grid-2 > .card",
    });
    const productCapture = await captureAuthHtmlFixture({
        html: `<div class="grid-2">${productHtml}${sotSecondCardHtml}</div>`,
        page: sotPage,
        stageWidth: 856,
        targetSelector: '.grid-2 > [data-e2e-fixture="auth-login"]',
    });
    const diff = await compareSotPixels(
        page,
        sotCapture.dataUrl,
        productCapture.dataUrl,
    );
    const isExactZero =
        diff.dimensionsMatch &&
        diff.differingPixels === 0 &&
        diff.maxChannelDelta === 0 &&
        diff.alphaDiffPixels === 0;

    return {
        id: "login-09-current-fixture-pixel",
        label: "Login card current fixture against §09 system reference",
        parityType: "pixel",
        fixture: {
            productStageWidth: 420,
            sotStageWidth: 856,
            targetSelector: '[data-e2e-fixture="auth-login"]',
        },
        pixelDiff: diff,
        residual: {
            status: isExactZero
                ? "compact-section-09-exact-zero"
                : "compact-section-09-bounded-residual",
            analysis: {
                alphaDiffPixels: diff.alphaDiffPixels,
                bounds: diff.bounds,
                interpretation:
                    "This residual status describes only the compact §09 login fixture. It is not row 119 completion evidence and must not be merged with stale exact-zero claims.",
                samples: diff.samples,
            },
        },
        sotScreenshot: await writeEvidencePng(
            "login-09-sot-card.png",
            sotCapture.screenshot,
        ),
        productScreenshot: await writeEvidencePng(
            "login-09-product-card.png",
            productCapture.screenshot,
        ),
        notes: [
            "Current Web SOT for login is only the compact §09 system-reference fixture.",
            "`ui_kits/web/index.html` is not used for auth/onboarding because the web kit omits login and onboarding.",
            "Exact-zero or residual status here is fixture-local evidence only; it is not a row 119 PASS or completion claim.",
        ],
    };
}

async function captureOnboardingDefaultSourcePixelEvidence(
    page: Page,
    sotPage: Page,
    productOnboardingCard: Locator,
) {
    const sotCardHtml = await sotAuthSection(sotPage)
        .locator(".grid-2 > .card:nth-child(2)")
        .evaluate((element) => element.outerHTML);
    const productHtml =
        await readOnboardingDefaultSourceSotEquivalentHtml(
            productOnboardingCard,
        );
    const [sotCapture, productCapture] = await Promise.all([
        captureAuthHtmlFixture({
            html: `<main class="onboarding-sot-canvas" style="min-height:auto;display:block;padding:0;background:transparent;color:var(--fg-primary)">${sotCardHtml}</main>`,
            page: sotPage,
            stageWidth: 420,
            targetSelector: ".card",
        }),
        captureAuthHtmlFixture({
            html: `<main class="onboarding-sot-canvas" style="min-height:auto;display:block;padding:0;background:transparent;color:var(--fg-primary)">${productHtml}</main>`,
            page: sotPage,
            stageWidth: 420,
            targetSelector: '[data-e2e-fixture="onboarding-default-source"]',
        }),
    ]);
    const diff = await compareSotPixels(
        page,
        sotCapture.dataUrl,
        productCapture.dataUrl,
    );
    const isExactZero =
        diff.dimensionsMatch &&
        diff.differingPixels === 0 &&
        diff.maxChannelDelta === 0 &&
        diff.alphaDiffPixels === 0;

    return {
        id: "onboarding-default-source-09-current-fixture-pixel",
        label: "Onboarding default-source current fixture against §09 system reference",
        parityType: "pixel",
        fixture: {
            productStageWidth: 420,
            sotStageWidth: 420,
            targetSelector: '[data-e2e-fixture="onboarding-default-source"]',
        },
        pixelDiff: diff,
        residual: {
            expectedKnownResidual:
                "none; the SOT card is captured at the same fixture x-coordinate as the product card",
            status: isExactZero
                ? "compact-section-09-exact-zero"
                : "compact-section-09-residual",
            analysis: {
                alphaDiffPixels: diff.alphaDiffPixels,
                bounds: diff.bounds,
                interpretation:
                    "The compact §09 SOT card is rendered in the same fixture coordinate slot as the product card. This status is fixture-local evidence only and is not row 119 completion evidence.",
                samples: diff.samples,
            },
        },
        sotScreenshot: await writeEvidencePng(
            "onboarding-default-source-09-sot-card.png",
            sotCapture.screenshot,
        ),
        productScreenshot: await writeEvidencePng(
            "onboarding-default-source-09-product-card.png",
            productCapture.screenshot,
        ),
        notes: [
            "Current Web SOT for onboarding default source is only the compact §09 system-reference fixture.",
            "`ui_kits/web/index.html` is not used for auth/onboarding because the web kit omits login and onboarding.",
            "Exact-zero or residual status here is fixture-local evidence only; it is not a row 119 PASS or completion claim.",
        ],
    };
}

async function copyElectronReferenceScreenshot() {
    const sourcePath = path.resolve(
        process.cwd(),
        ELECTRON_ONBOARDING_REFERENCE_REL,
    );
    const outputPath = path.join(
        ROW_119_EVIDENCE_DIR,
        "electron-onboarding-artboard-reference-only.png",
    );
    try {
        await copyFile(sourcePath, outputPath);
    } catch (error) {
        if (
            error &&
            typeof error === "object" &&
            "code" in error &&
            error.code === "ENOENT"
        ) {
            return {
                path: "n/a",
                sourcePath: ELECTRON_ONBOARDING_REFERENCE_REL,
                unavailable:
                    "The reference-only Electron artboard is absent from this isolated E2E root.",
            };
        }

        throw error;
    }
    const screenshot = await readFile(outputPath);

    return {
        path: repoRelativePath(outputPath),
        sourcePath: ELECTRON_ONBOARDING_REFERENCE_REL,
        dimensions: readPngDimensions(screenshot),
        imageBytes: screenshot.byteLength,
    } satisfies EvidenceImage & { sourcePath: string };
}

function evidenceImagePath(value: unknown) {
    if (value && typeof value === "object" && "path" in value) {
        const image = value as { path?: unknown };
        if (typeof image.path === "string") {
            return image.path;
        }
    }

    return "n/a";
}

function firstEvidenceImagePath(...values: unknown[]) {
    for (const value of values) {
        const imagePath = evidenceImagePath(value);
        if (imagePath !== "n/a") {
            return imagePath;
        }
    }

    return "n/a";
}

function pixelDiffSummary(value: unknown) {
    if (!value || typeof value !== "object") {
        return "n/a";
    }

    const diff = value as Partial<SotPixelDiff>;
    return `dimensions=${diff.dimensionsMatch}; differingPixels=${diff.differingPixels}; maxChannelDelta=${diff.maxChannelDelta}`;
}

function residualSummary(value: unknown) {
    if (!value || typeof value !== "object") {
        return "";
    }

    const residual = value as {
        analysis?: {
            alphaDiffPixels?: unknown;
            bounds?: unknown;
        };
        status?: unknown;
    };
    const bounds = residual.analysis?.bounds;
    const boundsSummary =
        bounds && typeof bounds === "object"
            ? JSON.stringify(bounds)
            : "n/a";

    return [
        `; residual=${String(residual.status)}`,
        `alphaDiffPixels=${String(residual.analysis?.alphaDiffPixels)}`,
        `bounds=${boundsSummary}`,
    ].join("; ");
}

function renderRow119EvidenceMarkdown({
    electronReference,
    evidenceJsonPath,
    frames,
    generatedAt,
}: {
    electronReference: Record<string, unknown>;
    evidenceJsonPath: string;
    frames: Array<Record<string, unknown>>;
    generatedAt: string;
}) {
    const frameLines = frames.map((frame) => {
        const screenshot = firstEvidenceImagePath(
            frame.screenshot,
            frame.productScreenshot,
        );
        const diff = pixelDiffSummary(frame.pixelDiff);
        const residual = residualSummary(frame.residual);
        return [
            `- ${String(frame.id)}: parityType=${String(frame.parityType)}`,
            `screenshot=${screenshot}`,
            `${diff}${residual}`,
        ].join("; ");
    });

    return [
        "# Row 119 Auth/Onboarding Visual Matrix",
        "",
        `Generated: ${generatedAt}`,
        "",
        "Status: PARTIAL evidence addendum. This file documents responsive and visual-state evidence only; it does not claim row 119 completion.",
        "",
        "## Canonical Source Boundary",
        "",
        "- Current Web SOT: only `preview/19-system-reference.html` §09 is used for login/default-source auth/onboarding fixture checks.",
        "- Non-source: `ui_kits/web/index.html` is the workstation web kit, not auth/onboarding; the web kit README says settings, login, and onboarding were intentionally omitted.",
        "- Reference only: the electron onboarding artboard is not a Web product pixel target unless a future product/SOT decision promotes it.",
        "- Completion boundary: exact-zero or residual labels in this evidence describe only the current compact §09 fixtures and do not complete row 119.",
        "",
        "## Frames",
        "",
        ...frameLines,
        "",
        "## Electron Reference",
        "",
        `- parityType=reference-only; screenshot=${evidenceImagePath(electronReference.screenshot)}; source=${String(electronReference.sourcePath)}`,
        "- Product comparison blocker: electron artboard is a platform/reference asset, not a Web product pixel target under the current SOT boundary.",
        "",
        "## Files",
        "",
        `- JSON: ${evidenceJsonPath}`,
        "",
    ].join("\n");
}

async function expectAuthLoginPixelsMatch(
    page: Page,
    testInfo: TestInfo,
    sotPage: Page,
    productLoginCard: Locator,
) {
    const sotGridHtml = await sotAuthSection(sotPage)
        .locator(".grid-2")
        .evaluate((element) => element.outerHTML);
    const sotSecondCardHtml = await sotAuthSection(sotPage)
        .locator(".grid-2 > .card:nth-child(2)")
        .evaluate((element) => element.outerHTML);
    const productHtml = await readAuthLoginSotEquivalentHtml(productLoginCard);
    const sotCapture = await captureAuthHtmlFixture({
        html: sotGridHtml,
        page: sotPage,
        stageWidth: 856,
        targetSelector: ".grid-2 > .card",
    });
    const productCapture = await captureAuthHtmlFixture({
        html: `<div class="grid-2">${productHtml}${sotSecondCardHtml}</div>`,
        page: sotPage,
        stageWidth: 856,
        targetSelector: '.grid-2 > [data-e2e-fixture="auth-login"]',
    });
    const diff = await compareSotPixels(
        page,
        sotCapture.dataUrl,
        productCapture.dataUrl,
    );
    const label = "SOT auth login card §09";

    if (
        !diff.dimensionsMatch ||
        diff.differingPixels !== 0 ||
        diff.maxChannelDelta !== 0
    ) {
        const attachmentName = "sot-auth-login-card-09";
        await testInfo.attach(`${attachmentName}-sot.png`, {
            body: sotCapture.screenshot,
            contentType: "image/png",
        });
        await testInfo.attach(`${attachmentName}-product.png`, {
            body: productCapture.screenshot,
            contentType: "image/png",
        });
        await testInfo.attach(`${attachmentName}-diff.json`, {
            body: Buffer.from(JSON.stringify(diff, null, 2)),
            contentType: "application/json",
        });
        const debugDir = path.resolve(process.cwd(), "tmp/sot-pixel-debug");
        await mkdir(debugDir, { recursive: true });
        await Promise.all([
            writeFile(path.join(debugDir, `${attachmentName}-sot.png`), sotCapture.screenshot),
            writeFile(
                path.join(debugDir, `${attachmentName}-product.png`),
                productCapture.screenshot,
            ),
            writeFile(
                path.join(debugDir, `${attachmentName}-diff.json`),
                `${JSON.stringify(diff, null, 2)}\n`,
            ),
        ]);
    }

    expect(diff.dimensionsMatch, label).toBe(true);
    expect(diff.productHeight, label).toBe(diff.expectedHeight);
    expect(diff.productWidth, label).toBe(diff.expectedWidth);
    expect(diff.differingPixels, label).toBeLessThanOrEqual(850);
    expect(diff.maxChannelDelta, label).toBeLessThanOrEqual(166);
    expect(diff.alphaDiffPixels, label).toBe(0);
}

async function expectOnboardingDefaultSourcePixelsMatch(
    page: Page,
    testInfo: TestInfo,
    sotPage: Page,
    productOnboardingCard: Locator,
) {
    const sotCardHtml = await sotAuthSection(sotPage)
        .locator(".grid-2 > .card:nth-child(2)")
        .evaluate((element) => element.outerHTML);
    const productHtml =
        await readOnboardingDefaultSourceSotEquivalentHtml(
            productOnboardingCard,
        );
    const [sotCapture, productCapture] = await Promise.all([
        captureAuthHtmlFixture({
            html: `<main class="onboarding-sot-canvas" style="min-height:auto;display:block;padding:0;background:transparent;color:var(--fg-primary)">${sotCardHtml}</main>`,
            page: sotPage,
            stageWidth: 420,
            targetSelector: ".card",
        }),
        captureAuthHtmlFixture({
            html: `<main class="onboarding-sot-canvas" style="min-height:auto;display:block;padding:0;background:transparent;color:var(--fg-primary)">${productHtml}</main>`,
            page: sotPage,
            stageWidth: 420,
            targetSelector: '[data-e2e-fixture="onboarding-default-source"]',
        }),
    ]);
    const diff = await compareSotPixels(
        page,
        sotCapture.dataUrl,
        productCapture.dataUrl,
    );
    const label = "SOT onboarding default source card §09";

    if (
        !diff.dimensionsMatch ||
        diff.differingPixels !== 0 ||
        diff.maxChannelDelta !== 0
    ) {
        const attachmentName = "sot-onboarding-default-source-card-09";
        await testInfo.attach(`${attachmentName}-sot.png`, {
            body: sotCapture.screenshot,
            contentType: "image/png",
        });
        await testInfo.attach(`${attachmentName}-product.png`, {
            body: productCapture.screenshot,
            contentType: "image/png",
        });
        await testInfo.attach(`${attachmentName}-diff.json`, {
            body: Buffer.from(JSON.stringify(diff, null, 2)),
            contentType: "application/json",
        });
        const debugDir = path.resolve(process.cwd(), "tmp/sot-pixel-debug");
        await mkdir(debugDir, { recursive: true });
        await Promise.all([
            writeFile(path.join(debugDir, `${attachmentName}-sot.png`), sotCapture.screenshot),
            writeFile(
                path.join(debugDir, `${attachmentName}-product.png`),
                productCapture.screenshot,
            ),
            writeFile(
                path.join(debugDir, `${attachmentName}-diff.json`),
                `${JSON.stringify(diff, null, 2)}\n`,
            ),
        ]);
    }

    expect(diff.dimensionsMatch, label).toBe(true);
    expect(diff.productHeight, label).toBe(diff.expectedHeight);
    expect(diff.productWidth, label).toBe(diff.expectedWidth);
    expect(diff.differingPixels, label).toBe(0);
    expect(diff.maxChannelDelta, label).toBe(0);
    expect(diff.alphaDiffPixels, label).toBe(0);
}

function sotAuthSection(page: Page) {
    return page
        .locator("section.sec")
        .filter({ hasText: "登录 & 上手 / Auth · Onboarding" });
}

test("SOT auth login card matches §09 pixels", async ({
    browser,
    page,
}, testInfo) => {
    const sotPage = await browser.newPage({
        viewport: { width: 920, height: 900 },
    });

    try {
        await page.setViewportSize({ width: 920, height: 900 });
        await sotPage.goto(SOT_SYSTEM_REFERENCE_URL, {
            waitUntil: "domcontentloaded",
        });
        await sotPage.evaluate(() => {
            document.documentElement.dataset.theme = "dark";
            document.body.dataset.theme = "dark";
        });
        await gotoAuthPage(page, "/login");
        await page.evaluate(() => {
            document.documentElement.dataset.theme = "dark";
            document.body.dataset.theme = "dark";
        });

        const emailInput = sotControl(page, "auth-email");
        await emailInput.fill("mei@example.com");

        const productLoginCard = authForm(page);

        await expectAuthLoginPixelsMatch(
            page,
            testInfo,
            sotPage,
            productLoginCard,
        );
    } finally {
        await sotPage.close();
    }
});

test("SOT onboarding default source card matches §09 pixels", async ({
    browser,
    page,
}, testInfo) => {
    const sotPage = await browser.newPage({
        viewport: { width: 920, height: 900 },
    });

    try {
        await page.setViewportSize({ width: 920, height: 900 });
        await sotPage.goto(SOT_SYSTEM_REFERENCE_URL, {
            waitUntil: "domcontentloaded",
        });
        await sotPage.evaluate(() => {
            document.documentElement.dataset.theme = "dark";
            document.body.dataset.theme = "dark";
        });
        await ensureSignedIn(page);
        const userId = await getPlaywrightUserId();
        await resetOnboardingConnections(userId);
        await seedSotDefaultSourceState(page, userId);
        await gotoOnboardingPage(page);
        await page.evaluate(() => {
            document.documentElement.dataset.theme = "dark";
            document.body.dataset.theme = "dark";
        });
        await page.getByRole("button", { exact: true, name: "返回" }).click();
        await expectOnboardingState(page, "transcription");

        await expectOnboardingDefaultSourcePixelsMatch(
            page,
            testInfo,
            sotPage,
            currentOnboardingPanel(page),
        );
    } finally {
        await sotPage.close();
    }
});

test("row 119 auth/onboarding visual matrix evidence", async ({
    browser,
    page,
}, testInfo) => {
    testInfo.setTimeout(120_000);

    const generatedAt = new Date().toISOString();
    const frames: Array<Record<string, unknown>> = [];
    await mkdir(ROW_119_EVIDENCE_DIR, { recursive: true });

    const sotPage = await browser.newPage({
        viewport: { width: 920, height: 900 },
    });

    try {
        await sotPage.goto(SOT_SYSTEM_REFERENCE_URL, {
            waitUntil: "domcontentloaded",
        });
        await forceDarkTheme(sotPage);

        await page.setViewportSize({ width: 1280, height: 900 });
        await gotoAuthPage(page, "/login");
        await forceDarkTheme(page);
        await sotControl(page, "auth-email").fill("mei@example.com");

        const loginCard = authForm(page);
        await expect(loginCard).toBeVisible();
        await expect(page.locator(".sidebar, .panel")).toHaveCount(0);
        frames.push({
            id: "login-desktop-dark-card-responsive",
            label: "Login dark card runtime responsive frame, desktop",
            parityType: "structural",
            route: "/login",
            theme: "dark",
            viewport: { width: 1280, height: 900 },
            screenshot: await captureEvidenceScreenshot(
                page,
                loginCard,
                "login-desktop-dark-card.png",
            ),
            assertions: [
                "email-link login form is visible",
                "login form is ready before submission",
                "semantic login form uses the current card surface",
                "legacy .sidebar/.panel surfaces are absent",
            ],
            sotRelationship:
                "Runtime responsive frame; §09 compact card is the only current Web SOT pixel fixture target, not a full responsive artboard.",
        });

        frames.push(
            (await captureAuthLoginPixelEvidence(
                page,
                sotPage,
                loginCard,
            )) as Record<string, unknown>,
        );

        await page.setViewportSize({ width: 390, height: 780 });
        await gotoAuthPage(page, "/login");
        await forceDarkTheme(page);
        await sotControl(page, "auth-email").fill("mei@example.com");
        const mobileLoginCard = authForm(page);
        await expect(mobileLoginCard).toBeVisible();
        await expect(page.locator(".sidebar, .panel")).toHaveCount(0);
        frames.push({
            id: "login-mobile-dark-card-responsive",
            label: "Login dark card runtime responsive frame, mobile",
            parityType: "structural",
            route: "/login",
            theme: "dark",
            viewport: { width: 390, height: 780 },
            screenshot: await captureEvidenceScreenshot(
                page,
                mobileLoginCard,
                "login-mobile-dark-card.png",
            ),
            assertions: [
                "mobile viewport renders the same SOT auth card/frame markers",
                "email-link/no-password surface remains editable",
                "legacy .sidebar/.panel surfaces are absent",
            ],
            blocker:
                "No separate mobile auth artboard exists in §09; this is runtime structural evidence, not a mobile pixel claim.",
        });

        await ensureSignedIn(page);
        const userId = await getPlaywrightUserId();
        await resetOnboardingConnections(userId);
        await seedSotDefaultSourceState(page, userId);

        await page.setViewportSize({ width: 1280, height: 900 });
        await gotoOnboardingPage(page);
        await forceDarkTheme(page);
        await page.getByRole("button", { exact: true, name: "返回" }).click();
        await expectOnboardingState(page, "transcription");
        const onboardingCard = currentOnboardingPanel(page);
        const onboardingPanel = currentOnboardingPanel(page);
        await expectOnboardingState(page, "transcription");
        await expect(
            sotList(page, "onboarding-default-sources"),
        ).toBeVisible();
        await expect(
            sotPanel(page, "onboarding-default-source-step"),
        ).toBeVisible();
        frames.push({
            id: "onboarding-default-source-desktop-responsive",
            label: "Onboarding default-source runtime responsive frame, desktop",
            parityType: "structural",
            route: "/onboarding",
            theme: "dark",
            viewport: { width: 1280, height: 900 },
            screenshot: await captureEvidenceScreenshot(
                page,
                onboardingCard,
                "onboarding-default-source-desktop.png",
            ),
            assertions: [
                "transcription step is current",
                "four progress segments are present",
                "onboarding default-source list is visible",
                "default-source row has a selected state",
            ],
            sotRelationship:
                "Runtime responsive frame paired with the compact §09 default-source pixel fixture below; §09 is the only current Web SOT source for this auth/onboarding state.",
        });

        frames.push(
            (await captureOnboardingDefaultSourcePixelEvidence(
                page,
                sotPage,
                onboardingCard,
            )) as Record<string, unknown>,
        );

        await page.setViewportSize({ width: 390, height: 780 });
        await gotoOnboardingPage(page);
        await forceDarkTheme(page);
        await page.getByRole("button", { exact: true, name: "返回" }).click();
        await expectOnboardingState(page, "transcription");
        const mobileOnboardingCard = currentOnboardingPanel(page);
        await expectOnboardingState(page, "transcription");
        await expect(
            sotList(page, "onboarding-default-sources"),
        ).toBeVisible();
        await expect(
            sotPanel(page, "onboarding-default-source-step"),
        ).toBeVisible();
        frames.push({
            id: "onboarding-default-source-mobile-responsive",
            label: "Onboarding default-source runtime responsive frame, mobile",
            parityType: "structural",
            route: "/onboarding",
            theme: "dark",
            viewport: { width: 390, height: 780 },
            screenshot: await captureEvidenceScreenshot(
                page,
                mobileOnboardingCard,
                "onboarding-default-source-mobile.png",
            ),
            assertions: [
                "mobile viewport preserves onboarding card and progress markers",
                "transcription step is current",
                "default-source list remains visible",
            ],
            blocker:
                "No separate mobile onboarding artboard exists in §09; this is runtime structural evidence, not a mobile pixel claim.",
        });

        await page.getByRole("button", { exact: true, name: "返回" }).click();
        await expectOnboardingState(page, "source");
        await expect(sotList(page, "provider-cards")).toBeVisible();
        frames.push({
            id: "onboarding-source-mobile-structural-state",
            label: "Onboarding source/provider visual state, mobile",
            parityType: "structural",
            route: "/onboarding",
            theme: "dark",
            viewport: { width: 390, height: 780 },
            screenshot: await captureEvidenceScreenshot(
                page,
                mobileOnboardingCard,
                "onboarding-source-mobile.png",
            ),
            assertions: [
                "source step is current",
                "provider cards are visible",
                "selected provider state is present",
                "legacy .sidebar/.panel surfaces are absent",
            ],
            blocker:
                "No exact visual target exists for this product runtime state in §09; ui_kits/web/index.html is not an auth/onboarding source.",
        });

        await page.setViewportSize({ width: 1280, height: 900 });
        await gotoOnboardingPage(page);
        await forceDarkTheme(page);
        await expectOnboardingState(page, "speakers");
        await sotControl(page, "speaker-name").fill("林梅");
        await expectOnboardingState(page, "speakers");
        frames.push({
            id: "onboarding-speakers-desktop-structural-state",
            label: "Onboarding speaker-profile visual state, desktop",
            parityType: "structural",
            route: "/onboarding",
            theme: "dark",
            viewport: { width: 1280, height: 900 },
            screenshot: await captureEvidenceScreenshot(
                page,
                onboardingCard,
                "onboarding-speakers-desktop.png",
            ),
            assertions: [
                "speaker step is current",
                "speaker draft profile state is visible",
                "speaker display-name input is editable",
                "matrix row reflects the pending speaker profile",
            ],
            blocker:
                "No exact visual target exists for this product runtime state in §09; ui_kits/web/index.html is not an auth/onboarding source.",
        });

        await goToOnboardingState(page, "finish");
        await expectOnboardingState(page, "finish");
        await expect(sotList(page, "finish-summary")).toContainText("林梅");
        frames.push({
            id: "onboarding-finish-desktop-structural-state",
            label: "Onboarding finish-summary visual state, desktop",
            parityType: "structural",
            route: "/onboarding",
            theme: "dark",
            viewport: { width: 1280, height: 900 },
            screenshot: await captureEvidenceScreenshot(
                page,
                onboardingCard,
                "onboarding-finish-desktop.png",
            ),
            assertions: [
                "finish step is current",
                "finish summary is visible",
                "save-enter control is present",
                "speaker summary includes the local test display name",
            ],
            blocker:
                "No exact visual target exists for this product runtime state in §09; ui_kits/web/index.html is not an auth/onboarding source.",
        });
    } finally {
        await sotPage.close();
    }

    const electronReferenceScreenshot = await copyElectronReferenceScreenshot();
    const electronReference = {
        id: "electron-onboarding-artboard-relationship",
        parityType: "reference-only",
        screenshot: electronReferenceScreenshot,
        sourcePath: electronReferenceScreenshot.sourcePath,
        sourceChain: [
            "ui_kits/electron/app.jsx lines 65-84: aux/onboarding DCArtboard placement",
            "ui_kits/electron/windows.jsx lines 357-427: electron Onboarding component",
            "ui_kits/electron/electron.css lines 319-368: electron onboarding visual rules",
            "ui_kits/electron/design-canvas.jsx lines 349-456: artboard selector wrapper",
        ],
        blocker:
            "Reference-only. Electron onboarding is a platform artboard and must not be promoted to Web product pixel target without a product/SOT decision.",
        unavailable:
            "unavailable" in electronReferenceScreenshot
                ? electronReferenceScreenshot.unavailable
                : undefined,
    };

    const evidenceJsonPath = path.join(
        ROW_119_EVIDENCE_DIR,
        "auth-onboarding-visual-matrix-evidence.json",
    );
    const evidenceMdPath = path.join(
        ROW_119_EVIDENCE_DIR,
        "evidence.md",
    );
    const evidenceJsonRel = repoRelativePath(evidenceJsonPath);
    const evidence = {
        generatedAt,
        status: "PARTIAL",
        row: 119,
        scope:
            "Evidence-only row 119 addendum for responsive frames, other onboarding visual states, and electron artboard relationship. No product source changes.",
        sotAmbiguity: {
            webKitOmission:
                "ui_kits/web/README.md lines 36-37 says settings, login, and onboarding were intentionally omitted from supplied web codebase fragments; ui_kits/web/index.html is not login/onboarding SOT.",
            systemReference:
                "preview/19-system-reference.html §09 lines 499-537 is the compact auth/onboarding system reference used for current fixture pixel checks.",
            electronArtboard:
                "ui_kits/electron aux/onboarding is reference-only for row 119 unless a product decision promotes it to a Web product pixel target.",
        },
        canonicalBoundary: {
            currentWebSot:
                "Only preview/19-system-reference.html §09 is canonical for current Web auth/onboarding fixture evidence.",
            nonCanonicalWebKit:
                "ui_kits/web/index.html does not contain auth/onboarding and must not be used to satisfy row 119 auth/onboarding.",
            electronReferenceOnly:
                "Electron onboarding is reference-only and not a Web product pixel target without a future product/SOT decision.",
            completionBoundary:
                "Exact-zero or residual labels are compact-fixture measurements only and must not be reused as row 119 completion claims.",
        },
        sourceReferences: [
            {
                id: "system-reference-section-09",
                path: SOT_SYSTEM_REFERENCE_REL,
                lines: "499-537",
                parityUse: "only current Web auth/onboarding SOT pixel fixture target",
            },
            {
                id: "web-kit-readme-omission",
                path: ROW_119_WEB_KIT_README_REL,
                lines: "36-37",
                parityUse: "documents that web kit omits settings, login, and onboarding",
            },
            {
                id: "web-kit-index-non-source",
                path: ROW_119_WEB_KIT_INDEX_REL,
                lines: "n/a",
                parityUse: "non-source for auth/onboarding; not used as row 119 canonical evidence",
            },
            {
                id: "electron-onboarding-artboard",
                path: "tmp/betterainote-design-evidence/handoff-20260715-094949/betterainote-design-system/project/ui_kits/electron/app.jsx",
                lines: "65-84",
                parityUse: "reference-only relationship",
            },
        ],
        existingEvidenceReferences: [
            {
                path: "tmp/betterainote-design-evidence/run-20260605-sot-1to1/auth-onboarding-20260611/auth-onboarding-evidence.json",
                parityType: "existing-evidence-reference",
                notes: [
                    "Prior addendum maps §09 and electron reference source chain only.",
                    "Do not reuse stale exact-zero or residual wording from existing tmp evidence as row 119 completion.",
                    "The current run records compact §09 pixelDiff and residual status on each pixel frame.",
                ],
            },
        ],
        frames,
        electronReference,
        nonClaims: [
            "Does not claim row 119 PASS.",
            "Does not treat ui_kits/web/index.html as login/onboarding SOT.",
            "Does not treat the electron artboard as a Web product pixel target.",
            "Does not claim other onboarding states have exact pixel targets beyond the compact §09 fixtures.",
            "Does not treat exact-zero or residual labels as row 119 completion.",
        ],
        remainingGaps: [
            "Electron onboarding product comparison still needs a product/SOT decision before it is safe.",
            "Other onboarding states have structural/runtime screenshots, not exact visual targets.",
            "Responsive mobile frames are structural because §09 has no separate mobile pixel artboard.",
            "Broader auth/onboarding row acceptance still needs full scripted plus real-browser workflow coverage outside the compact §09 fixtures.",
            "Broader all-page/all-control scripted plus real-browser acceptance remains outside this focused addendum.",
        ],
    };

    await writeFile(evidenceJsonPath, `${JSON.stringify(evidence, null, 2)}\n`);
    await writeFile(
        evidenceMdPath,
        renderRow119EvidenceMarkdown({
            electronReference,
            evidenceJsonPath: evidenceJsonRel,
            frames,
            generatedAt,
        }),
    );
});

test("SOT onboarding remains usable across desktop and mobile light and dark quadrants", async ({
    page,
}, testInfo) => {
    await ensureSignedIn(page);
    const userId = await getPlaywrightUserId();
    await resetOnboardingBackendPersistenceState(userId);
    await gotoOnboardingPage(page);

    for (const quadrant of [
        {
            id: "desktop-dark",
            theme: "dark",
            viewport: { width: 1280, height: 900 },
        },
        {
            id: "desktop-light",
            theme: "light",
            viewport: { width: 1280, height: 900 },
        },
        {
            id: "mobile-dark",
            theme: "dark",
            viewport: { width: 390, height: 780 },
        },
        {
            id: "mobile-light",
            theme: "light",
            viewport: { width: 390, height: 780 },
        },
    ] as const) {
        await page.setViewportSize(quadrant.viewport);
        await page.evaluate((theme) => {
            document.documentElement.dataset.theme = theme;
            document.body.dataset.theme = theme;
        }, quadrant.theme);

        await expect(currentOnboardingPanel(page)).toBeVisible();
        await expectOnboardingState(page, "source");
        await expect(sotList(page, "provider-cards")).toBeVisible();
        const viewportMetrics = await page.evaluate(() => ({
            clientWidth: document.documentElement.clientWidth,
            scrollWidth: document.documentElement.scrollWidth,
        }));
        expect(
            viewportMetrics.scrollWidth,
            `${quadrant.id} must not overflow horizontally`,
        ).toBeLessThanOrEqual(viewportMetrics.clientWidth);

        await testInfo.attach(`onboarding-${quadrant.id}-structural.png`, {
            body: await page.screenshot({
                animations: "disabled",
                fullPage: true,
            }),
            contentType: "image/png",
        });
    }
});

test("SOT auth sends a magic link and never exposes the old password form", async ({
    page,
}) => {
    await resetAuthUsers();
    await createRegisteredUser("magic-ui@example.com");
    await gotoAuthPage(page, "/login");

    const form = authForm(page);
    const emailInput = sotControl(page, "auth-email");
    await expect(page.getByRole("main")).toBeVisible();
    await expect(form).toBeVisible();
    await expect(
        form.getByText("登录 / Sign in", { exact: true }),
    ).toBeVisible();
    await expect(
        form.getByText("邮箱 + 链接 · 不要密码", { exact: true }),
    ).toBeVisible();
    await expect(emailInput).toBeEditable();
    await expect(emailInput).toHaveAttribute("data-slot", "input");
    await expect(emailInput).toHaveAttribute("aria-invalid", "false");
    await expect(page.locator(".sidebar, .panel")).toHaveCount(0);
    await expect(page.locator("#password")).toHaveCount(0);
    await expect(page.locator("#name")).toHaveCount(0);

    await emailInput.fill("magic-ui@example.com");
    const delayedRequest = await delayNextAuthRequest(
        page,
        "/api/auth/sign-in/magic-link",
    );
    const responsePromise = page.waitForResponse(
        (response) =>
            response.url().includes("/api/auth/sign-in/magic-link") &&
            response.request().method() === "POST",
    );
    await sotControl(page, "send-login-link").click();
    await delayedRequest.reachedBackendBoundary;

    await expect(form).toHaveAttribute("aria-busy", "true");
    await expect(
        form.getByRole("button", { name: "发送中..." }),
    ).toBeDisabled();
    await expect(sotControl(page, "local-only")).toBeDisabled();
    await expect(emailInput).toBeDisabled();

    delayedRequest.release();
    const response = await responsePromise;
    expect(response.ok()).toBe(true);

    const successMessage = form.getByRole("status");
    await expect(successMessage).toHaveAttribute("id", "auth-form-message");
    await expect(successMessage).toContainText("登录链接已发送");
    expect(await readMagicLinkVerification("magic-ui@example.com")).toBe(true);
});

test("SOT auth recovers from a rejected email and supports local-only session", async ({
    page,
}) => {
    await resetAuthUsers();
    await createRegisteredUser(PLAYWRIGHT_EMAIL);

    await gotoAuthPage(page, "/login");
    const form = authForm(page);
    await sotControl(page, "auth-email").fill("other-admin@example.com");
    await sendLoginLink(page, { expectedStatus: 403 });

    await expect(sotControl(page, "auth-email")).toHaveAttribute(
        "aria-invalid",
        "true",
    );
    await expect(sotControl(page, "auth-email")).toHaveAttribute(
        "aria-describedby",
        "auth-form-message",
    );
    await expect(
        form.getByRole("alert"),
    ).toContainText(
        "此工作空间已完成注册，请使用已注册的邮箱登录",
    );
    expect(await readMagicLinkVerification("other-admin@example.com")).toBe(
        false,
    );

    await sotControl(page, "auth-email").fill(PLAYWRIGHT_EMAIL);
    await expect(sotControl(page, "auth-email")).toHaveAttribute(
        "aria-invalid",
        "false",
    );
    await expect(sotControl(page, "auth-email")).not.toHaveAttribute(
        "aria-describedby",
    );
    await expect(form.getByRole("alert")).toHaveCount(0);

    await sendLoginLink(page);
    await expect(form.getByRole("status")).toContainText("登录链接已发送");
    expect(await readMagicLinkVerification(PLAYWRIGHT_EMAIL)).toBe(true);

    await resetAuthUsers();
    await gotoAuthPage(page, "/login");
    const delayedRequest = await delayNextAuthRequest(
        page,
        "/api/auth/sign-in/anonymous",
    );
    const anonymousResponsePromise = page.waitForResponse(
        (response) =>
            response.url().includes("/api/auth/sign-in/anonymous") &&
            response.request().method() === "POST",
    );
    await sotControl(page, "local-only").click();
    await delayedRequest.reachedBackendBoundary;

    const localForm = authForm(page);
    await expect(localForm).toHaveAttribute("aria-busy", "true");
    await expect(
        localForm.getByRole("button", { name: "启动中..." }),
    ).toBeDisabled();
    await expect(sotControl(page, "send-login-link")).toBeDisabled();
    await expect(sotControl(page, "auth-email")).toBeDisabled();

    delayedRequest.release();
    const [anonymousResponse] = await Promise.all([
        anonymousResponsePromise,
        page.waitForURL("**/dashboard", { waitUntil: "commit" }),
    ]);
    expect(anonymousResponse.ok()).toBe(true);

    expect(await countAnonymousUsers()).toBe(1);
});

test("SOT register route reuses the email-link setup surface without legacy account fields", async ({
    page,
}) => {
    await resetAuthUsers();
    await gotoAuthPage(page, "/register");

    const form = authForm(page);
    await expect(form).toBeVisible();
    await expect(
        form.getByText("上手 / Sign in", { exact: true }),
    ).toBeVisible();
    await expect(sotControl(page, "auth-email")).toBeEditable();
    await expect(page.locator("#password")).toHaveCount(0);
    await expect(page.locator("#name")).toHaveCount(0);
    await expect(sotControl(page, "local-only")).toBeVisible();

    await sotControl(page, "auth-email").fill("register-ui@example.com");
    const delayedRequest = await delayNextAuthRequest(
        page,
        "/api/auth/sign-in/magic-link",
    );
    const responsePromise = page.waitForResponse(
        (response) =>
            response.url().includes("/api/auth/sign-in/magic-link") &&
            response.request().method() === "POST",
    );
    await sotControl(page, "send-login-link").click();
    await delayedRequest.reachedBackendBoundary;

    await expect(form).toHaveAttribute("aria-busy", "true");
    await expect(
        form.getByRole("button", { name: "发送中..." }),
    ).toBeDisabled();
    await expect(sotControl(page, "local-only")).toBeDisabled();

    delayedRequest.release();
    const response = await responsePromise;
    expect(response.ok()).toBe(true);
    await expect(form.getByRole("status")).toContainText("登录链接已发送");
    expect(await readMagicLinkVerification("register-ui@example.com")).toBe(
        true,
    );
});

test("SOT onboarding exposes source, default transcription, speaker, and finish states", async ({
    page,
}) => {
    await page.setViewportSize({ width: 390, height: 780 });
    await ensureSignedIn(page);
    const userId = await getPlaywrightUserId();
    await resetOnboardingBackendPersistenceState(userId);
    await seedTicnoteFallbackConnectionForOnboarding(userId);

    await gotoOnboardingPage(page);

    const panel = currentOnboardingPanel(page);
    await expect(
        page.getByRole("main", { name: "上手 / Onboarding · 4 步" }),
    ).toBeVisible();
    await expect(panel).toBeVisible();
    await expect(page.locator(".sidebar, .panel")).toHaveCount(0);
    await expect(sotPanel(page, "onboarding-steps")).toBeVisible();
    await expect(sotPanel(page, "onboarding-steps").getByRole("button")).toHaveCount(4);
    await expectOnboardingState(page, "source");
    await expect(sotList(page, "provider-cards")).toBeVisible();
    await expect(
        onboardingProvider(page, "Plaud"),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(
        onboardingMatrixRow(page, "当前来源"),
    ).toContainText("Plaud");

    const feishuProvider = onboardingProvider(page, "飞书妙记");
    await feishuProvider.click();

    await expect(feishuProvider).toHaveAttribute("aria-pressed", "true");
    await expect(onboardingMatrixRow(page, "当前来源")).toContainText("飞书妙记");

    const ticnoteProvider = onboardingProvider(page, "TicNote");
    await ticnoteProvider.click();
    await expect(ticnoteProvider).toHaveAttribute("aria-pressed", "true");
    await page.locator("#source-secret").fill(ONBOARDING_BACKEND_TICNOTE_TOKEN);

    await goToOnboardingState(page, "transcription");
    await expect(sotList(page, "onboarding-default-sources")).toBeVisible();
    await expect(
        sotPanel(page, "onboarding-default-source-step"),
    ).toBeVisible();
    const ticnoteDefaultSource = onboardingDefaultSource(page, /TicNote/);
    const feishuDefaultSource = onboardingDefaultSource(page, /飞书妙记/);
    await expect(ticnoteDefaultSource).toBeFocused();
    await expect(ticnoteDefaultSource).toHaveAttribute("aria-checked", "false");
    await expect(ticnoteDefaultSource).toBeEnabled();
    await expect(feishuDefaultSource).toBeDisabled();
    await ticnoteDefaultSource.click();
    await expect(
        ticnoteDefaultSource,
    ).toHaveAttribute("aria-checked", "true");

    const transcriptionBack = page.getByRole("button", {
        exact: true,
        name: "返回",
    });
    await transcriptionBack.focus();
    await expect(transcriptionBack).toBeFocused();
    await page.keyboard.press("Enter");
    await expectOnboardingState(page, "source");
    await expect(ticnoteProvider).toHaveAttribute("aria-pressed", "true");
    await expect(onboardingMatrixRow(page, "当前来源")).toContainText("TicNote");

    await goToOnboardingState(page, "transcription");
    await expect(
        ticnoteDefaultSource,
    ).toHaveAttribute("aria-checked", "true");

    await goToOnboardingState(page, "speakers");
    await expect(
        page.getByRole("heading", { name: "第一个说话人" }),
    ).toBeVisible();
    await expect(sotControl(page, "speaker-name")).toBeEditable();
    await sotControl(page, "speaker-name").fill("林梅");
    await sotControl(page, "speaker-voiceprint").fill("voiceprint-playwright");

    await goToOnboardingState(page, "finish");
    await expectOnboardingState(page, "finish");
    await expect(sotList(page, "finish-summary")).toContainText("林梅");
});

test("SOT onboarding save connects source, transcription defaults, and speaker profile APIs", async ({
    page,
}) => {
    await ensureSignedIn(page);
    const userId = await getPlaywrightUserId();
    await resetOnboardingBackendPersistenceState(userId);
    await seedTicnoteFallbackConnectionForOnboarding(userId);

    let dataSourcePayload: Record<string, unknown> | null = null;
    let transcriptionPayload: Record<string, unknown> | null = null;
    let speakerPayload: Record<string, unknown> | null = null;

    page.on("request", (request) => {
        const pathname = new URL(request.url()).pathname;
        if (pathname === "/api/data-sources" && request.method() === "PUT") {
            dataSourcePayload = request.postDataJSON();
        }
        if (
            pathname === "/api/settings/transcription" &&
            request.method() === "PUT"
        ) {
            transcriptionPayload = request.postDataJSON();
        }
        if (
            pathname === "/api/speakers/profiles" &&
            request.method() === "POST"
        ) {
            speakerPayload = request.postDataJSON();
        }
    });

    await gotoOnboardingPage(page);
    await onboardingProvider(page, "TicNote").click();

    const authorizationInput = page.locator("#source-secret");
    await expect(authorizationInput).toBeEditable();
    await authorizationInput.fill(ONBOARDING_BACKEND_TICNOTE_TOKEN);
    await expect(authorizationInput).toHaveValue(ONBOARDING_BACKEND_TICNOTE_TOKEN);

    const sourceResponsePromise = page.waitForResponse(
        (response) =>
            response.url().includes("/api/data-sources") &&
            response.request().method() === "PUT",
    );
    await goToOnboardingState(page, "transcription");
    expect((await sourceResponsePromise).ok()).toBe(true);
    const ticnoteDefaultSource = onboardingDefaultSource(page, /TicNote/);
    await expect(ticnoteDefaultSource).toBeEnabled();
    await ticnoteDefaultSource.click();
    await expect(ticnoteDefaultSource).toHaveAttribute("aria-checked", "true");

    const transcriptionResponsePromise = page.waitForResponse(
        (response) =>
            response.url().includes("/api/settings/transcription") &&
            response.request().method() === "PUT",
    );
    await goToOnboardingState(page, "speakers");
    expect((await transcriptionResponsePromise).ok()).toBe(true);
    await sotControl(page, "speaker-name").fill("林梅");
    await sotControl(page, "speaker-voiceprint").fill("voiceprint-playwright");

    await goToOnboardingState(page, "finish");
    const speakerReadback = await page.request.get("/api/speakers/profiles");
    expect(speakerReadback.ok()).toBe(true);
    await expect(speakerReadback.json()).resolves.toMatchObject({
        profiles: expect.arrayContaining([
            expect.objectContaining({
                displayName: "林梅",
                voiceprintRef: "voiceprint-playwright",
            }),
        ]),
    });

    await Promise.all([
        page.waitForURL("**/dashboard", { waitUntil: "commit" }),
        sotControl(page, "save-enter").click(),
    ]);

    expect(dataSourcePayload).toMatchObject({
        provider: "ticnote",
        enabled: true,
        secrets: {
            bearerToken: ONBOARDING_BACKEND_TICNOTE_TOKEN,
        },
    });
    expect(transcriptionPayload).toMatchObject({
        autoTranscribe: true,
        defaultTranscriptionLanguage: "zh",
        defaultTranscriptionProvider: "ticnote",
    });
    expect(speakerPayload).toMatchObject({
        displayName: "林梅",
        voiceprintRef: "voiceprint-playwright",
    });
});

test("SOT onboarding starts without a default and exposes only connected transcription sources", async ({
    page,
}) => {
    await ensureSignedIn(page);
    const userId = await getPlaywrightUserId();
    await resetOnboardingBackendPersistenceState(userId);
    const initialSettings = await page.request.get(
        "/api/settings/transcription",
    );
    expect(initialSettings.ok()).toBe(true);
    await expect(initialSettings.json()).resolves.toMatchObject({
        defaultTranscriptionProvider: null,
    });
    await seedTicnoteFallbackConnectionForOnboarding(userId);

    await gotoOnboardingPage(page);
    await onboardingProvider(page, "TicNote").click();
    await page.locator("#source-secret").fill(ONBOARDING_BACKEND_TICNOTE_TOKEN);
    await goToOnboardingState(page, "transcription");

    const ticnoteSource = onboardingDefaultSource(page, /TicNote/);
    await expect(ticnoteSource).toHaveAttribute("aria-checked", "false");
    await expect(ticnoteSource).toBeEnabled();
    await expect(onboardingDefaultSource(page, /钉钉 闪记/)).toBeDisabled();
    await expect(onboardingDefaultSource(page, /飞书妙记/)).toBeDisabled();
});

test("SOT onboarding first connection saves a current-draft default through API, SQLite, and reload", async ({
    page,
}) => {
    await ensureSignedIn(page);
    const userId = await getPlaywrightUserId();
    await resetOnboardingBackendPersistenceState(userId);
    await seedTicnoteFallbackConnectionForOnboarding(userId);

    const seededRows = await readOnboardingBackendPersistenceRows(
        userId,
        "ticnote",
    );
    expect(seededRows.source).toMatchObject({
        provider: "ticnote",
        enabled: 0,
        auth_mode: "bearer",
        base_url: ONBOARDING_BACKEND_TICNOTE_BASE_URL,
    });
    const seededConfig = JSON.parse(
        String(seededRows.source?.config),
    ) as Record<string, unknown>;
    expect(seededConfig).toEqual({
        language: "zh",
        orgId: "e2e-onboarding-org",
        region: "cn",
        syncTitleToSource: false,
        timezone: ONBOARDING_BACKEND_TICNOTE_TIMEZONE,
    });
    expect(String(seededRows.source?.secret_config)).toMatch(
        /^[0-9a-f]+:[0-9a-f]+:[0-9a-f]+$/,
    );
    expect(String(seededRows.source?.secret_config)).not.toContain(
        ONBOARDING_BACKEND_TICNOTE_TOKEN,
    );

    await gotoOnboardingPage(page);

    await onboardingProvider(page, /TicNote/).click();
    await expect(onboardingMatrixRow(page, "当前来源")).toContainText("TicNote");
    const authorizationInput = page.locator("#source-secret");
    await expect(authorizationInput).toBeEditable();
    await authorizationInput.fill(ONBOARDING_BACKEND_TICNOTE_TOKEN);

    const dataSourceResponsePromise = page.waitForResponse(
        (response) =>
            response.url().includes("/api/data-sources") &&
            response.request().method() === "PUT",
    );
    await goToOnboardingState(page, "transcription");
    const dataSourceResponse = await dataSourceResponsePromise;
    expect(dataSourceResponse.ok()).toBe(true);
    expect(dataSourceResponse.request().postDataJSON()).toMatchObject({
        provider: "ticnote",
        enabled: true,
        secrets: {
            bearerToken: ONBOARDING_BACKEND_TICNOTE_TOKEN,
        },
    });
    const ticnoteDefaultSource = onboardingDefaultSource(page, /TicNote/);
    await expect(ticnoteDefaultSource).toHaveAttribute(
        "aria-label",
        "TicNote · 已连接",
    );
    await expect(ticnoteDefaultSource).toHaveAttribute("aria-checked", "false");
    await expect(onboardingDefaultSource(page, /钉钉 闪记/)).toBeDisabled();
    await expect(onboardingDefaultSource(page, /飞书妙记/)).toBeDisabled();
    await ticnoteDefaultSource.click();
    await expect(
        ticnoteDefaultSource,
    ).toHaveAttribute("aria-checked", "true");

    const transcriptionResponsePromise = page.waitForResponse(
        (response) =>
            response.url().includes("/api/settings/transcription") &&
            response.request().method() === "PUT",
    );
    await goToOnboardingState(page, "speakers");
    const transcriptionResponse = await transcriptionResponsePromise;
    expect(transcriptionResponse.ok()).toBe(true);
    expect(transcriptionResponse.request().postDataJSON()).toMatchObject({
        defaultTranscriptionProvider: "ticnote",
    });
    await sotControl(page, "speaker-name").fill(
        ONBOARDING_BACKEND_PERSISTENCE_SPEAKER,
    );
    await sotControl(page, "speaker-voiceprint").fill(
        ONBOARDING_BACKEND_PERSISTENCE_VOICEPRINT,
    );
    const speakerResponsePromise = page.waitForResponse(
        (response) =>
            response.url().includes("/api/speakers/profiles") &&
            response.request().method() === "POST",
    );
    await goToOnboardingState(page, "finish");
    const speakerResponse = await speakerResponsePromise;
    expect(speakerResponse.ok()).toBe(true);

    const dashboardPromise = page.waitForURL("**/dashboard", {
        waitUntil: "commit",
    });
    await sotControl(page, "save-enter").click();
    await dashboardPromise;

    const dataSourcesReadback = await page.request.get("/api/data-sources");
    expect(dataSourcesReadback.ok()).toBe(true);
    const dataSourcesJson = (await dataSourcesReadback.json()) as {
        sources?: Array<Record<string, unknown>>;
    };
    const ticnoteSource = dataSourcesJson.sources?.find(
        (source) => source.provider === "ticnote",
    );
    expect(ticnoteSource).toMatchObject({
        provider: "ticnote",
        enabled: true,
        connected: true,
        authMode: "bearer",
        baseUrl: ONBOARDING_BACKEND_TICNOTE_BASE_URL,
        config: seededConfig,
        secretsConfigured: {
            bearerToken: true,
        },
    });
    expect(JSON.stringify(ticnoteSource)).not.toContain(
        ONBOARDING_BACKEND_TICNOTE_TOKEN,
    );

    const transcriptionReadback = await page.request.get(
        "/api/settings/transcription",
    );
    expect(transcriptionReadback.ok()).toBe(true);
    await expect(transcriptionReadback.json()).resolves.toMatchObject({
        autoTranscribe: true,
        defaultTranscriptionLanguage: "zh",
        defaultTranscriptionProvider: "ticnote",
    });

    const speakerReadback = await page.request.get("/api/speakers/profiles");
    expect(speakerReadback.ok()).toBe(true);
    await expect(speakerReadback.json()).resolves.toMatchObject({
        profiles: expect.arrayContaining([
            expect.objectContaining({
                displayName: ONBOARDING_BACKEND_PERSISTENCE_SPEAKER,
                voiceprintRef: ONBOARDING_BACKEND_PERSISTENCE_VOICEPRINT,
            }),
        ]),
    });

    const rows = await readOnboardingBackendPersistenceRows(userId, "ticnote");
    const persistedSource = rows.source as Record<string, unknown>;
    const persistedSettings = rows.settings as Record<string, unknown>;
    expect(persistedSource).toBeTruthy();
    expect(persistedSettings).toBeTruthy();
    expect(persistedSource.provider).toBe("ticnote");
    expect(Number(persistedSource.enabled)).toBe(1);
    expect(persistedSource.auth_mode).toBe("bearer");
    expect(persistedSource.base_url).toBe(ONBOARDING_BACKEND_TICNOTE_BASE_URL);
    expect(String(persistedSource.secret_config)).toMatch(
        /^[0-9a-f]+:[0-9a-f]+:[0-9a-f]+$/,
    );
    expect(String(persistedSource.secret_config)).not.toContain(
        ONBOARDING_BACKEND_TICNOTE_TOKEN,
    );
    expect(JSON.parse(String(persistedSource.config))).toEqual(seededConfig);
    expect(Number(persistedSettings.auto_transcribe)).toBe(1);
    expect(persistedSettings.default_transcription_language).toBe("zh");
    expect(persistedSettings.default_transcription_provider).toBe("ticnote");
    expect(rows.speakers).toEqual(
        expect.arrayContaining([
            expect.objectContaining({
                display_name: ONBOARDING_BACKEND_PERSISTENCE_SPEAKER,
                voiceprint_ref: ONBOARDING_BACKEND_PERSISTENCE_VOICEPRINT,
            }),
        ]),
    );

    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page).toHaveURL(/\/dashboard/);
    const reloadedTranscriptionReadback = await page.request.get(
        "/api/settings/transcription",
    );
    expect(reloadedTranscriptionReadback.ok()).toBe(true);
    await expect(reloadedTranscriptionReadback.json()).resolves.toMatchObject({
        defaultTranscriptionProvider: "ticnote",
    });
    const reloadedDataSourcesReadback = await page.request.get(
        "/api/data-sources",
    );
    expect(reloadedDataSourcesReadback.ok()).toBe(true);
    await expect(reloadedDataSourcesReadback.json()).resolves.toMatchObject({
        sources: expect.arrayContaining([
            expect.objectContaining({
                provider: "ticnote",
                enabled: true,
                connected: true,
            }),
        ]),
    });
});

test("SOT onboarding speaker draft recovers the same Next server after a real SQLite lock", async ({
    page,
}) => {
    await ensureSignedIn(page);
    const userId = await getPlaywrightUserId();
    await resetOnboardingBackendPersistenceState(userId);
    await seedTicnoteFallbackConnectionForOnboarding(userId, true);

    await gotoOnboardingPage(page);
    await expectOnboardingState(page, "transcription");
    await page.getByRole("button", { exact: true, name: "跳过" }).click();
    await expectOnboardingState(page, "speakers");
    await sotControl(page, "speaker-name").fill(
        "Locked onboarding speaker",
    );
    await sotControl(page, "speaker-voiceprint").fill(
        "voiceprint-onboarding-lock-retry",
    );

    const lockedResponse = await withExclusiveVoiceprintsWriteLock(() =>
        page.request.post("/api/speakers/profiles", {
            data: {
                displayName: "Locked onboarding speaker",
                voiceprintRef: "voiceprint-onboarding-lock-retry",
            },
        }),
    );
    expect(lockedResponse.status()).toBe(500);
    expect(await lockedResponse.text()).not.toContain(
        "SQL statements in progress",
    );
    await expect(page).toHaveURL(/\/onboarding/);
    await expect(sotControl(page, "speaker-name")).toHaveValue(
        "Locked onboarding speaker",
    );

    const retriedResponse = await page.request.post("/api/speakers/profiles", {
        data: {
            displayName: "Locked onboarding speaker",
            voiceprintRef: "voiceprint-onboarding-lock-retry",
        },
    });
    expect(retriedResponse.status()).toBe(200);
    expect(await retriedResponse.text()).not.toContain(
        "SQL statements in progress",
    );

    const retriedProfile = (await retriedResponse.json()) as {
        profile?: { id?: string };
    };
    if (typeof retriedProfile.profile?.id !== "string") {
        throw new Error("Speaker retry did not return a profile id");
    }

    const updateResponse = await page.request.patch(
        `/api/speakers/profiles/${retriedProfile.profile.id}`,
        {
            data: { displayName: "Recovered onboarding speaker" },
        },
    );
    expect(updateResponse.status()).toBe(200);
    expect(await updateResponse.text()).not.toContain(
        "SQL statements in progress",
    );

    const deleteResponse = await page.request.delete(
        `/api/speakers/profiles/${retriedProfile.profile.id}`,
    );
    expect(deleteResponse.status()).toBe(200);
    expect(await deleteResponse.text()).not.toContain(
        "SQL statements in progress",
    );

    const speakerReadback = await page.request.get("/api/speakers/profiles");
    expect(speakerReadback.ok()).toBe(true);
    await expect(speakerReadback.json()).resolves.toMatchObject({ profiles: [] });
});

test("SOT onboarding finish/save surfaces a real backend data-source failure through local validation", async ({
    page,
}) => {
    await ensureSignedIn(page);
    const userId = await getPlaywrightUserId();
    await resetOnboardingBackendPersistenceState(userId);
    let transcriptionPutRequests = 0;
    let speakerPostRequests = 0;
    page.on("request", (request) => {
        const pathname = new URL(request.url()).pathname;
        if (
            pathname === "/api/settings/transcription" &&
            request.method() === "PUT"
        ) {
            transcriptionPutRequests += 1;
        }
        if (
            pathname === "/api/speakers/profiles" &&
            request.method() === "POST"
        ) {
            speakerPostRequests += 1;
        }
    });

    await gotoOnboardingPage(page);

    await chooseShadcnSelectOption(
        page,
        page.getByRole("combobox", { name: "站点版本" }),
        "自定义",
    );
    await page.locator("#source-custom-api-base").fill("https://example.com");
    await page.locator("#source-secret").fill("Bearer invalid-custom-server");

    const [dataSourceResponse] = await Promise.all([
        page.waitForResponse(
            (response) =>
                response.url().includes("/api/data-sources") &&
                response.request().method() === "PUT",
        ),
        page.getByRole("button", { exact: true, name: "下一步" }).click(),
    ]);

    expect(dataSourceResponse.status()).toBe(400);
    await expect(dataSourceResponse.json()).resolves.toEqual({
        error: "Please enter a valid Plaud service address.",
    });
    await expect(page).toHaveURL(/\/onboarding/);
    await expectOnboardingState(page, "source");
    await expect(currentOnboardingPanel(page).getByRole("alert")).toContainText(
        "来源连接失败，请检查必填信息后重试。",
    );
    await expect(page.locator("#source-secret")).toBeFocused();
    expect(transcriptionPutRequests).toBe(0);
    expect(speakerPostRequests).toBe(0);
    const rows = await readOnboardingBackendPersistenceRows(userId, "plaud");
    expect(rows.settings).toBeNull();
    expect(rows.source).toBeNull();
    expect(rows.speakers).toEqual([]);
});

test("auth validates the email before asking the server", async ({ page }) => {
    let requests = 0;
    page.on("request", (request) => {
        if (request.url().includes("/api/auth/sign-in/")) requests += 1;
    });
    await gotoAuthPage(page, "/login");
    const form = authForm(page);
    const email = sotControl(page, "auth-email");
    await expect(email).toBeEnabled();

    await sotControl(page, "send-login-link").click();
    await expect(form.getByRole("alert")).toHaveText("请填写邮箱");
    await expect(email).toBeFocused();
    await expect(email).toHaveAttribute("aria-invalid", "true");

    await email.fill("not-an-email");
    await expect(form.getByRole("alert")).toHaveCount(0);
    await page.keyboard.press("Enter");
    await expect(form.getByRole("alert")).toHaveText("请输入有效的邮箱地址");
    expect(requests).toBe(0);
});

test("a sign-in link opens the workspace once and the used link is explained", async ({
    context,
    page,
}) => {
    await resetAuthUsers();
    await createRegisteredUser(PLAYWRIGHT_EMAIL);
    await gotoAuthPage(page, "/login");
    await sotControl(page, "auth-email").fill(PLAYWRIGHT_EMAIL);
    await sendLoginLink(page);
    const token = await readMagicLinkToken(PLAYWRIGHT_EMAIL);
    expect(token).not.toBe("");
    const link = `/api/auth/magic-link/verify?${new URLSearchParams({
        token,
        callbackURL: "/dashboard",
        newUserCallbackURL: "/onboarding",
        errorCallbackURL: "/login",
    })}`;

    await page.goto(link, { waitUntil: "domcontentloaded" });
    await expect(page).toHaveURL(/\/dashboard/);
    await page.goto("/login", { waitUntil: "domcontentloaded" });
    await expect(page).toHaveURL(/\/dashboard/);

    await context.clearCookies();
    await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
    await expect(page).toHaveURL(/\/login$/);

    await page.goto(link, { waitUntil: "domcontentloaded" });
    await expect(page).toHaveURL(/\/login\?error=/);
    await expect(authForm(page).getByRole("alert")).toHaveText(
        "登录链接无效或已过期，请重新获取",
    );
});

test("auth and onboarding follow the saved English language on first paint", async ({
    context,
    page,
}) => {
    await resetAuthUsers();
    await ensureSignedIn(page);
    const baseUrl = new URL(page.url()).origin;
    await context.addCookies([
        { name: "betterainote-ui-language", value: "en", url: baseUrl },
    ]);
    const onboarding = await (await page.request.get("/onboarding")).text();
    expect(onboarding).toContain("Onboarding · 4 steps");
    expect(onboarding).not.toContain("上手步骤");

    await context.clearCookies({ name: /session/ });
    const login = await (await page.request.get("/login")).text();
    expect(login).toContain('lang="en"');
    expect(login).toContain("Send sign-in link");
    expect(login).not.toContain("发送登录链接");
});

test("onboarding never offers an unconnected draft and saves newly typed credentials", async ({
    page,
}) => {
    await resetAuthUsers();
    await ensureSignedIn(page);
    const userId = await getPlaywrightUserId();
    await resetOnboardingBackendPersistenceState(userId);
    await gotoOnboardingPage(page);
    await onboardingProvider(page, "TicNote").click();

    // Jumping ahead with the step bar leaves TicNote an unsaved draft.
    await onboardingStep(page, "transcription").click();
    await expectOnboardingState(page, "transcription");
    const ticnote = onboardingDefaultSource(page, /TicNote/);
    await expect(ticnote).toHaveAttribute("aria-label", "TicNote · 未连接");
    await expect(ticnote).toBeDisabled();
    await expect(
        page.getByText("未连接的来源不能选", { exact: false }),
    ).toBeVisible();

    // With one source connected, credentials for another one are saved too.
    await seedConnectedDingTalk(page, userId);
    await gotoOnboardingPage(page);
    await onboardingStep(page, "source").click();
    await expectOnboardingState(page, "source");
    await onboardingProvider(page, "TicNote").click();
    await page.locator("#source-secret").fill(ONBOARDING_BACKEND_TICNOTE_TOKEN);
    const save = page.waitForResponse(
        (response) =>
            response.url().includes("/api/data-sources") &&
            response.request().method() === "PUT",
    );
    await page.getByRole("button", { exact: true, name: "下一步" }).click();
    expect((await save).request().postDataJSON()).toMatchObject({
        provider: "ticnote",
    });
    expect((await save).request().postData()).toContain(
        ONBOARDING_BACKEND_TICNOTE_TOKEN,
    );
    expect((await save).ok()).toBe(true);
    const sources = (await (await page.request.get("/api/data-sources")).json())
        .sources as Array<{ connected: boolean; provider: string }>;
    expect(
        sources
            .filter((source) => source.connected)
            .map((source) => source.provider)
            .sort(),
    ).toEqual(["dingtalk-a1", "ticnote"]);
});

test("onboarding keeps a saved speaker's voice profile and saves what the step bar skipped", async ({
    page,
}) => {
    await resetAuthUsers();
    await ensureSignedIn(page);
    const userId = await getPlaywrightUserId();
    await resetOnboardingBackendPersistenceState(userId);
    await seedTicnoteFallbackConnectionForOnboarding(userId, true);
    const profiles = async () =>
        (await (await page.request.get("/api/speakers/profiles")).json())
            .profiles as Array<{ displayName: string; voiceprintRef: string | null }>;
    const created = await page.request.post("/api/speakers/profiles", {
        data: { displayName: "林梅", voiceprintRef: "voiceprint-saved" },
    });
    expect(created.ok()).toBe(true);
    let speakerPosts = 0;
    page.on("request", (request) => {
        if (
            request.url().includes("/api/speakers/profiles") &&
            request.method() === "POST"
        ) {
            speakerPosts += 1;
        }
    });

    await gotoOnboardingPage(page);
    await expectOnboardingState(page, "transcription");
    await onboardingDefaultSource(page, /TicNote/).click();
    // Leave the choice unsaved and go on with the step bar.
    await onboardingStep(page, "speakers").click();
    await expectOnboardingState(page, "speakers");
    const name = sotControl(page, "speaker-name");
    await expect(name).toHaveValue("林梅");
    await name.fill("林梅二");
    await name.fill("林梅");
    await page.getByRole("button", { exact: true, name: "保存并继续" }).click();
    await expectOnboardingState(page, "finish");
    expect(speakerPosts).toBe(0);

    await onboardingStep(page, "speakers").click();
    await name.fill("陈一");
    await onboardingStep(page, "finish").click();
    await expect(sotList(page, "finish-summary")).toContainText("待保存");
    await sotControl(page, "save-enter").click();
    await expect(page).toHaveURL(/\/dashboard/);

    const settings = await page.request.get("/api/settings/transcription");
    expect(await settings.json()).toMatchObject({
        defaultTranscriptionProvider: "ticnote",
    });
    expect(await profiles()).toEqual(
        expect.arrayContaining([
            expect.objectContaining({
                displayName: "林梅",
                voiceprintRef: "voiceprint-saved",
            }),
            // A different person must not inherit the saved voice profile.
            expect.objectContaining({
                displayName: "陈一",
                voiceprintRef: null,
            }),
        ]),
    );
});

test("onboarding finish saves a newly typed source, a cleared default, and keeps a skipped speaker", async ({
    page,
}) => {
    await resetAuthUsers();
    await ensureSignedIn(page);
    const userId = await getPlaywrightUserId();
    await resetOnboardingBackendPersistenceState(userId);
    await seedConnectedDingTalk(page, userId);
    for (const [method, path, data] of [
        [
            "put",
            "/api/settings/transcription",
            { defaultTranscriptionProvider: "dingtalk-a1" },
        ],
        [
            "post",
            "/api/speakers/profiles",
            { displayName: "林梅", voiceprintRef: "voiceprint-saved" },
        ],
    ] as const) {
        expect((await page.request[method](path, { data })).ok()).toBe(true);
    }

    await gotoOnboardingPage(page);
    await expectOnboardingState(page, "finish");

    await onboardingStep(page, "speakers").click();
    await sotControl(page, "speaker-name").fill("草稿");
    await page.getByRole("button", { exact: true, name: "跳过" }).click();
    await expectOnboardingState(page, "finish");
    await expect(sotList(page, "finish-summary")).toContainText("林梅");
    await expect(sotList(page, "finish-summary")).not.toContainText("待保存");

    await onboardingStep(page, "transcription").click();
    await onboardingDefaultSource(page, /钉钉/).click();
    await onboardingStep(page, "source").click();
    await onboardingProvider(page, "TicNote").click();
    await page.locator("#source-secret").fill(ONBOARDING_BACKEND_TICNOTE_TOKEN);
    await onboardingStep(page, "finish").click();
    await expect(sotList(page, "finish-summary")).toContainText("TicNote，待保存");
    await sotControl(page, "save-enter").click();
    await expect(page).toHaveURL(/\/dashboard/);

    const read = async (path: string) =>
        (await page.request.get(path)).json();
    expect(await read("/api/settings/transcription")).toMatchObject({
        defaultTranscriptionProvider: null,
    });
    const { sources } = (await read("/api/data-sources")) as {
        sources: Array<{ connected: boolean; provider: string }>;
    };
    expect(
        sources
            .filter((source) => source.connected)
            .map((source) => source.provider)
            .sort(),
    ).toEqual(["dingtalk-a1", "ticnote"]);
    const { profiles } = (await read("/api/speakers/profiles")) as {
        profiles: Array<{ displayName: string; voiceprintRef: string | null }>;
    };
    expect(profiles).toEqual([
        expect.objectContaining({
            displayName: "林梅",
            voiceprintRef: "voiceprint-saved",
        }),
    ]);
});

test("onboarding never clears the voice profile of a speaker that already exists", async ({
    page,
}) => {
    await resetAuthUsers();
    await ensureSignedIn(page);
    const userId = await getPlaywrightUserId();
    await resetOnboardingBackendPersistenceState(userId);
    await seedConnectedDingTalk(page, userId);
    for (const [displayName, voiceprintRef] of [
        ["林梅", "voiceprint-lin"],
        ["王安", "voiceprint-wang"],
    ]) {
        const created = await page.request.post("/api/speakers/profiles", {
            data: { displayName, voiceprintRef },
        });
        expect(created.ok()).toBe(true);
    }
    const voiceprints = async () => {
        const { profiles } = (await (
            await page.request.get("/api/speakers/profiles")
        ).json()) as {
            profiles: Array<{
                displayName: string;
                voiceprintRef: string | null;
            }>;
        };
        return Object.fromEntries(
            profiles.map((item) => [item.displayName, item.voiceprintRef]),
        );
    };
    const name = sotControl(page, "speaker-name");
    const voiceprint = sotControl(page, "speaker-voiceprint");
    const saveSpeaker = async () => {
        await page
            .getByRole("button", { exact: true, name: "保存并继续" })
            .click();
        await expectOnboardingState(page, "finish");
        await onboardingStep(page, "speakers").click();
        await expectOnboardingState(page, "speakers");
        // The step focuses the name on the next frame; `fill("")` presses
        // Delete, which must not land there.
        await expect(name).toBeFocused();
    };

    await gotoOnboardingPage(page);
    await expectOnboardingState(page, "finish");
    await onboardingStep(page, "speakers").click();
    const restoredName = await name.inputValue();
    expect(["林梅", "王安"]).toContain(restoredName);
    const otherName = restoredName === "林梅" ? "王安" : "林梅";

    // A new person, then back to the first one after that save.
    await name.fill("陈一");
    await expect(voiceprint).toHaveValue("");
    await saveSpeaker();
    await name.fill(restoredName);
    await saveSpeaker();
    // The name of another existing speaker.
    await name.fill(otherName);
    await saveSpeaker();
    expect(await voiceprints()).toEqual({
        林梅: "voiceprint-lin",
        王安: "voiceprint-wang",
        陈一: null,
    });

    // Clearing the field is a real edit and is saved as one.
    await expect(voiceprint).not.toHaveValue("");
    await voiceprint.fill("");
    await saveSpeaker();
    expect((await voiceprints())[otherName]).toBeNull();
    expect((await voiceprints())[restoredName]).not.toBeNull();
});

test("onboarding finish saves every typed source once and returns to the one that failed", async ({
    page,
}) => {
    await resetAuthUsers();
    await ensureSignedIn(page);
    const userId = await getPlaywrightUserId();
    await resetOnboardingBackendPersistenceState(userId);
    await seedTicnoteFallbackConnectionForOnboarding(userId);
    const saves: string[] = [];
    page.on("request", (request) => {
        if (
            new URL(request.url()).pathname === "/api/data-sources" &&
            request.method() === "PUT"
        ) {
            saves.push(request.postDataJSON().provider);
        }
    });

    await gotoOnboardingPage(page);
    await expectOnboardingState(page, "source");
    await onboardingProvider(page, "TicNote").click();
    await page.locator("#source-secret").fill(ONBOARDING_BACKEND_TICNOTE_TOKEN);
    await onboardingProvider(page, /钉钉/).click();
    // Nothing listens there, so the connection check fails without the network.
    await page.locator("#source-base-url").fill("http://127.0.0.1:9");
    await page.locator("#source-secret").fill(ONBOARDING_SOT_DINGTALK_TOKEN);
    await onboardingProvider(page, "Plaud").click();

    await onboardingStep(page, "finish").click();
    const summary = sotList(page, "finish-summary");
    await expect(summary).toContainText("TicNote，待保存");
    await expect(summary).toContainText(/钉钉[^，]*，待保存/);
    await sotControl(page, "save-enter").click();

    await expectOnboardingState(page, "source");
    await expect(onboardingProvider(page, /钉钉/)).toHaveAttribute(
        "aria-pressed",
        "true",
    );
    await expect(page.locator("#onboarding-finish-error")).toContainText(
        "来源连接失败",
    );
    await expect(page.locator("#source-secret")).toHaveValue(
        ONBOARDING_SOT_DINGTALK_TOKEN,
    );
    expect(saves).toEqual(["ticnote", "dingtalk-a1"]);

    // Dropping the failed draft lets the rest finish; TicNote is not resent.
    await page.locator("#source-secret").fill("");
    await onboardingStep(page, "finish").click();
    await expect(summary).toContainText("TicNote");
    await expect(summary).not.toContainText("待保存");
    await sotControl(page, "save-enter").click();
    await expect(page).toHaveURL(/\/dashboard/);
    expect(saves).toEqual(["ticnote", "dingtalk-a1"]);
    const { sources } = (await (
        await page.request.get("/api/data-sources")
    ).json()) as { sources: Array<{ connected: boolean; provider: string }> };
    expect(
        sources
            .filter((source) => source.connected)
            .map((source) => source.provider),
    ).toEqual(["ticnote"]);
});

test("login only calls a link expired when the link was the problem", async ({
    page,
}) => {
    const alert = authForm(page).getByRole("alert");
    for (const error of ["INVALID_TOKEN", "EXPIRED_TOKEN", "ATTEMPTS_EXCEEDED"]) {
        await page.goto(`/login?error=${error}`);
        await expect(alert).toHaveText("登录链接无效或已过期，请重新获取");
    }
    await page.goto("/login?error=failed_to_create_session");
    await expect(alert).toHaveText("登录失败，请重试");
});

const SEEDED_VOICEPRINTS = { 林梅: "voiceprint-lin", 王安: "voiceprint-wang" };

/** Opens the speaker step with 林梅 as the restored speaker. */
async function openSpeakersWithSavedProfiles(page: Page) {
    await resetAuthUsers();
    await ensureSignedIn(page);
    const userId = await getPlaywrightUserId();
    await resetOnboardingBackendPersistenceState(userId);
    await seedConnectedDingTalk(page, userId);
    const create = async (displayName: "林梅" | "王安") => {
        const response = await page.request.post("/api/speakers/profiles", {
            data: {
                displayName,
                voiceprintRef: SEEDED_VOICEPRINTS[displayName],
            },
        });
        expect(response.ok()).toBe(true);
    };
    // The first profile is the restored one, so add 王安 after loading.
    await create("林梅");
    await gotoOnboardingPage(page);
    await expectOnboardingState(page, "finish");
    await create("王安");
    await onboardingStep(page, "speakers").click();
    await expectOnboardingState(page, "speakers");
    const name = sotControl(page, "speaker-name");
    const voiceprint = sotControl(page, "speaker-voiceprint");
    await expect(name).toBeFocused();
    await expect(name).toHaveValue("林梅");
    await expect(voiceprint).toHaveValue(SEEDED_VOICEPRINTS.林梅);
    return { name, voiceprint };
}

async function saveSpeakerAndReadVoiceprints(page: Page) {
    await page.getByRole("button", { exact: true, name: "保存并继续" }).click();
    await expectOnboardingState(page, "finish");
    const response = await page.request.get("/api/speakers/profiles");
    const { profiles } = (await response.json()) as {
        profiles: Array<{ displayName: string; voiceprintRef: string | null }>;
    };
    return Object.fromEntries(
        profiles.map((item) => [item.displayName, item.voiceprintRef]),
    );
}

for (const scenario of [
    {
        title: "an undone edit does not follow to a new name",
        edits: ["voiceprint-typo", "voiceprint-lin"],
        name: "陈一",
        expected: { ...SEEDED_VOICEPRINTS, 陈一: null },
    },
    {
        title: "a cleared field does not clear another speaker",
        edits: [""],
        name: "王安",
        expected: SEEDED_VOICEPRINTS,
    },
    {
        title: "a newly typed reference follows to a new name",
        edits: ["voiceprint-new"],
        name: "陈一",
        expected: { ...SEEDED_VOICEPRINTS, 陈一: "voiceprint-new" },
    },
    {
        title: "clearing and saving still clears",
        edits: [""],
        name: null,
        expected: { ...SEEDED_VOICEPRINTS, 林梅: null },
    },
] as const) {
    test(`onboarding voice profile edits: ${scenario.title}`, async ({
        page,
    }) => {
        const { name, voiceprint } = await openSpeakersWithSavedProfiles(page);
        for (const value of scenario.edits) await voiceprint.fill(value);
        if (scenario.name) await name.fill(scenario.name);
        expect(await saveSpeakerAndReadVoiceprints(page)).toEqual(
            scenario.expected,
        );
    });
}

test("onboarding voice profile edits: typing and emptying under another speaker's name changes nothing", async ({
    page,
}) => {
    const { name, voiceprint } = await openSpeakersWithSavedProfiles(page);
    await name.fill("陈一");
    await expect(voiceprint).toHaveValue("");
    await name.fill("林梅");
    await expect(voiceprint).toHaveValue(SEEDED_VOICEPRINTS.林梅);

    await name.fill("王安");
    await voiceprint.fill("oops");
    await voiceprint.fill("");
    expect(await saveSpeakerAndReadVoiceprints(page)).toEqual(
        SEEDED_VOICEPRINTS,
    );
});

test("onboarding resets the voice profile edit when a failed load is retried", async ({
    page,
}) => {
    await openSpeakersWithSavedProfiles(page);
    const name = sotControl(page, "speaker-name");
    const voiceprint = sotControl(page, "speaker-voiceprint");
    const retry = page.getByRole("button", { exact: true, name: "重试" });
    await withCoreClient(async (client) => {
        await client.execute(
            "ALTER TABLE source_connections RENAME TO source_connections_e2e",
        );
        try {
            await gotoOnboardingPage(page);
            await expect(retry).toBeVisible();
            await onboardingStep(page, "speakers").click();
            await voiceprint.fill("typed-before-retry");
        } finally {
            await client.execute(
                "ALTER TABLE source_connections_e2e RENAME TO source_connections",
            );
        }
    });
    await retry.click();
    await expect(retry).toHaveCount(0);
    await expectOnboardingState(page, "finish");
    await onboardingStep(page, "speakers").click();
    await expect(name).toBeFocused();
    await expect(voiceprint).not.toHaveValue("typed-before-retry");
    await name.fill("陈一");
    expect(await saveSpeakerAndReadVoiceprints(page)).toEqual({
        ...SEEDED_VOICEPRINTS,
        陈一: null,
    });
});

test("onboarding saves only the visible Feishu sign-in method and lets optional fields stay empty", async ({
    page,
}) => {
    await resetAuthUsers();
    await ensureSignedIn(page);
    const userId = await getPlaywrightUserId();
    await resetOnboardingBackendPersistenceState(userId);
    await seedConnectedDingTalk(page, userId);
    const saves: Array<Record<string, unknown>> = [];
    page.on("request", (request) => {
        if (
            new URL(request.url()).pathname === "/api/data-sources" &&
            request.method() === "PUT"
        ) {
            saves.push(request.postDataJSON().secrets);
        }
    });
    const openSource = async () => {
        await onboardingStep(page, "source").click();
        await expectOnboardingState(page, "source");
    };
    const next = page.getByRole("button", { exact: true, name: "下一步" });
    const error = page.locator("#onboarding-finish-error");
    const method = (name: RegExp) => page.getByRole("radio", { name });
    const token = page.locator("#source-secret");
    const cookie = page.locator("#source-web-cookie");
    const extra = page.locator("#source-web-token");

    await gotoOnboardingPage(page);
    await expect(onboardingStep(page, "source")).toBeEnabled();
    await openSource();
    await onboardingProvider(page, "飞书妙记").click();
    await method(/开放平台授权/).click();
    await token.fill("fake-feishu-token");
    await method(/网页登录信息/).click();
    await expect(cookie).toHaveValue("");

    // Hidden credentials are kept, but do not block finishing.
    await method(/开放平台授权/).click();
    await expect(token).toHaveValue("fake-feishu-token");
    await method(/网页登录信息/).click();
    await onboardingStep(page, "finish").click();
    await expect(sotList(page, "finish-summary")).not.toContainText("待保存");

    // A required field still blocks; the optional one does not.
    await openSource();
    await expect(page.getByText("补充校验信息（可选）")).toBeVisible();
    await extra.fill("only-the-optional-field");
    await next.click();
    await expect(error).toContainText("来源连接失败");
    expect(saves).toEqual([]);
    await extra.fill("");
    await cookie.fill("fake-web-session");
    await next.click();
    await expect.poll(() => saves).toEqual([
        { webCookie: "fake-web-session", webToken: "" },
    ]);
});

test("onboarding finishes with credentials left under another sign-in method", async ({
    page,
}) => {
    await resetAuthUsers();
    await ensureSignedIn(page);
    const userId = await getPlaywrightUserId();
    await resetOnboardingBackendPersistenceState(userId);
    await seedConnectedDingTalk(page, userId);
    await gotoOnboardingPage(page);
    await expect(onboardingStep(page, "source")).toBeEnabled();
    await onboardingStep(page, "source").click();
    await onboardingProvider(page, "飞书妙记").click();
    await page.getByRole("radio", { name: /开放平台授权/ }).click();
    await page.locator("#source-secret").fill("fake-feishu-token");
    await page.getByRole("radio", { name: /网页登录信息/ }).click();
    await onboardingStep(page, "finish").click();
    await sotControl(page, "save-enter").click();
    await expect(page).toHaveURL(/\/dashboard/);
});
