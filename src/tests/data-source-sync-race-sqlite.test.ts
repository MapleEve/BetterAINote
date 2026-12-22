import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { type Client, createClient } from "@libsql/client";
import {
    afterAll,
    afterEach,
    beforeAll,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";
import { DATA_SOURCE_PROVIDERS } from "@/lib/data-sources/catalog";

vi.mock("@/lib/auth", () => ({
    auth: {
        api: { getSession: async () => ({ user: { id: "user-1" } }) },
    },
}));

// Real SQLite shards and a local HTTP upstream; only the session is mocked.
const testDir = mkdtempSync(path.join(tmpdir(), "betterainote-sync-race-"));
process.env.APP_URL = "http://127.0.0.1:3215";
process.env.BETTER_AUTH_SECRET = "0123456789abcdef".repeat(4);
process.env.ENCRYPTION_KEY = "0123456789abcdef".repeat(4);
process.env.DATABASE_PATH = path.join(testDir, "betterainote.db");
process.env.LOCAL_STORAGE_PATH = path.join(testDir, "storage");

const USER_ID = "user-1";

const UPSTREAM_TEXT = "upstream-private-reply";

type Answer = number | { body: Record<string, unknown>; status: number };
type Reply = (path: string, credential: string) => Answer | Promise<Answer>;
type Provider = (typeof DATA_SOURCE_PROVIDERS)[number];

const CONNECTIONS: Record<Provider, { authMode: string; secret: string }> = {
    "dingtalk-a1": { authMode: "device-signin", secret: "deviceCredential" },
    "feishu-minutes": {
        authMode: "oauth-device-flow",
        secret: "userAccessToken",
    },
    iflyrec: { authMode: "session-header", secret: "sessionId" },
    plaud: { authMode: "bearer", secret: "bearerToken" },
    ticnote: { authMode: "bearer", secret: "bearerToken" },
};

let core: Client;
let baseUrl = "";
let reply: Reply = () => 200;
let dataSources: typeof import("@/server/modules/data-sources");
let sync: typeof import("@/server/modules/sync/sync-recordings");
let encrypt: typeof import("@/lib/encryption").encrypt;

let requests: string[] = [];

function answer(response: ServerResponse, reply: Answer) {
    const { body, status } =
        typeof reply === "number"
            ? {
                  body: {
                      biz: { hjList: [] },
                      code: 0,
                      data: { items: [] },
                      data_devices: [],
                      data_file_list: [],
                      status: 0,
                  },
                  status: reply,
              }
            : reply;
    response.writeHead(status, { "Content-Type": "application/json" });
    response.end(JSON.stringify(body));
}

const upstream = createServer((request, response) => {
    const credential = String(
        request.headers["x-session-id"] ?? request.headers.authorization ?? "",
    );
    requests.push(request.url ?? "");
    void Promise.resolve(reply(request.url ?? "", credential)).then((result) =>
        answer(response, result),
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

async function connect(provider: Provider, credential: string) {
    const now = Date.now() - 60_000;
    const { authMode, secret } = CONNECTIONS[provider];
    await core.execute({
        sql: `INSERT INTO source_connections
                (id, user_id, provider, enabled, auth_mode, base_url, config,
                 secret_config, sync_status, created_at, updated_at)
              VALUES (?, ?, ?, 1, ?, ?, ?, ?, 'idle', ?, ?)`,
        args: [
            provider,
            USER_ID,
            provider,
            authMode,
            baseUrl,
            JSON.stringify(provider === "iflyrec" ? { bizId: "tjzs" } : {}),
            encrypt(JSON.stringify({ [secret]: credential })),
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
        config: { bizId: "tjzs" },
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
        // Some providers pin their official host; none may be reached here.
        const realFetch = globalThis.fetch;
        vi.stubGlobal("fetch", (input: string | URL, init?: RequestInit) => {
            const url = new URL(String(input));
            return realFetch(`${baseUrl}${url.pathname}${url.search}`, init);
        });
        ({ encrypt } = await import("@/lib/encryption"));
        dataSources = await import("@/server/modules/data-sources");
        sync = await import("@/server/modules/sync/sync-recordings");
    }, 60_000);

    beforeEach(async () => {
        for (const table of [
            "source_connections",
            "sync_worker_state",
            "user_settings",
        ])
            await core.execute(`DELETE FROM ${table}`);
        reply = () => 200;
        requests = [];
        vi.spyOn(console, "error").mockImplementation(() => {});
        vi.spyOn(console, "warn").mockImplementation(() => {});
        vi.spyOn(console, "info").mockImplementation(() => {});
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    afterAll(async () => {
        upstream.closeAllConnections();
        await new Promise((resolve) => upstream.close(resolve));
        core.close();
        vi.unstubAllGlobals();
        rmSync(testDir, { force: true, recursive: true });
    });

    it("marks a refused sign-in as expired and a forbidden read as permission", async () => {
        await connect("iflyrec", "old");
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
        await connect("iflyrec", "old");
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
        await connect("plaud", "plaud");
        await connect("iflyrec", "old");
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
        await connect("iflyrec", "old");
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
        await connect("iflyrec", "old");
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

    it("does not leave a source syncing when it can no longer be imported", async () => {
        await connect("plaud", "plaud");
        await connect("feishu-minutes", "token");
        reply = async (_path, credential) => {
            if (credential.includes("plaud")) {
                await core.execute(
                    "UPDATE source_connections SET auth_mode = 'web-reverse' WHERE provider = 'feishu-minutes'",
                );
            }
            return 200;
        };

        await sync.syncRecordingsForUser(USER_ID);

        expect((await readState("feishu-minutes")).syncStatus).toBe("idle");
        expect((await readState("plaud")).syncStatus).toBe("idle");
    });

    it("recovers a sync that was cut off when the app quit, even with auto sync off", async () => {
        const now = Date.now();
        await connect("iflyrec", "old");
        await core.execute({
            sql: "UPDATE source_connections SET sync_status = 'syncing', last_sync_started_at = ?",
            args: [now - 600_000],
        });
        await core.execute({
            sql: "INSERT INTO user_settings (id, user_id, auto_sync_enabled, created_at, updated_at) VALUES ('s1', ?, 0, ?, ?)",
            args: [USER_ID, now, now],
        });
        const setWorkerState = (heartbeatAt: number) =>
            core.execute({
                sql: `INSERT OR REPLACE INTO sync_worker_state
                        (id, user_id, is_running, last_heartbeat_at,
                         last_started_at, created_at, updated_at)
                      VALUES ('w1', ?, 1, ?, ?, ?, ?)`,
                args: [USER_ID, heartbeatAt, now - 600_000, now, now],
            });
        const { syncWorker } = await import("@/server/modules/sync/worker");

        // Another live process still owns this sync.
        await setWorkerState(Date.now());
        await syncWorker.trigger();
        expect((await readState("iflyrec")).syncStatus).toBe("syncing");

        // The process that owned it is gone.
        await setWorkerState(now - 600_000);
        await syncWorker.trigger();
        expect((await readState("iflyrec")).syncStatus).toBe("idle");
        expect(requests).toEqual([]);
    });

    it("saves an unchanged sign-in of a healthy source without going online", async () => {
        await connect("iflyrec", "same");
        await saveIflyrec("same");
        expect(requests).toEqual([]);
    });

    it.each([
        ["expired", `config = '{"bizId":"tjzs","connectionStatus":"expired"}'`],
        ["failed", "sync_status = 'error', last_sync_error = 'x'"],
    ])("verifies an unchanged sign-in again when the source %s", async (_state, change) => {
        await connect("iflyrec", "same");
        await core.execute(`UPDATE source_connections SET ${change}`);

        reply = () => 401;
        await expect(saveIflyrec("same")).rejects.toMatchObject({
            reason: "connection-rejected",
        });

        reply = () => 200;
        await saveIflyrec("same");
        expect(requests).toHaveLength(2);
        expect(await readState("iflyrec")).toEqual({
            connected: true,
            connectionStatus: "ready",
            lastSyncError: null,
            syncStatus: "idle",
        });
    });

    it("verifies any changed sign-in", async () => {
        await connect("iflyrec", "same");
        reply = (_path, credential) => (credential === "same" ? 200 : 401);
        await expect(saveIflyrec("changed")).rejects.toMatchObject({
            reason: "connection-rejected",
        });
        expect(requests).toHaveLength(1);
    });

    it("keeps an expired sign-in expired while the source is paused", async () => {
        await connect("iflyrec", "same");
        await core.execute(
            `UPDATE source_connections SET config = '{"bizId":"tjzs","connectionStatus":"expired"}'`,
        );
        await dataSources.saveDataSourceForUser(USER_ID, {
            baseUrl,
            enabled: false,
            provider: "iflyrec",
        });
        expect((await readState("iflyrec")).connectionStatus).toBe("expired");
    });

    it.each(
        DATA_SOURCE_PROVIDERS,
    )("keeps %s replies out of logs and the database", async (provider) => {
        const { POST: testRoute } = await import(
            "@/app/api/data-sources/test/route"
        );
        const body = {
            code: 99_991,
            error: UPSTREAM_TEXT,
            message: UPSTREAM_TEXT,
            msg: UPSTREAM_TEXT,
        };
        const { authMode, secret } = CONNECTIONS[provider];
        await connect(provider, "fake-credential");

        for (const status of [400, 200]) {
            // Plaud reads its device list again after a passing check.
            let deviceReads = 0;
            reply = (path) => {
                if (path === "/device/list" && status === 400) {
                    deviceReads += 1;
                    if (deviceReads === 1) return 200;
                }
                return { body, status };
            };
            await sync.syncRecordingsForUser(USER_ID);
            const response = await testRoute(
                new Request("http://localhost/api/data-sources/test", {
                    body: JSON.stringify({
                        authMode,
                        enabled: true,
                        provider,
                        secrets: { [secret]: "fake-credential" },
                    }),
                    method: "POST",
                }),
            );
            expect(response.ok).toBe(false);
            expect(await response.text()).not.toContain(UPSTREAM_TEXT);
        }

        const logged = JSON.stringify(
            vi
                .mocked(console.error)
                .mock.calls.map((call) =>
                    call.map((value) =>
                        value instanceof Error
                            ? `${value.message} ${value.stack}`
                            : value,
                    ),
                ),
        );
        const stored = JSON.stringify([
            (await core.execute("SELECT * FROM source_connections")).rows,
            (await core.execute("SELECT * FROM sync_worker_state")).rows,
        ]);
        expect(logged).not.toBe("[]");
        for (const text of [logged, stored]) {
            expect(text).not.toContain(UPSTREAM_TEXT);
            expect(text).not.toContain("fake-credential");
        }
    }, 30_000);
});
