import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createClient, type Client } from "@libsql/client";
import { makeSignature } from "better-auth/crypto";
import { expect, type Browser, type Locator, type Page, test } from "@playwright/test";
import { ensureSignedIn } from "./helpers/auth";

type SpeakerProfile = {
    assignmentCount: number;
    createdAt: string;
    displayName: string;
    id: string;
    updatedAt: string;
    voiceprintRef: string | null;
};

type SpeakerProfilesResponse = {
    profiles: SpeakerProfile[];
};

const SPEAKER_PROFILES_ENDPOINT = "/api/speakers/profiles";
const RETRY_ENDPOINT = `${SPEAKER_PROFILES_ENDPOINT}/retry`;
const E2E_ROOT = path.resolve(
    process.env.PLAYWRIGHT_E2E_ROOT ?? path.join(process.cwd(), "tmp/e2e"),
);
const E2E_DATA_DIR = process.env.PLAYWRIGHT_E2E_DATA_DIR
    ? path.resolve(process.env.PLAYWRIGHT_E2E_DATA_DIR)
    : path.join(E2E_ROOT, "data");
const CORE_DB = process.env.DATABASE_PATH
    ? path.resolve(process.env.DATABASE_PATH)
    : path.join(E2E_DATA_DIR, "betterainote-e2e.db");

function deriveSiblingDatabasePath(databasePath: string, suffix: string) {
    const parsed = path.parse(databasePath);
    return path.join(
        parsed.dir,
        `${parsed.name}-${suffix}${parsed.ext || ".db"}`,
    );
}

const VOICEPRINTS_DB = deriveSiblingDatabasePath(CORE_DB, "voiceprints");
const SEARCH_DB = deriveSiblingDatabasePath(CORE_DB, "search");
const SPEAKER_SETTINGS_LABEL = /^(Speaker settings|说话人设置)$/;
const SAVED_SPEAKERS_LABEL = /^(Saved speakers|已保存的说话人)$/;
const SPEAKER_NAME_LABEL = /^(Speaker name|说话人名称)$/;
const ADD_SPEAKER_LABEL = /^(Add Speaker|添加说话人)$/;
const RETRY_LABEL = /^(Retry|重试)$/;
const RETRY_SPEAKER_UPDATE_LABEL =
    /^(Retry speaker profile update|重试说话人档案更新)$/;
const SAVE_LABEL = /^(Save|保存)$/;
const RENAME_LABEL = /^(Rename speaker|重命名说话人) /;
const DELETE_LABEL = /^(Delete speaker|删除说话人) /;
const CONFIRM_ACTION_LABEL = /^(Confirm action|确认操作)$/;
const CONFIRM_LABEL = /^(Confirm|确认)$/;
const COMMITTED_FOLLOWUP_ALERT =
    /^(The speaker profile was saved, but it still needs to finish updating\.|说话人档案已保存，但仍需完成更新。)$/;
const INVALID_RETRY_ERROR = "Invalid speaker profile retry operation";

function assertIsolatedDatabase(filePath: string) {
    const resolved = path.resolve(filePath);
    if (!resolved.startsWith(`${E2E_ROOT}${path.sep}`)) {
        throw new Error(`Refusing non-isolated E2E database: ${resolved}`);
    }
    if (!existsSync(path.join(E2E_ROOT, ".betterainote-e2e-root"))) {
        throw new Error(`Missing isolated E2E marker under ${E2E_ROOT}`);
    }
}

function databaseUrl(filePath: string) {
    assertIsolatedDatabase(filePath);
    return pathToFileURL(filePath).href;
}

async function getPlaywrightUserId() {
    assertIsolatedDatabase(CORE_DB);
    const core = createClient({ url: databaseUrl(CORE_DB) });
    try {
        const result = await core.execute({
            sql: "SELECT id FROM users WHERE email = ? LIMIT 1",
            args: ["playwright-admin@example.com"],
        });
        const userId = result.rows[0]?.id;
        if (typeof userId !== "string") {
            throw new Error("Playwright user not found");
        }
        return userId;
    } finally {
        await core.close();
    }
}

async function getSpeakerProfiles(page: Page): Promise<SpeakerProfile[]> {
    const response = await page.request.get(SPEAKER_PROFILES_ENDPOINT);
    expect(response.status()).toBe(200);
    const body = (await response.json()) as SpeakerProfilesResponse;
    expect(Array.isArray(body.profiles)).toBe(true);
    return body.profiles;
}

async function readSpeakerProfiles(userId: string, profileId: string) {
    const voiceprints = createClient({ url: databaseUrl(VOICEPRINTS_DB) });
    try {
        const result = await voiceprints.execute({
            sql: `
                SELECT id, display_name
                FROM speaker_profiles
                WHERE user_id = ? AND id = ?
            `,
            args: [userId, profileId],
        });
        return result.rows;
    } finally {
        await voiceprints.close();
    }
}

async function readSpeakerProfilesByName(userId: string, displayName: string) {
    const voiceprints = createClient({ url: databaseUrl(VOICEPRINTS_DB) });
    try {
        const result = await voiceprints.execute({
            sql: `
                SELECT id, display_name
                FROM speaker_profiles
                WHERE user_id = ? AND display_name = ?
                ORDER BY id ASC
            `,
            args: [userId, displayName],
        });
        return result.rows;
    } finally {
        await voiceprints.close();
    }
}

async function readSearchFollowups(userId: string, profileId: string) {
    const search = createClient({ url: databaseUrl(SEARCH_DB) });
    try {
        const [jobs, tombstones] = await Promise.all([
            search.execute({
                sql: `
                    SELECT action
                    FROM search_index_jobs
                    WHERE user_id = ? AND entity_type = 'speaker' AND entity_id = ?
                    ORDER BY created_at ASC
                `,
                args: [userId, profileId],
            }),
            search.execute({
                sql: `
                    SELECT entity_id
                    FROM search_tombstones
                    WHERE user_id = ? AND entity_type = 'speaker' AND entity_id = ?
                `,
                args: [userId, profileId],
            }),
        ]);
        return { jobs: jobs.rows, tombstones: tombstones.rows };
    } finally {
        await search.close();
    }
}

async function readSearchIdempotencyKeys(userId: string, profileId: string) {
    const search = createClient({ url: databaseUrl(SEARCH_DB) });
    try {
        const result = await search.execute({
            sql: `
                SELECT idempotency_key
                FROM search_index_jobs
                WHERE user_id = ? AND entity_type = 'speaker' AND entity_id = ?
                ORDER BY created_at ASC
            `,
            args: [userId, profileId],
        });
        return result.rows;
    } finally {
        await search.close();
    }
}

async function expireRetryAuthorization(
    userId: string,
    mutation: "create" | "update" | "delete",
    profileId: string,
) {
    const voiceprints = createClient({ url: databaseUrl(VOICEPRINTS_DB) });
    try {
        await voiceprints.execute({
            sql: `
                UPDATE speaker_profile_retry_authorizations
                SET expires_at = ?
                WHERE user_id = ? AND mutation = ? AND profile_id = ?
                  AND consumed_at IS NULL
            `,
            args: [Date.now() - 1, userId, mutation, profileId],
        });
    } finally {
        await voiceprints.close();
    }
}

async function acquireExclusiveLock(filePath: string): Promise<Client> {
    const lock = createClient({ url: databaseUrl(filePath) });
    await lock.execute("PRAGMA busy_timeout = 0");
    await lock.execute("BEGIN EXCLUSIVE");
    return lock;
}

async function releaseExclusiveLock(lock: Client | null) {
    if (!lock) {
        return;
    }

    try {
        await lock.execute("COMMIT");
    } finally {
        await lock.close();
    }
}

async function installSearchIndexFailure() {
    const search = createClient({ url: databaseUrl(SEARCH_DB) });
    const triggerName = `e2e_speaker_index_failure_${Date.now()}_${Math.random()
        .toString(36)
        .slice(2)}`;

    await search.execute(`
        CREATE TRIGGER ${triggerName}
        BEFORE INSERT ON search_index_jobs
        WHEN NEW.entity_type = 'speaker'
        BEGIN
            SELECT RAISE(ABORT, 'E2E search index failure');
        END
    `);

    return async () => {
        try {
            await search.execute(`DROP TRIGGER IF EXISTS ${triggerName}`);
        } finally {
            await search.close();
        }
    };
}

function savedSpeakersList(page: Page) {
    return page.getByRole("list", { name: SAVED_SPEAKERS_LABEL });
}

function speakerProfileRow(page: Page, name: string) {
    return savedSpeakersList(page)
        .getByRole("listitem")
        .filter({ has: page.getByText(name, { exact: true }) });
}

function speakerSettings(page: Page) {
    return page.getByLabel(SPEAKER_SETTINGS_LABEL);
}

function speakerProfileNameInput(page: Page, name: string) {
    return savedSpeakersList(page).getByLabel(
        new RegExp(`^(Speaker profile name: |说话人名称：)${name}$`),
    );
}

async function waitForSpeakerResponse(
    page: Page,
    method: string,
    pathname: string,
    status: number,
) {
    return page.waitForResponse((response) => {
        const url = new URL(response.url());
        return (
            response.request().method() === method &&
            url.pathname === pathname &&
            response.status() === status
        );
    });
}

async function retryCommittedFollowup(page: Page) {
    const alert = page.getByRole("alert").filter({
        has: page.getByText(COMMITTED_FOLLOWUP_ALERT, { exact: true }),
    });
    const retry = alert.getByRole("button", {
        name: RETRY_SPEAKER_UPDATE_LABEL,
        exact: true,
    });

    await expect(alert).toBeVisible();
    await expect(retry).toBeVisible();

    const retryResponse = waitForSpeakerResponse(
        page,
        "POST",
        RETRY_ENDPOINT,
        200,
    );
    await retry.click();
    const response = await retryResponse;
    expect(await response.json()).toEqual({ success: true });
    await expect(alert).toHaveCount(0);
}

async function expectInvalidRetryDescriptor(
    page: Page,
    retry: { mutation: "create" | "update" | "delete"; profileId: string },
) {
    const response = await page.request.post(RETRY_ENDPOINT, { data: retry });
    expect(response.status()).toBe(400);
    await expect(response.json()).resolves.toEqual({
        error: INVALID_RETRY_ERROR,
    });
}

async function createCrossUserPage(browser: Browser, suffix: string) {
    const userId = `e2e-speaker-retry-${suffix}`;
    const sessionToken = randomBytes(32).toString("base64url");
    const now = Date.now();
    const core = createClient({ url: databaseUrl(CORE_DB) });
    const secret = process.env.BETTER_AUTH_SECRET;
    if (!secret) {
        throw new Error("BETTER_AUTH_SECRET is required for cross-user E2E");
    }

    try {
        await core.batch(
            [
                {
                    sql: `
                        INSERT INTO users (
                            id, email, email_verified, is_anonymous, name,
                            created_at, updated_at
                        )
                        VALUES (?, ?, 0, 0, ?, ?, ?)
                    `,
                    args: [
                        userId,
                        `speaker-retry-${suffix}@example.com`,
                        "Speaker Retry Other User",
                        now,
                        now,
                    ],
                },
                {
                    sql: `
                        INSERT INTO sessions (
                            id, expires_at, token, user_id, created_at, updated_at
                        )
                        VALUES (?, ?, ?, ?, ?, ?)
                    `,
                    args: [
                        `e2e-session-${suffix}`,
                        now + 5 * 60 * 1000,
                        sessionToken,
                        userId,
                        now,
                        now,
                    ],
                },
            ],
            "write",
        );
    } finally {
        await core.close();
    }

    const context = await browser.newContext();
    const page = await context.newPage();
    const baseUrl =
        process.env.PLAYWRIGHT_BASE_URL?.trim() ||
        process.env.APP_URL?.trim() ||
        `http://127.0.0.1:${process.env.PLAYWRIGHT_E2E_PORT?.trim() || "3201"}`;
    await context.addCookies([
        {
            name: "better-auth.session_token",
            value: `${sessionToken}.${await makeSignature(sessionToken, secret)}`,
            url: baseUrl,
        },
    ]);
    const readback = await page.request.get(
        new URL(SPEAKER_PROFILES_ENDPOINT, baseUrl).toString(),
    );
    expect(readback.status()).toBe(200);
    await expect(readback.json()).resolves.toEqual({ profiles: [] });

    return { context, page };
}

test("speaker profile follow-up retry is idempotent across create, update, and delete", async ({
    browser,
    page,
}) => {
    let userId: string | null = null;
    let profileId: string | null = null;
    let retryToken: string | null = null;
    let lock: Client | null = null;
    let removeSearchIndexFailure: (() => Promise<void>) | null = null;
    let profileReadFailures = 0;
    const deleteStatuses: number[] = [];
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const originalName = `E2E Speaker ${suffix}`;
    const updatedName = `E2E Speaker Updated ${suffix}`;

    page.on("response", (response) => {
        const url = new URL(response.url());
        if (
            response.request().method() === "GET" &&
            url.pathname === SPEAKER_PROFILES_ENDPOINT &&
            response.status() === 500
        ) {
            profileReadFailures += 1;
        }

        if (!profileId) {
            return;
        }

        if (
            response.request().method() === "DELETE" &&
            url.pathname === `${SPEAKER_PROFILES_ENDPOINT}/${profileId}`
        ) {
            deleteStatuses.push(response.status());
        }
    });

    try {
        await ensureSignedIn(page);
        userId = await getPlaywrightUserId();

        lock = await acquireExclusiveLock(VOICEPRINTS_DB);
        const getFailure = waitForSpeakerResponse(
            page,
            "GET",
            SPEAKER_PROFILES_ENDPOINT,
            500,
        );
        await page.goto("/settings#voscript", { waitUntil: "domcontentloaded" });
        await getFailure;
        await expect.poll(() => profileReadFailures).toBe(2);

        const panel = speakerSettings(page);
        const getFailureAlert = panel.getByRole("alert").filter({
            hasText: /未能读取说话人档案|Speaker profiles could not be read/,
        });
        const getRetry = getFailureAlert.getByRole("button", {
            name: RETRY_LABEL,
            exact: true,
        });
        await expect(getFailureAlert).toBeVisible();
        await expect(getRetry).toBeVisible();

        await releaseExclusiveLock(lock);
        lock = null;
        const getRecovery = waitForSpeakerResponse(
            page,
            "GET",
            SPEAKER_PROFILES_ENDPOINT,
            200,
        );
        await getRetry.click();
        await getRecovery;
        await expect(getFailureAlert).toHaveCount(0);

        const newSpeakerName = panel.getByRole("textbox", {
            name: SPEAKER_NAME_LABEL,
            exact: true,
        });
        const addSpeaker = panel.getByRole("button", {
            name: ADD_SPEAKER_LABEL,
            exact: true,
        });
        await expect(panel).toBeVisible();

        removeSearchIndexFailure = await installSearchIndexFailure();
        await newSpeakerName.fill(originalName);
        const createFailure = waitForSpeakerResponse(
            page,
            "POST",
            SPEAKER_PROFILES_ENDPOINT,
            503,
        );
        await addSpeaker.click();
        const createResponse = await createFailure;
        const createBody = (await createResponse.json()) as {
            code?: string;
            retry?: { mutation?: string; profileId?: string };
        };
        expect(createBody).toMatchObject({
            code: "SPEAKER_PROFILE_WRITE_COMMITTED_INDEX_FOLLOWUP_FAILED",
            retry: { mutation: "create", profileId: expect.any(String) },
        });
        retryToken = createBody.retry?.profileId ?? null;
        expect(retryToken).toEqual(expect.any(String));
        if (!retryToken) {
            throw new Error("Create failure did not include a retry token");
        }

        const uncertainRetryResponse = await page.request.post(RETRY_ENDPOINT, {
            data: { mutation: "create", profileId: retryToken },
        });
        expect(uncertainRetryResponse.status()).toBe(503);
        await expect(uncertainRetryResponse.json()).resolves.toMatchObject({
            code: "SPEAKER_PROFILE_WRITE_COMMITTED_INDEX_FOLLOWUP_FAILED",
            retry: { mutation: "create", profileId: retryToken },
        });

        await expectInvalidRetryDescriptor(page, {
            mutation: "create",
            profileId: `${retryToken}forged`,
        });
        const crossUser = await createCrossUserPage(browser, suffix);
        try {
            await expectInvalidRetryDescriptor(crossUser.page, {
                mutation: "create",
                profileId: retryToken,
            });
        } finally {
            await crossUser.context.close();
        }

        await expect(speakerProfileRow(page, originalName)).toBeVisible();
        const createdProfiles = (await getSpeakerProfiles(page)).filter(
            (profile) => profile.displayName === originalName,
        );
        expect(createdProfiles).toHaveLength(1);
        profileId = createdProfiles[0]?.id ?? null;
        expect(profileId).toEqual(expect.any(String));
        if (!profileId) {
            throw new Error("Create readback did not include a profile id");
        }
        expect(await readSpeakerProfiles(userId, profileId)).toEqual([
            { id: profileId, display_name: originalName },
        ]);
        expect(await readSpeakerProfilesByName(userId, originalName)).toEqual([
            { id: profileId, display_name: originalName },
        ]);
        expect(createdProfiles).toEqual([
            expect.objectContaining({ id: profileId, displayName: originalName }),
        ]);

        await removeSearchIndexFailure();
        removeSearchIndexFailure = null;
        await retryCommittedFollowup(page);
        expect(await readSpeakerProfilesByName(userId, originalName)).toEqual([
            { id: profileId, display_name: originalName },
        ]);
        expect((await readSearchFollowups(userId, profileId)).jobs).toEqual([
            { action: "upsert" },
        ]);
        expect(await readSearchIdempotencyKeys(userId, profileId)).toEqual([
            { idempotency_key: expect.any(String) },
        ]);
        await expectInvalidRetryDescriptor(page, {
            mutation: "create",
            profileId: retryToken,
        });
        expect((await readSearchFollowups(userId, profileId)).jobs).toEqual([
            { action: "upsert" },
        ]);

        await speakerProfileRow(page, originalName)
            .getByRole("button", { name: RENAME_LABEL })
            .click();
        const profileName = speakerProfileNameInput(page, originalName);
        await expect(profileName).toBeFocused();

        removeSearchIndexFailure = await installSearchIndexFailure();
        await profileName.fill(updatedName);
        const updateFailure = waitForSpeakerResponse(
            page,
            "PATCH",
            `${SPEAKER_PROFILES_ENDPOINT}/${profileId}`,
            503,
        );
        await savedSpeakersList(page)
            .getByRole("button", { name: SAVE_LABEL, exact: true })
            .click();
        const updateResponse = await updateFailure;
        expect(await updateResponse.json()).toMatchObject({
            code: "SPEAKER_PROFILE_WRITE_COMMITTED_INDEX_FOLLOWUP_FAILED",
            retry: { mutation: "update", profileId: expect.any(String) },
        });

        await expect(speakerProfileRow(page, updatedName)).toBeVisible();
        expect(await readSpeakerProfiles(userId, profileId)).toEqual([
            { id: profileId, display_name: updatedName },
        ]);
        expect(await readSpeakerProfilesByName(userId, originalName)).toEqual([]);
        expect(await readSpeakerProfilesByName(userId, updatedName)).toEqual([
            { id: profileId, display_name: updatedName },
        ]);
        expect(
            (await getSpeakerProfiles(page)).filter(
                (profile) => profile.id === profileId,
            ),
        ).toEqual([
            expect.objectContaining({ id: profileId, displayName: updatedName }),
        ]);

        await removeSearchIndexFailure();
        removeSearchIndexFailure = null;
        await retryCommittedFollowup(page);
        expect(await readSpeakerProfiles(userId, profileId)).toEqual([
            { id: profileId, display_name: updatedName },
        ]);
        expect((await readSearchFollowups(userId, profileId)).jobs).toEqual([
            { action: "upsert" },
            { action: "upsert" },
        ]);

        const updatedRow = speakerProfileRow(page, updatedName);
        removeSearchIndexFailure = await installSearchIndexFailure();
        await updatedRow
            .getByRole("button", { name: DELETE_LABEL })
            .click();
        const confirmDialog = page.getByRole("dialog", {
            name: CONFIRM_ACTION_LABEL,
            exact: true,
        });
        await expect(confirmDialog).toContainText(updatedName);
        const deleteFailure = waitForSpeakerResponse(
            page,
            "DELETE",
            `${SPEAKER_PROFILES_ENDPOINT}/${profileId}`,
            503,
        );
        await confirmDialog
            .getByRole("button", { name: CONFIRM_LABEL, exact: true })
            .click();
        const deleteResponse = await deleteFailure;
        expect(await deleteResponse.json()).toMatchObject({
            code: "SPEAKER_PROFILE_WRITE_COMMITTED_INDEX_FOLLOWUP_FAILED",
            retry: { mutation: "delete", profileId: expect.any(String) },
        });

        await expect(speakerProfileRow(page, updatedName)).toHaveCount(0);
        expect(await readSpeakerProfiles(userId, profileId)).toEqual([]);
        expect(
            (await getSpeakerProfiles(page)).filter(
                (profile) => profile.id === profileId,
            ),
        ).toEqual([]);

        await removeSearchIndexFailure();
        removeSearchIndexFailure = null;
        await retryCommittedFollowup(page);
        expect(deleteStatuses).toEqual([503]);
        expect(await readSearchFollowups(userId, profileId)).toEqual({
            jobs: [{ action: "upsert" }, { action: "upsert" }, { action: "delete" }],
            tombstones: [{ entity_id: profileId }],
        });
    } finally {
        if (removeSearchIndexFailure) {
            await removeSearchIndexFailure();
        }
        await releaseExclusiveLock(lock);
        if (profileId) {
            const remaining = await readSpeakerProfiles(userId ?? "", profileId);
            if (remaining.length > 0) {
                const cleanupResponse = await page.request.delete(
                    `${SPEAKER_PROFILES_ENDPOINT}/${profileId}`,
                );
                expect(cleanupResponse.status()).toBe(200);
            }
        }
    }
});

test("speaker profile retry rejects a durably expired authorization", async ({
    page,
}) => {
    let userId: string | null = null;
    let profileId: string | null = null;
    let removeSearchIndexFailure: (() => Promise<void>) | null = null;
    const profileName = `E2E Expired Speaker ${Date.now()}-${Math.random()
        .toString(36)
        .slice(2, 8)}`;

    try {
        await ensureSignedIn(page);
        userId = await getPlaywrightUserId();
        await page.goto("/settings#voscript", { waitUntil: "domcontentloaded" });

        const panel = speakerSettings(page);
        const newSpeakerName = panel.getByRole("textbox", {
            name: SPEAKER_NAME_LABEL,
            exact: true,
        });
        const addSpeaker = panel.getByRole("button", {
            name: ADD_SPEAKER_LABEL,
            exact: true,
        });

        removeSearchIndexFailure = await installSearchIndexFailure();
        await newSpeakerName.fill(profileName);
        const createFailure = waitForSpeakerResponse(
            page,
            "POST",
            SPEAKER_PROFILES_ENDPOINT,
            503,
        );
        await addSpeaker.click();
        const failure = await createFailure;
        const body = (await failure.json()) as {
            retry?: { mutation?: string; profileId?: string };
        };
        const retry = body.retry;
        if (
            retry?.mutation !== "create" ||
            typeof retry.profileId !== "string" ||
            !retry.profileId
        ) {
            throw new Error("Create failure did not include a retry token");
        }

        const profiles = (await getSpeakerProfiles(page)).filter(
            (profile) => profile.displayName === profileName,
        );
        expect(profiles).toHaveLength(1);
        profileId = profiles[0]?.id ?? null;
        if (!profileId || !userId) {
            throw new Error("Create failure did not persist its profile");
        }

        await expireRetryAuthorization(userId, "create", profileId);
        await expectInvalidRetryDescriptor(page, {
            mutation: "create",
            profileId: retry.profileId,
        });
    } finally {
        if (removeSearchIndexFailure) {
            await removeSearchIndexFailure();
        }
        if (profileId) {
            const cleanupResponse = await page.request.delete(
                `${SPEAKER_PROFILES_ENDPOINT}/${profileId}`,
            );
            expect(cleanupResponse.status()).toBe(200);
        }
    }
});

/** The dialog may move the focus once more when it stops being busy. */
async function expectSettledFocus(page: Page, target: Locator) {
    // A closing confirm dialog hands the focus back shortly after it is gone.
    await expect(page.getByRole("dialog")).toHaveCount(1);
    await expect(page.getByRole("dialog")).toHaveAttribute(
        "aria-busy",
        "false",
    );
    await page.waitForTimeout(300);
    await expect(target).toBeFocused();
}

test("Escape during a pending rename keeps the settings dialog and the focus", async ({
    page,
}) => {
    await ensureSignedIn(page);
    const name = `E2E Escape Speaker ${Date.now()}`;
    const created = await page.request.post(SPEAKER_PROFILES_ENDPOINT, {
        data: { displayName: name },
    });
    expect(created.ok()).toBe(true);
    const profile = (await getSpeakerProfiles(page)).find(
        (item) => item.displayName === name,
    );
    if (!profile) throw new Error("Speaker profile was not created");
    const endpoint = `${SPEAKER_PROFILES_ENDPOINT}/${profile.id}`;

    try {
        let finish = () => {};
        const pending = new Promise<void>((resolve) => {
            finish = resolve;
        });
        await page.route(`**${endpoint}`, async (route) => {
            if (route.request().method() === "PATCH") await pending;
            await route.continue();
        });
        await page.goto("/settings#voscript", { waitUntil: "domcontentloaded" });
        const dialog = page.getByRole("dialog");
        await speakerProfileRow(page, name)
            .getByRole("button", { name: RENAME_LABEL })
            .click();
        const input = speakerProfileNameInput(page, name);
        await input.fill(`${name} renamed`);
        const sent = page.waitForRequest(
            (request) => request.method() === "PATCH",
        );
        await input.press("Enter");
        await sent;

        await page.keyboard.press("Escape");
        await expect(dialog).toBeVisible();
        await expect(input).toBeFocused();

        finish();
        const renamedRow = speakerProfileRow(page, `${name} renamed`);
        await expect(renamedRow).toBeVisible();
        await expectSettledFocus(
            page,
            renamedRow.getByRole("button", { name: RENAME_LABEL }),
        );
        await page.keyboard.press("Escape");
        await expect(dialog).toHaveCount(0);
    } finally {
        await page.unrouteAll({ behavior: "ignoreErrors" });
        await page.request.delete(endpoint);
    }
});

test("adding and deleting a speaker leaves the focus in the list", async ({
    page,
}) => {
    await ensureSignedIn(page);
    for (const profile of await getSpeakerProfiles(page)) {
        await page.request.delete(`${SPEAKER_PROFILES_ENDPOINT}/${profile.id}`);
    }
    await page.goto("/settings#voscript", { waitUntil: "domcontentloaded" });
    const panel = speakerSettings(page);
    const newName = panel.getByRole("textbox", {
        name: SPEAKER_NAME_LABEL,
        exact: true,
    });
    const names = ["E2E Focus A", "E2E Focus B"];

    try {
        for (const name of names) {
            await newName.fill(name);
            await panel
                .getByRole("button", { name: ADD_SPEAKER_LABEL, exact: true })
                .click();
            await expect(speakerProfileRow(page, name)).toBeVisible();
            await expectSettledFocus(page, newName);
            await expect(newName).toHaveValue("");
        }

        const remove = async (row: Locator) => {
            await row.getByRole("button", { name: DELETE_LABEL }).press("Enter");
            await page
                .getByRole("dialog", { name: CONFIRM_ACTION_LABEL, exact: true })
                .getByRole("button", { name: CONFIRM_LABEL, exact: true })
                .press("Enter");
            await expect(row).toHaveCount(0);
        };
        const rows = savedSpeakersList(page).getByRole("listitem");
        const texts = await rows.allTextContents();
        const [first, second] = texts[0]?.includes(names[0] ?? "")
            ? names
            : [...names].reverse();
        await remove(speakerProfileRow(page, first ?? ""));
        await expectSettledFocus(
            page,
            speakerProfileRow(page, second ?? "").getByRole("button", {
                name: RENAME_LABEL,
            }),
        );

        await remove(speakerProfileRow(page, second ?? ""));
        await expectSettledFocus(
            page,
            panel.getByRole("heading", { name: /^(Speaker Profiles|说话人档案)$/ }),
        );
    } finally {
        for (const profile of await getSpeakerProfiles(page)) {
            await page.request.delete(
                `${SPEAKER_PROFILES_ENDPOINT}/${profile.id}`,
            );
        }
    }
});

test("renaming and deleting a voiceprint leaves the focus in the list", async ({
    page,
}) => {
    await ensureSignedIn(page);
    // The voiceprints live in the connected service, which this stands in for.
    let voiceprints = ["vp-a", "vp-b"].map((id) => ({
        createdAt: null,
        displayName: `Voice ${id}`,
        id,
        sampleCount: 2,
        updatedAt: null,
    }));
    await page.route("**/api/voiceprints**", async (route) => {
        const request = route.request();
        const id = new URL(request.url()).pathname.split("/")[3];
        if (request.method() === "PATCH") {
            const { displayName } = request.postDataJSON();
            voiceprints = voiceprints.map((item) =>
                item.id === id ? { ...item, displayName } : item,
            );
        }
        if (request.method() === "DELETE") {
            voiceprints = voiceprints.filter((item) => item.id !== id);
        }
        if (request.method() !== "GET") {
            await new Promise((resolve) => setTimeout(resolve, 250));
        }
        await route.fulfill({ json: { available: true, voiceprints } });
    });
    await page.goto("/settings#voscript", { waitUntil: "domcontentloaded" });
    const list = page.getByRole("list", {
        name: /^(Remote voiceprints|远端声纹)$/,
    });
    const row = (name: string) =>
        list
            .getByRole("listitem")
            .filter({ has: page.getByText(name, { exact: true }) });
    const rename = /^(Rename voiceprint|重命名声纹) /;

    await row("Voice vp-a").getByRole("button", { name: rename }).click();
    await list.getByRole("textbox").fill("Voice renamed");
    await list.getByRole("button", { name: SAVE_LABEL, exact: true }).click();
    await expect(row("Voice renamed")).toBeVisible();
    await expectSettledFocus(
        page,
        row("Voice renamed").getByRole("button", { name: rename }),
    );

    for (const [name, target] of [
        [
            "Voice renamed",
            row("Voice vp-b").getByRole("button", { name: rename }),
        ],
        [
            "Voice vp-b",
            page.getByRole("heading", { name: /^(Voiceprints|声纹库)$/ }),
        ],
    ] as const) {
        await row(name)
            .getByRole("button", { name: /^(Delete voiceprint|删除声纹) / })
            .click();
        await page
            .getByRole("dialog", { name: CONFIRM_ACTION_LABEL, exact: true })
            .getByRole("button", { name: CONFIRM_LABEL, exact: true })
            .click();
        await expect(row(name)).toHaveCount(0);
        await expectSettledFocus(page, target);
    }
});

test("a save leaves the focus where the user has moved it", async ({
    page,
}) => {
    await ensureSignedIn(page);
    for (const profile of await getSpeakerProfiles(page)) {
        await page.request.delete(`${SPEAKER_PROFILES_ENDPOINT}/${profile.id}`);
    }
    for (const displayName of ["E2E Move A", "E2E Move B", "E2E Move C"]) {
        const created = await page.request.post(SPEAKER_PROFILES_ENDPOINT, {
            data: { displayName },
        });
        expect(created.ok()).toBe(true);
    }
    // Long enough to move on before the answer arrives.
    await page.route("**/api/speakers/profiles**", async (route) => {
        if (route.request().method() !== "GET") {
            await new Promise((resolve) => setTimeout(resolve, 900));
        }
        await route.continue();
    });

    try {
        await page.goto("/settings#voscript", {
            waitUntil: "domcontentloaded",
        });
        const panel = speakerSettings(page);
        const newName = panel.getByRole("textbox", {
            name: SPEAKER_NAME_LABEL,
            exact: true,
        });
        const items = savedSpeakersList(page).getByRole("listitem");
        await expect(items).toHaveCount(3);
        const [first, second, third] = (await items.allTextContents()).map(
            (text) => text.match(/E2E Move [ABC]/)?.[0] ?? "",
        ) as [string, string, string];
        const rename = (name: string) =>
            speakerProfileRow(page, name).getByRole("button", {
                name: RENAME_LABEL,
            });

        // Adding, with another row open.
        await rename(third).click();
        const draft = speakerProfileNameInput(page, third);
        await newName.fill("E2E Move D");
        await panel
            .getByRole("button", { name: ADD_SPEAKER_LABEL, exact: true })
            .click();
        await draft.focus();
        // Collapses the selection that opening the row has made.
        await page.keyboard.press("ArrowRight");
        await page.keyboard.type(" typed");
        await expect(speakerProfileRow(page, "E2E Move D")).toBeVisible();
        await expectSettledFocus(page, draft);
        await expect(draft).toHaveValue(`${third} typed`);

        // Renaming, then going back to the open row.
        await rename(first).click();
        const firstInput = speakerProfileNameInput(page, first);
        await firstInput.fill(`${first} new`);
        await firstInput.press("Enter");
        await draft.focus();
        await expect(speakerProfileRow(page, `${first} new`)).toBeVisible();
        await expectSettledFocus(page, draft);

        // Deleting the row above the open one goes to its field.
        const above = speakerProfileRow(page, second);
        await above.getByRole("button", { name: DELETE_LABEL }).click();
        await page
            .getByRole("dialog", { name: CONFIRM_ACTION_LABEL, exact: true })
            .getByRole("button", { name: CONFIRM_LABEL, exact: true })
            .click();
        await expect(above).toHaveCount(0);
        await expectSettledFocus(page, draft);
        await expect(draft).toHaveValue(`${third} typed`);
    } finally {
        await page.unrouteAll({ behavior: "ignoreErrors" });
        for (const profile of await getSpeakerProfiles(page)) {
            await page.request.delete(
                `${SPEAKER_PROFILES_ENDPOINT}/${profile.id}`,
            );
        }
    }
});
