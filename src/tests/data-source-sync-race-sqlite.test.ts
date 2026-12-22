import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { type Client, createClient } from "@libsql/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// Real SQLite shards and a local HTTP upstream; nothing is mocked.
const testDir = mkdtempSync(path.join(tmpdir(), "betterainote-sync-race-"));
process.env.APP_URL = "http://127.0.0.1:3215";
process.env.BETTER_AUTH_SECRET = "0123456789abcdef".repeat(4);
process.env.ENCRYPTION_KEY = "0123456789abcdef".repeat(4);
process.env.DATABASE_PATH = path.join(testDir, "betterainote.db");
process.env.LOCAL_STORAGE_PATH = path.join(testDir, "storage");

const USER_ID = "user-1";

type Reply = (path: string, credential: string) => number | Promise<number>;

let core: Client;
let baseUrl = "";
let reply: Reply = () => 200;
let dataSources: typeof import("@/server/modules/data-sources");
let sync: typeof import("@/server/modules/sync/sync-recordings");
let encrypt: typeof import("@/lib/encryption").encrypt;

function answer(response: ServerResponse, status: number) {
    response.writeHead(status, { "Content-Type": "application/json" });
    response.end(
        JSON.stringify({
            biz: { hjList: [] },
            data_devices: [],
            data_file_list: [],
            status: 0,
        }),
    );
}

const upstream = createServer((request, response) => {
    const credential = String(
        request.headers["x-session-id"] ?? request.headers.authorization ?? "",
    );
    void Promise.resolve(reply(request.url ?? "", credential)).then((status) =>
        answer(response, status),
    );
});

async function applyBaseline(shard: string) {
    const suffix = shard === "core" ? "" : `-${shard}`;
    const client = createClient({
        url: pathToFileURL(path.join(testDir, `betterainote${suffix}.db`)).href,
    });
    const baseline = readFileSync(
        path.join(
            process.cwd(),
            `src/db/migrations/${shard}/0000_${shard}_baseline.sql`,
        ),
        "utf8",
    );
    for (const statement of baseline.split("--> statement-breakpoint")) {
        if (statement.trim()) await client.execute(statement);
    }
    return client;
}

async function connect(
    provider: "iflyrec" | "plaud",
    secrets: Record<string, string>,
) {
    const now = Date.now() - 60_000;
    await core.execute({
        sql: `INSERT INTO source_connections
                (id, user_id, provider, enabled, auth_mode, base_url, config,
                 secret_config, sync_status, created_at, updated_at)
              VALUES (?, ?, ?, 1, ?, ?, '{}', ?, 'idle', ?, ?)`,
        args: [
            provider,
            USER_ID,
            provider,
            provider === "plaud" ? "bearer" : "session-header",
            baseUrl,
            encrypt(JSON.stringify(secrets)),
            now,
            now,
        ],
    });
}

async function readState(provider: string) {
    const sources = await dataSources.getDataSourcesStateForUser(USER_ID);
    const source = sources.find((item) => item.provider === provider);
    if (!source) throw new Error(`Missing ${provider}`);
    const { connected, connectionStatus, lastSyncError, syncStatus } = source;
    return { connected, connectionStatus, lastSyncError, syncStatus };
}

const saveIflyrec = (sessionId: string) =>
    dataSources.saveDataSourceForUser(USER_ID, {
        baseUrl,
        config: {},
        enabled: true,
        provider: "iflyrec",
        secrets: { sessionId },
    });

describe("data source sync against concurrent changes", () => {
    beforeAll(async () => {
        core = await applyBaseline("core");
        for (const shard of ["library", "transcripts", "voiceprints", "search"])
            (await applyBaseline(shard)).close();
        await core.execute({
            sql: "INSERT INTO users (id, email, email_verified, created_at, updated_at) VALUES (?, 'race@example.test', 1, 0, 0)",
            args: [USER_ID],
        });
        await new Promise<void>((resolve) =>
            upstream.listen(0, "127.0.0.1", resolve),
        );
        baseUrl = `http://127.0.0.1:${(upstream.address() as AddressInfo).port}`;
        ({ encrypt } = await import("@/lib/encryption"));
        dataSources = await import("@/server/modules/data-sources");
        sync = await import("@/server/modules/sync/sync-recordings");
    }, 60_000);

    beforeEach(async () => {
        await core.execute("DELETE FROM source_connections");
        reply = () => 200;
    });

    afterAll(async () => {
        upstream.closeAllConnections();
        await new Promise((resolve) => upstream.close(resolve));
        core.close();
        rmSync(testDir, { force: true, recursive: true });
    });

    it("marks a refused sign-in as expired and a forbidden read as permission", async () => {
        await connect("iflyrec", { sessionId: "old" });
        reply = () => 401;
        await sync.syncRecordingsForUser(USER_ID);
        expect(await readState("iflyrec")).toMatchObject({
            connectionStatus: "expired",
            syncStatus: "error",
        });

        reply = () => 200;
        await sync.syncRecordingsForUser(USER_ID);
        expect(await readState("iflyrec")).toMatchObject({
            connectionStatus: "ready",
            syncStatus: "idle",
        });

        reply = () => 403;
        await sync.syncRecordingsForUser(USER_ID);
        expect(await readState("iflyrec")).toMatchObject({
            connectionStatus: "ready",
            lastSyncError: "permission-denied",
        });
    });

    it("leaves a source disconnected when its running sync then fails", async () => {
        await connect("iflyrec", { sessionId: "old" });
        reply = async () => {
            await dataSources.disconnectDataSourceForUser(USER_ID, {
                provider: "iflyrec",
            });
            return 401;
        };

        await sync.syncRecordingsForUser(USER_ID);

        expect(await readState("iflyrec")).toEqual({
            connected: false,
            connectionStatus: "ready",
            lastSyncError: null,
            syncStatus: "idle",
        });
    });

    it("reads a queued source with the sign-in saved while others ran", async () => {
        await connect("plaud", { bearerToken: "plaud" });
        await connect("iflyrec", { sessionId: "old" });
        let replaced = false;
        reply = async (_path, credential) => {
            if (credential.includes("plaud") && !replaced) {
                replaced = true;
                await saveIflyrec("new");
            }
            return credential === "old" ? 401 : 200;
        };

        await sync.syncRecordingsForUser(USER_ID);

        expect(replaced).toBe(true);
        expect(await readState("iflyrec")).toMatchObject({
            connected: true,
            connectionStatus: "ready",
            syncStatus: "idle",
        });
    });

    it("does not blame a sign-in that was replaced during its own sync", async () => {
        await connect("iflyrec", { sessionId: "old" });
        let replaced = false;
        reply = async (_path, credential) => {
            if (credential === "old" && !replaced) {
                replaced = true;
                await saveIflyrec("new");
            }
            return credential === "old" ? 401 : 200;
        };

        await sync.syncRecordingsForUser(USER_ID);

        expect(await readState("iflyrec")).toEqual({
            connected: true,
            connectionStatus: "ready",
            lastSyncError: null,
            syncStatus: "idle",
        });
    });

    it("keeps an expired source expired until a save proves the sign-in", async () => {
        await connect("iflyrec", { sessionId: "old" });
        reply = (_path, credential) => (credential === "new" ? 200 : 401);
        await sync.syncRecordingsForUser(USER_ID);

        await expect(saveIflyrec("")).rejects.toMatchObject({
            reason: "connection-rejected",
        });
        expect((await readState("iflyrec")).connectionStatus).toBe("expired");

        await saveIflyrec("new");
        expect(await readState("iflyrec")).toEqual({
            connected: true,
            connectionStatus: "ready",
            lastSyncError: null,
            syncStatus: "idle",
        });
    });
});
