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
let library: Client;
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
        library = await applyBaseline("library");
        for (const shard of ["transcripts", "voiceprints", "search"])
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
        await library.execute("DELETE FROM recordings");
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
        library.close();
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

    async function readSyncTimes(provider: string) {
        const { rows } = await core.execute({
            sql: `SELECT last_sync, last_sync_finished_at, sync_status, enabled
                  FROM source_connections WHERE provider = ?`,
            args: [provider],
        });
        return rows[0];
    }

    async function importedIds() {
        const { rows } = await library.execute(
            "SELECT source_recording_id AS id, upstream_deleted AS gone FROM recordings ORDER BY id",
        );
        return rows.map((row) => `${row.id}${row.gone ? " (gone)" : ""}`);
    }

    const iflyrecOrders = (...ids: string[]) => ({
        body: {
            biz: {
                hjList: ids.map((orderId) => ({
                    createTime: 1_760_000_000_000,
                    orderId,
                    orderName: orderId,
                    originAudioId: "a",
                })),
            },
        },
        status: 200,
    });

    it("lets a new account be read first when the old account's sync succeeds late", async () => {
        await connect("iflyrec", "old");
        let switched = false;
        reply = async (path, credential) => {
            if (!path.includes("recentOperationFiles")) return 200;
            if (credential === "old" && !switched) {
                switched = true;
                await dataSources.reconnectDataSourceForUser(USER_ID, {
                    baseUrl,
                    config: { bizId: "tjzs" },
                    provider: "iflyrec",
                    secrets: { sessionId: "new" },
                });
            }
            return iflyrecOrders(`${credential}-1`);
        };

        await sync.syncRecordingsForUser(USER_ID);

        expect(await importedIds()).toEqual(["old-1"]);
        expect(await readSyncTimes("iflyrec")).toMatchObject({
            last_sync: null,
            last_sync_finished_at: null,
            sync_status: "idle",
        });
        const [schedule] = await sync.getUserSyncSchedules();
        expect(sync.isUserDueForSync(schedule, new Date())).toBe(true);
    });

    it("leaves a disconnected source untouched when its sync succeeds late", async () => {
        await connect("iflyrec", "old");
        reply = async (path) => {
            if (!path.includes("recentOperationFiles")) return 200;
            await dataSources.disconnectDataSourceForUser(USER_ID, {
                provider: "iflyrec",
            });
            return iflyrecOrders("old-1");
        };

        await sync.syncRecordingsForUser(USER_ID);

        expect(await importedIds()).toEqual(["old-1"]);
        expect(await readSyncTimes("iflyrec")).toMatchObject({
            enabled: 0,
            last_sync: null,
            last_sync_finished_at: null,
            sync_status: "idle",
        });
    });

    it.each([
        "dingtalk-a1",
        "iflyrec",
        "plaud",
        "ticnote",
    ] as const)("keeps %s expired when HTTP 200 carries an error", async (provider) => {
        for (const body of [
            { code: 401, msg: "login expired", status: -1 },
            { message: "session expired" },
            { code: 1, message: "", msg: "login expired" },
        ]) {
            await core.execute("DELETE FROM source_connections");
            await connect(provider, "old");
            await core.execute(
                "UPDATE source_connections SET config = json_set(config, '$.connectionStatus', 'expired')",
            );
            reply = () => ({ body, status: 200 });

            await sync.syncRecordingsForUser(USER_ID);

            expect(await readState(provider)).toMatchObject({
                connectionStatus: "expired",
                syncStatus: "error",
            });
            expect((await readSyncTimes(provider)).last_sync).toBeNull();
        }
    });

    it.each([
        ["dingtalk-a1", { data: { items: [] } }],
        ["dingtalk-a1", { data: { items: null } }],
        ["dingtalk-a1", { data: null, success: true }],
        ["dingtalk-a1", {}],
        ["iflyrec", { biz: { hjList: [] } }],
        ["iflyrec", { biz: { hjList: null }, code: "000000" }],
        ["iflyrec", { biz: null, message: "success" }],
        ["iflyrec", {}],
        ["plaud", { data_file_list: [], msg: "ok", status: 0 }],
        ["plaud", { data_file_list: null, status: 0 }],
        ["plaud", { data_file_total: 0, status: 0 }],
        ["ticnote", { chats: [] }],
        ["ticnote", { data: null }],
        ["ticnote", { code: 200, msg: "success" }],
        ["iflyrec", { biz: { hjList: [] }, code: 10_000, msg: "ok" }],
        ["iflyrec", { biz: { hjList: [] }, code: 0, message: "登录成功" }],
        ["dingtalk-a1", { code: 20_000, data: null, success: true }],
        ["feishu-minutes", { code: 0, data: { items: [] } }],
        ["feishu-minutes", { code: 0, data: null }],
    ] as Array<
        [Provider, Record<string, unknown>]
    >)("accepts an empty %s account: %j", async (provider, body) => {
        await connect(provider, "good");
        reply = () => ({ body, status: 200 });

        await sync.syncRecordingsForUser(USER_ID);

        expect(await readState(provider)).toMatchObject({
            connectionStatus: "ready",
            syncStatus: "idle",
        });
        expect((await readSyncTimes(provider)).last_sync).not.toBeNull();
    });

    it("trusts a certain failure code even next to an empty list", async () => {
        await connect("dingtalk-a1", "good");
        reply = () => ({
            body: { code: 401, data: { items: [] } },
            status: 200,
        });
        await sync.syncRecordingsForUser(USER_ID);
        expect((await readState("dingtalk-a1")).syncStatus).toBe("error");
    });

    it("rejects a Plaud list whose status is anything but success", async () => {
        await connect("plaud", "good");
        reply = () => ({ body: { msg: "x", status: 1 }, status: 200 });
        await sync.syncRecordingsForUser(USER_ID);
        expect((await readState("plaud")).syncStatus).toBe("error");
    });

    it("stops showing as syncing when the sign-in is saved during a sync that succeeds", async () => {
        await connect("iflyrec", "old");
        let replaced = false;
        reply = async (_path, credential) => {
            if (credential === "old" && !replaced) {
                replaced = true;
                await saveIflyrec("new");
            }
            return 200;
        };

        await sync.syncRecordingsForUser(USER_ID);

        expect(await readSyncTimes("iflyrec")).toMatchObject({
            last_sync: null,
            sync_status: "idle",
        });
    });

    it("keeps a TicNote recording intact when its detail reply is an error", async () => {
        await connect("ticnote", "good");
        const withDetail =
            (detail: Record<string, unknown>): Reply =>
            (path) => {
                const body = path.includes("file-tree")
                    ? { data: [{ id: "note-1", name: "node" }] }
                    : path.includes("file-detail")
                      ? detail
                      : { chats: [{ name: "Recordings", project_id: "p1" }] };
                return { body, status: 200 };
            };
        const readNote = async () =>
            (
                await library.execute(
                    "SELECT filename, duration, start_time, source_version FROM recordings",
                )
            ).rows;

        reply = withDetail({
            data: {
                duration: 60,
                startTime: 1_760_000_000_000,
                title: "Real title",
                updateTime: 1,
            },
        });
        await sync.syncRecordingsForUser(USER_ID);
        const imported = await readNote();
        expect(imported).toHaveLength(1);

        for (const failure of [
            { code: 401, msg: "login expired" },
            { code: 401, data: {}, msg: "login expired" },
            { data: {}, success: false },
        ]) {
            reply = withDetail(failure);
            await sync.syncRecordingsForUser(USER_ID);
            expect((await readState("ticnote")).syncStatus).toBe("error");
            expect(await readNote()).toEqual(imported);
        }

        // A detail without content is not an error by itself.
        reply = withDetail({ data: null });
        await sync.syncRecordingsForUser(USER_ID);
        expect((await readState("ticnote")).syncStatus).toBe("idle");
    });

    it("tells an empty TicNote folder from a failed folder listing", async () => {
        await connect("ticnote", "good");
        const withFolder =
            (tree: Record<string, unknown>): Reply =>
            (path) => ({
                body: path.includes("file-tree")
                    ? tree
                    : { chats: [{ name: "Recordings", project_id: "p1" }] },
                status: 200,
            });

        reply = withFolder({ data: null });
        await sync.syncRecordingsForUser(USER_ID);
        expect((await readState("ticnote")).syncStatus).toBe("idle");

        reply = withFolder({ code: 500, msg: "failed" });
        await sync.syncRecordingsForUser(USER_ID);
        expect((await readState("ticnote")).syncStatus).toBe("error");
    });

    it("fails a Plaud sync whose later page is an error and keeps what was imported", async () => {
        await connect("plaud", "good");
        const page = (from: number, count: number) => ({
            body: {
                data_file_list: Array.from({ length: count }, (_, index) => ({
                    duration: 1000,
                    end_time: 1_760_000_001_000,
                    file_md5: "x",
                    filename: `file-${from + index}`,
                    filesize: 0,
                    id: `file-${from + index}`,
                    is_trash: false,
                    serial_number: "sn",
                    start_time: 1_760_000_000_000,
                    version_ms: 1,
                })),
                status: 0,
            },
            status: 200,
        });
        const isList = (path: string) => path.startsWith("/file/simple");
        reply = (path) => (isList(path) ? page(0, 1) : 404);
        await sync.syncRecordingsForUser(USER_ID);
        expect(await importedIds()).toEqual(["file-0"]);

        let pages = 0;
        reply = (path) => {
            if (!isList(path)) return 404;
            pages += 1;
            const query = new URLSearchParams(path.split("?")[1]);
            return query.get("skip") === "0"
                ? page(1, Number(query.get("limit")))
                : { body: { msg: "login expired", status: -1 }, status: 200 };
        };
        await sync.syncRecordingsForUser(USER_ID);

        expect(pages).toBe(2);
        expect((await readState("plaud")).syncStatus).toBe("error");
        expect(await importedIds()).toEqual(["file-0"]);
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
