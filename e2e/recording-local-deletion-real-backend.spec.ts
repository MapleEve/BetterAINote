import { existsSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { type Client, createClient } from "@libsql/client";
import { expect, type Page, test } from "@playwright/test";
import { ensureSignedIn } from "./helpers/auth";

const E2E_ROOT = path.resolve(
    process.env.PLAYWRIGHT_E2E_ROOT ?? path.join(process.cwd(), "tmp/e2e"),
);
const STORAGE = path.resolve(
    process.env.PLAYWRIGHT_E2E_STORAGE_DIR ?? path.join(E2E_ROOT, "storage"),
);
const CORE_DB = path.resolve(
    process.env.DATABASE_PATH ??
        path.join(E2E_ROOT, "data", "betterainote-e2e.db"),
);
const SOURCE_PREFIX = "e2e-local-deletion";
const TITLES = ["Deletion first", "Deletion second", "Deletion third"];

for (const target of [CORE_DB, STORAGE]) {
    if (!target.startsWith(`${E2E_ROOT}${path.sep}`)) {
        throw new Error(`Refusing to use non-E2E path: ${target}`);
    }
}

async function withDatabase<T>(
    shard: "" | "library" | "voiceprints",
    run: (client: Client) => Promise<T>,
) {
    const { dir, name, ext } = path.parse(CORE_DB);
    const file = path.join(dir, `${name}${shard ? `-${shard}` : ""}${ext}`);
    const client = createClient({ url: pathToFileURL(file).href });
    try {
        await client.execute("PRAGMA busy_timeout = 2000");
        return await run(client);
    } finally {
        client.close();
    }
}

let userId = "";
let ids: string[] = [];
let savedDisplay: {
    recordingListSortOrder: string;
    uiLanguage: string;
} | null = null;

const audioFile = (id: string) => path.join(STORAGE, userId, `${id}.mp3`);

async function removeSeed() {
    await withDatabase("library", (client) =>
        client.execute({
            sql: "DELETE FROM recordings WHERE source_recording_id LIKE ?",
            args: [`${SOURCE_PREFIX}%`],
        }),
    );
    for (const id of ids) await rm(audioFile(id), { force: true });
}

test.beforeEach(async ({ page }) => {
    await ensureSignedIn(page);
    const saved = await page.request.get("/api/settings/display");
    if (saved.ok()) {
        const body = (await saved.json()) as {
            recordingListSortOrder?: string;
            uiLanguage?: string;
        };
        savedDisplay = {
            recordingListSortOrder: body.recordingListSortOrder ?? "newest",
            uiLanguage: body.uiLanguage ?? "zh-CN",
        };
    }
    await page.request.put("/api/settings/display", {
        data: { uiLanguage: "en", recordingListSortOrder: "newest" },
    });
    userId = await withDatabase("", async (client) => {
        const result = await client.execute(
            "SELECT id FROM users WHERE email = 'playwright-admin@example.com'",
        );
        return String(result.rows[0]?.id);
    });
    // Recording ids are never reused, exactly like in the product.
    ids = TITLES.map((_, index) => `${SOURCE_PREFIX}-${Date.now()}-${index}`);
    await mkdir(path.join(STORAGE, userId), { recursive: true });
    for (const [index, id] of ids.entries()) {
        const start = Date.now() + 3_600_000 - index * 60_000;
        await writeFile(audioFile(id), "synthetic audio");
        await withDatabase("library", (client) =>
            client.execute({
                sql: `INSERT INTO recordings (id, user_id, source_provider, source_recording_id,
                    provider_device_id, filename, duration, start_time, end_time, storage_path, upstream_deleted)
                    VALUES (?, ?, 'ticnote', ?, '', ?, 1000, ?, ?, ?, 1)`,
                args: [
                    id,
                    userId,
                    id,
                    TITLES[index],
                    start,
                    start + 1000,
                    `${userId}/${id}.mp3`,
                ],
            }),
        );
    }
});

test.afterEach(async ({ page }) => {
    try {
        await page.request.put("/api/settings/display", {
            data: savedDisplay ?? {
                uiLanguage: "zh-CN",
                recordingListSortOrder: "newest",
            },
        });
    } finally {
        savedDisplay = null;
        await removeSeed();
    }
});

const row = (page: Page, index: number) =>
    page.locator(`[data-recording-id="${ids[index]}"]`);

async function openDeleteDialog(page: Page) {
    await page.getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name: /Delete local copy/ }).click();
    const dialog = page.getByRole("dialog", { name: "Delete local copy?" });
    await expect(dialog).toBeVisible();
    return dialog;
}

function countDeletes(page: Page) {
    const requests: string[] = [];
    page.on("request", (request) => {
        if (request.method() === "DELETE") requests.push(request.url());
    });
    return requests;
}

test("dashboard sends one request for repeated clicks and continues with a neighbour", async ({
    page,
}) => {
    const deletes = countDeletes(page);
    await page.goto("/dashboard");
    await row(page, 1).click();
    const dialog = await openDeleteDialog(page);
    await dialog
        .getByRole("button", { name: "Delete permanently" })
        .evaluate((button: HTMLButtonElement) => {
            button.click();
            button.click();
        });
    await expect(dialog).toBeHidden();
    await expect(row(page, 2)).toHaveAttribute("aria-current", "true");
    await expect(row(page, 1)).toHaveCount(0);
    expect(deletes).toHaveLength(1);
    expect(existsSync(audioFile(ids[1]))).toBe(false);
    expect(existsSync(audioFile(ids[2]))).toBe(true);

    await page.reload();
    await expect(row(page, 0)).toBeVisible();
    await expect(row(page, 1)).toHaveCount(0);
});

test("dashboard reports unfinished cleanup, retries it and removes the recording", async ({
    page,
}) => {
    await page.goto(`/dashboard?recording=${ids[0]}`);
    await expect(row(page, 0)).toHaveAttribute("aria-current", "true");
    const dialog = await openDeleteDialog(page);

    await withDatabase("voiceprints", async (lock) => {
        await lock.execute("BEGIN EXCLUSIVE");
        await dialog
            .getByRole("button", { name: "Delete permanently" })
            .click();
        await expect(dialog.getByRole("alert")).toContainText(
            "some local files aren't cleaned up yet",
        );
        await lock.execute("ROLLBACK");
    });

    await dialog.getByRole("button", { name: "Retry" }).click();
    await expect(dialog).toBeHidden();
    await expect(row(page, 1)).toBeVisible();
    await expect(row(page, 0)).toHaveCount(0);
    expect(existsSync(audioFile(ids[0]))).toBe(false);
});

test("dashboard keeps a recording whose audio path is not allowed and explains it in the dialog", async ({
    page,
}) => {
    await withDatabase("library", (client) =>
        client.execute({
            sql: "UPDATE recordings SET storage_path = ? WHERE id = ?",
            args: [`${userId}/../outside.mp3`, ids[1]],
        }),
    );
    await page.goto("/dashboard");
    await row(page, 1).click();
    const dialog = await openDeleteDialog(page);
    await dialog.getByRole("button", { name: "Delete permanently" }).click();
    await expect(dialog.getByRole("alert")).toContainText(
        "outside your storage folder. Nothing was deleted.",
    );
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(
        page.getByRole("button", { name: "More actions" }),
    ).toBeFocused();
    await expect(row(page, 1)).toHaveAttribute("aria-current", "true");
    await page.reload();
    await expect(row(page, 1)).toBeVisible();
});
