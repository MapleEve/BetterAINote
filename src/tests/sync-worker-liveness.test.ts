import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { type Client, createClient } from "@libsql/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// Real SQLite core shard; no database mocks.
const testDir = mkdtempSync(path.join(tmpdir(), "betterainote-worker-live-"));
process.env.APP_URL = "http://127.0.0.1:3214";
process.env.BETTER_AUTH_SECRET = "0123456789abcdef".repeat(4);
process.env.DATABASE_PATH = path.join(testDir, "betterainote.db");
process.env.SYNC_WORKER_TICK_MS = "60000";

const NOW = new Date("2026-01-01T12:00:00.000Z");
let client: Client;
let workerState: typeof import("@/server/modules/sync/worker-state");

describe("sync worker liveness on real SQLite", () => {
    beforeAll(async () => {
        client = createClient({
            url: pathToFileURL(process.env.DATABASE_PATH as string).href,
        });
        await client.executeMultiple(
            readFileSync(
                path.join(
                    process.cwd(),
                    "src/db/migrations/core/0000_core_baseline.sql",
                ),
                "utf8",
            ),
        );
        for (const id of ["user-1", "user-2"]) {
            await client.execute({
                sql: "INSERT INTO users (id, email, created_at, updated_at) VALUES (?, ?, 0, 0)",
                args: [id, `${id}@example.com`],
            });
        }
        workerState = await import("@/server/modules/sync/worker-state");
    }, 60_000);

    beforeEach(async () => {
        await client.execute("DELETE FROM sync_worker_state");
    });

    afterAll(() => {
        client.close();
        rmSync(testDir, { force: true, recursive: true });
    });

    const beat = (userId: string, ageMs: number | null) =>
        workerState.upsertSyncWorkerStateForUsers([userId], {
            lastHeartbeatAt:
                ageMs === null ? null : new Date(NOW.getTime() - ageMs),
        });

    it("is not alive without any heartbeat", async () => {
        expect(await workerState.hasLiveSyncWorker(NOW)).toBe(false);
        await beat("user-1", null);
        expect(await workerState.hasLiveSyncWorker(NOW)).toBe(false);
    });

    it("expires after two worker ticks", async () => {
        await beat("user-1", 120_000);
        expect(await workerState.hasLiveSyncWorker(NOW)).toBe(true);
        await beat("user-1", 120_001);
        expect(await workerState.hasLiveSyncWorker(NOW)).toBe(false);
    });

    it("accepts the latest heartbeat of any user", async () => {
        await beat("user-1", 60 * 60 * 1000);
        await beat("user-2", 1_000);
        expect(await workerState.hasLiveSyncWorker(NOW)).toBe(true);
    });
});
