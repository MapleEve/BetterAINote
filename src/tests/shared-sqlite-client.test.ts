import { execFile, execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, renameSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { type Client, createClient } from "@libsql/client";
import { sql } from "drizzle-orm";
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
import { getDatabaseLayout, resolveDatabaseUrl } from "@/db/paths";
import { createSharedClient, isSqliteLockError } from "@/db/shared-client";

const PROBE_TABLE = "CREATE TABLE probe (id TEXT PRIMARY KEY)";

const insert = (id: string) => ({
    sql: "INSERT INTO probe (id) VALUES (?)",
    args: [id],
});

async function catchError(operation: Promise<unknown>) {
    try {
        await operation;
    } catch (error) {
        return error;
    }
    throw new Error("Expected the operation to fail");
}

/** Reads through a connection of its own, so only committed rows count. */
async function readIds(url: string, table = "probe", column = "id") {
    const client = createClient({ url });
    try {
        const { rows } = await client.execute(
            `SELECT ${column} AS id FROM ${table} ORDER BY rowid`,
        );
        return rows.map((row) => row.id);
    } finally {
        client.close();
    }
}

async function holdLock(url: string, statements: string[]) {
    const client = createClient({ url });
    for (const statement of statements) {
        await client.execute(statement);
    }
    return () => {
        // The driver runs this before it returns.
        void client.execute("ROLLBACK");
        client.close();
    };
}

const holdWriteLock = (url: string) => holdLock(url, ["BEGIN IMMEDIATE"]);
const holdExclusiveLock = (url: string) => holdLock(url, ["BEGIN EXCLUSIVE"]);
const holdReadLock = (url: string, table = "probe") =>
    holdLock(url, ["BEGIN", `SELECT * FROM ${table}`]);

async function writeFromAnotherConnection(url: string, statement: string) {
    const client = createClient({ url });
    try {
        await client.execute(statement);
    } finally {
        client.close();
    }
}

describe("application connections after a lock error", () => {
    const originalDatabasePath = process.env.DATABASE_PATH;
    const originalWordsPath = process.env.TRANSCRIPT_WORDS_DATABASE_PATH;
    let directory: string;
    let databasePath: string;
    let database: typeof import("@/db");
    let words: typeof import("@/server/modules/transcription/word-artifacts");
    let retry: typeof import("@/server/modules/search/indexer").runWithSqliteBusyRetry;

    beforeAll(async () => {
        directory = mkdtempSync(path.join(tmpdir(), "betterainote-shared-"));
        databasePath = path.join(directory, "app data.db");
        process.env.DATABASE_PATH = databasePath;
        delete process.env.TRANSCRIPT_WORDS_DATABASE_PATH;
        vi.resetModules();
        for (const file of Object.values(getDatabaseLayout(databasePath))) {
            await writeFromAnotherConnection(
                resolveDatabaseUrl(file),
                PROBE_TABLE,
            );
        }
        database = await import("@/db");
        words = await import("@/server/modules/transcription/word-artifacts");
        ({ runWithSqliteBusyRetry: retry } = await import(
            "@/server/modules/search/indexer"
        ));
        await words.purgeRecordingWordsArtifacts("seed");
    });

    afterAll(() => {
        for (const shard of [
            database.coreDb,
            database.libraryDb,
            database.transcriptsDb,
            database.voiceprintsDb,
            database.searchDb,
        ]) {
            shard.$client.close();
        }
        for (const [name, value] of [
            ["DATABASE_PATH", originalDatabasePath],
            ["TRANSCRIPT_WORDS_DATABASE_PATH", originalWordsPath],
        ] as const) {
            if (value === undefined) {
                delete process.env[name];
            } else {
                process.env[name] = value;
            }
        }
        vi.resetModules();
        rmSync(directory, { recursive: true, force: true });
    });

    const shards = [
        ["core", "coreDb"],
        ["library", "libraryDb"],
        ["transcripts", "transcriptsDb"],
        ["voiceprints", "voiceprintsDb"],
        ["search", "searchDb"],
    ] as const;

    function connection(name: (typeof shards)[number][0] | "words") {
        if (name === "words") {
            return {
                url: resolveDatabaseUrl(
                    path.join(directory, "app data-words.db"),
                ),
                table: "deleted_recordings",
                column: "recording_id",
                write: (id: string) => words.purgeRecordingWordsArtifacts(id),
            };
        }
        const key = shards.find(([shard]) => shard === name)?.[1] ?? "coreDb";
        return {
            url: resolveDatabaseUrl(getDatabaseLayout(databasePath)[name]),
            table: "probe",
            column: "id",
            write: async (id: string) => {
                await database[key].run(
                    sql`INSERT INTO probe (id) VALUES (${id})`,
                );
            },
        };
    }

    const names = [...shards.map(([name]) => name), "words"] as const;

    it.each(names)("%s commits a write that follows it", async (name) => {
        const { url, table, column, write } = connection(name);

        for (let round = 0; round < 3; round += 1) {
            const release = await holdWriteLock(url);
            const failure = await catchError(write(`${name}-lost-${round}`));
            release();
            expect(isSqliteLockError(failure)).toBe(true);

            await writeFromAnotherConnection(
                url,
                `INSERT INTO ${table} (${column}) VALUES ('${name}-other-${round}')`,
            );
            await write(`${name}-kept-${round}`);
        }

        const ids = await readIds(url, table, column);
        expect(ids.filter((id) => id !== "seed")).toEqual([
            `${name}-other-0`,
            `${name}-kept-0`,
            `${name}-other-1`,
            `${name}-kept-1`,
            `${name}-other-2`,
            `${name}-kept-2`,
        ]);
    });

    it.each(
        names,
    )("%s recovers when a reader blocks the commit", async (name) => {
        const { url, table, column, write } = connection(name);
        const release = await holdReadLock(url, table);
        const failure = await catchError(write(`${name}-blocked`));
        release();
        expect(isSqliteLockError(failure)).toBe(true);

        await writeFromAnotherConnection(
            url,
            `INSERT INTO ${table} (${column}) VALUES ('${name}-other-reader')`,
        );
        await write(`${name}-kept-reader`);

        const ids = await readIds(url, table, column);
        expect(ids).not.toContain(`${name}-blocked`);
        expect(ids.slice(-2)).toEqual([
            `${name}-other-reader`,
            `${name}-kept-reader`,
        ]);
    });

    it.each(names)("%s commits once the busy retry succeeds", async (name) => {
        const { url, table, column, write } = connection(name);
        const release = await holdWriteLock(url);
        const attempts: string[] = [];
        const retried = retry(async () => {
            attempts.push(name);
            await write(`${name}-retried`);
        });
        await vi.waitFor(() => expect(attempts.length).toBeGreaterThan(1));
        release();
        await retried;

        expect(await readIds(url, table, column)).toContain(`${name}-retried`);
    });

    it("keeps a core Drizzle transaction working after its BEGIN was locked", async () => {
        const { url } = connection("core");
        const addRow = (id: string) =>
            database.coreDb.transaction(async (transaction) => {
                await transaction.run(
                    sql`INSERT INTO probe (id) VALUES (${id})`,
                );
            });
        const release = await holdWriteLock(url);
        const failure = await catchError(addRow("transaction-lost"));
        release();
        expect(isSqliteLockError(failure)).toBe(true);
        await addRow("transaction-kept");

        const ids = await readIds(url);
        expect(ids).toContain("transaction-kept");
        expect(ids).not.toContain("transaction-lost");
    });

    it("leaves the retried rows on disk after the process exits", async () => {
        const processPath = path.join(directory, "process.db");
        const layout = getDatabaseLayout(processPath);
        for (const file of Object.values(layout)) {
            await writeFromAnotherConnection(
                resolveDatabaseUrl(file),
                PROBE_TABLE,
            );
        }
        const script = `
            import { createClient } from "@libsql/client";
            import * as database from "./src/db/index.ts";
            import { purgeRecordingWordsArtifacts as purge } from "./src/server/modules/transcription/word-artifacts.ts";
            await purge("seed");
            const client = (shard) => (id) => shard.$client.execute({ sql: "INSERT INTO probe (id) VALUES (?)", args: [id] });
            const targets = JSON.parse(process.env.TEST_TARGETS);
            for (const [name, url] of targets) {
                const write = name === "words" ? purge : client(database[name]);
                const blocker = createClient({ url });
                await blocker.execute("BEGIN IMMEDIATE");
                let failed = false;
                await write("lost").catch(() => { failed = true; });
                if (!failed) throw new Error(name + " was not locked");
                await blocker.execute("ROLLBACK");
                blocker.close();
                await write("kept");
            }
            process.exit(0);
        `;
        const targets: Array<[string, string]> = [
            ...shards.map(([name, key]): [string, string] => [
                key,
                resolveDatabaseUrl(layout[name]),
            ]),
            [
                "words",
                resolveDatabaseUrl(path.join(directory, "process-words.db")),
            ],
        ];
        execFileSync("bun", ["-e", script], {
            cwd: process.cwd(),
            env: {
                ...process.env,
                DATABASE_PATH: processPath,
                TEST_TARGETS: JSON.stringify(targets),
            },
            stdio: "pipe",
        });

        for (const [name, url] of targets) {
            const ids =
                name === "words"
                    ? await readIds(url, "deleted_recordings", "recording_id")
                    : await readIds(url);
            expect(ids.filter((id) => id !== "seed")).toEqual(["kept"]);
        }
    });
});

describe("createSharedClient", () => {
    let directory: string;
    let url: string;
    let client: Client;

    beforeEach(async () => {
        directory = mkdtempSync(path.join(tmpdir(), "betterainote-client-"));
        const data = path.join(directory, "data");
        mkdirSync(data);
        url = pathToFileURL(path.join(data, "shared.db")).href;
        await writeFromAnotherConnection(url, PROBE_TABLE);
        client = createSharedClient(url);
    });

    afterEach(() => {
        client.close();
        rmSync(directory, { recursive: true, force: true });
    });

    async function expectHealthy(expected: string[]) {
        await writeFromAnotherConnection(
            url,
            "INSERT INTO probe (id) VALUES ('other')",
        );
        await client.execute(insert("next"));
        expect(await readIds(url)).toEqual([...expected, "other", "next"]);
    }

    const useTransaction = async (
        mode: "write" | "deferred",
        beforeFailure?: () => Promise<void>,
    ) => {
        const transaction = await client.transaction(mode);
        try {
            await transaction.execute("SELECT * FROM probe");
            if (mode === "write") {
                await transaction.execute(insert("lost"));
            }
            await beforeFailure?.();
            if (mode === "deferred") {
                await transaction.execute(insert("lost"));
            }
            await transaction.commit();
        } catch (error) {
            await transaction.rollback();
            throw error;
        }
    };

    it.each<[string, "write" | "read", () => Promise<unknown>]>([
        ["execute()", "write", () => client.execute(insert("lost"))],
        [
            "execute() with RETURNING",
            "write",
            () =>
                client.execute({
                    sql: "INSERT INTO probe (id) VALUES (?) RETURNING id",
                    args: ["lost"],
                }),
        ],
        ["execute() at commit", "read", () => client.execute(insert("lost"))],
        [
            "batch() at BEGIN",
            "write",
            () => client.batch([insert("lost")], "write"),
        ],
        [
            "batch() in the middle",
            "write",
            () => client.batch(["SELECT * FROM probe", insert("lost")]),
        ],
        [
            "batch() at COMMIT",
            "read",
            () => client.batch([insert("lost")], "write"),
        ],
        [
            "migrate() in the middle",
            "write",
            () => client.migrate([insert("lost")]),
        ],
        ["migrate() at COMMIT", "read", () => client.migrate([insert("lost")])],
        [
            "executeMultiple()",
            "write",
            () =>
                client.executeMultiple(
                    "INSERT INTO probe (id) VALUES ('lost')",
                ),
        ],
        [
            "executeMultiple() at COMMIT",
            "read",
            () =>
                client.executeMultiple(
                    "BEGIN; INSERT INTO probe (id) VALUES ('lost'); COMMIT",
                ),
        ],
        ["transaction() at BEGIN", "write", () => client.transaction("write")],
        [
            "transaction() in the middle",
            "write",
            () => useTransaction("deferred"),
        ],
        ["transaction() at COMMIT", "read", () => useTransaction("write")],
    ])("recovers from a lock in %s", async (_name, lock, operation) => {
        const release = await (lock === "write"
            ? holdWriteLock(url)
            : holdReadLock(url));
        const failure = await catchError(operation());
        release();

        expect(failure).toMatchObject({ code: "SQLITE_BUSY" });
        await expectHealthy([]);
    });

    it.each([
        true,
        false,
    ])("recovers from a locked read when another write follows at once (unlocked first: %s)", async (unlockedFirst) => {
        await client.execute(insert("before"));
        await client.execute("SELECT * FROM probe");
        const release = await holdExclusiveLock(url);
        const reading = catchError(client.execute("SELECT * FROM probe"));
        if (unlockedFirst) {
            release();
        }
        const writing = client.execute(insert("following"));
        if (unlockedFirst) {
            await writing;
        } else {
            expect(isSqliteLockError(await catchError(writing))).toBe(true);
            release();
        }

        expect(await reading).toMatchObject({ code: "SQLITE_BUSY" });
        await expectHealthy(
            unlockedFirst ? ["before", "following"] : ["before"],
        );
    });

    it("recovers from a locked read inside a transaction", async () => {
        await client.execute(insert("before"));
        for (const begin of ["transaction()", "BEGIN"]) {
            await client.execute("SELECT * FROM probe");
            const transaction =
                begin === "BEGIN" ? null : await client.transaction("deferred");
            if (!transaction) {
                await client.execute("BEGIN");
            }
            const release = await holdExclusiveLock(url);
            const failure = await catchError(
                (transaction ?? client).execute("SELECT * FROM probe"),
            );
            release();
            expect(failure).toMatchObject({ code: "SQLITE_BUSY" });
            await (transaction?.rollback() ?? client.execute("ROLLBACK"));

            await writeFromAnotherConnection(
                url,
                `INSERT INTO probe (id) VALUES ('after ${begin}')`,
            );
        }
        await expectHealthy(["before", "after transaction()", "after BEGIN"]);
    });

    it("waits for the busy timeout only once", async () => {
        await client.execute("SELECT * FROM probe");
        await client.execute("PRAGMA busy_timeout = 1000");
        const release = await holdExclusiveLock(url);
        for (const statement of ["SELECT * FROM probe", insert("lost")]) {
            const started = performance.now();
            await catchError(client.execute(statement));
            expect(performance.now() - started).toBeLessThan(1800);
        }
        release();
        await expectHealthy([]);
    });

    it("keeps other processes writing while it competes with them for the lock", async () => {
        const script = `
            import { createClient } from "@libsql/client";
            const end = Date.now() + 1200;
            let row = 0;
            while (Date.now() < end) {
                const client = createClient({ url: process.env.TEST_URL });
                await client.execute({ sql: "INSERT INTO probe (id) VALUES (?)", args: ["writer-" + row++] }).catch(() => {});
                client.close();
            }
        `;
        const writer = execFile("bun", ["-e", script], {
            cwd: process.cwd(),
            env: { ...process.env, TEST_URL: url },
        });
        const exited = new Promise((resolve) => writer.once("exit", resolve));
        const kept: string[] = [];
        let finished = false;
        void exited.then(() => {
            finished = true;
        });
        for (let row = 0; !finished; row += 1) {
            await client.execute("SELECT count(*) FROM probe").catch(() => {});
            if (row % 5 === 0) {
                const id = `shared-${row}`;
                await client.execute(insert(id)).then(
                    () => kept.push(id),
                    () => undefined,
                );
            }
            await new Promise((resolve) => setImmediate(resolve));
        }
        expect(await exited).toBe(0);

        const ids = await readIds(url);
        expect(
            ids.filter((id) => String(id).startsWith("shared-")).sort(),
        ).toEqual(kept.sort());
        await writeFromAnotherConnection(
            url,
            "INSERT INTO probe (id) VALUES ('last')",
        );
        expect((await readIds(url)).at(-1)).toBe("last");
    });

    it("recovers from SQLITE_BUSY_SNAPSHOT", async () => {
        await writeFromAnotherConnection(url, "PRAGMA journal_mode = WAL");
        await client.reconnect();

        const failure = await catchError(
            useTransaction("deferred", () =>
                writeFromAnotherConnection(
                    url,
                    "INSERT INTO probe (id) VALUES ('newer')",
                ),
            ),
        );

        expect(failure).toMatchObject({ extendedCode: "SQLITE_BUSY_SNAPSHOT" });
        expect(isSqliteLockError(failure)).toBe(true);
        await expectHealthy(["newer"]);
    });

    it("does not lose a write that starts before the lock error is handled", async () => {
        const release = await holdWriteLock(url);
        const failing = catchError(client.execute(insert("lost")));
        release();
        const following = client.execute(insert("kept"));

        expect(await failing).toMatchObject({ code: "SQLITE_BUSY" });
        await following;
        await expectHealthy(["kept"]);
    });

    it("keeps an open transaction and other callers intact while it reconnects", async () => {
        await client.execute(insert("before"));
        const transaction = await client.transaction("write");
        await transaction.execute(insert("first"));

        // The transaction's own lock makes the other writes fail.
        const results = await Promise.allSettled([
            client.execute(insert("lost")),
            client.execute("SELECT id FROM probe"),
            client.batch([insert("lost")], "write"),
            client.execute("SELECT id FROM probe"),
        ]);
        expect(results.map(({ status }) => status)).toEqual([
            "rejected",
            "fulfilled",
            "rejected",
            "fulfilled",
        ]);
        for (const result of results) {
            if (result.status === "fulfilled") {
                expect(result.value).toMatchObject({
                    rows: [{ id: "before" }],
                });
            }
        }

        await transaction.execute(insert("second"));
        await transaction.commit();
        await expectHealthy(["before", "first", "second"]);
    });

    it("leaves a transaction that was begun with SQL to its owner", async () => {
        await client.execute("BEGIN IMMEDIATE");
        await client.execute(insert("kept"));
        const release = await holdReadLock(url);
        expect(await catchError(client.execute("COMMIT"))).toMatchObject({
            code: "SQLITE_BUSY",
        });
        release();

        await client.execute("COMMIT");
        await expectHealthy(["kept"]);
    });

    it("restores PRAGMA settings on every new connection", async () => {
        const settings = async () => [
            (await client.execute("PRAGMA busy_timeout")).rows[0][0],
            (await client.execute("PRAGMA foreign_keys")).rows[0][0],
        ];
        expect(await settings()).toEqual([0, 1]);
        await client.execute("PRAGMA busy_timeout = 20");
        await client.execute("PRAGMA busy_timeout = 30");
        await client.execute("PRAGMA foreign_keys = OFF");

        const release = await holdWriteLock(url);
        await catchError(client.execute(insert("lost")));
        release();
        expect(await settings()).toEqual([30, 0]);

        const transaction = await client.transaction("write");
        expect(await settings()).toEqual([30, 0]);
        await transaction.rollback();

        await client.reconnect();
        expect(await settings()).toEqual([30, 0]);
    });

    it("replaces the connection for lock errors only", async () => {
        const hasMarker = async () =>
            (await client.execute("SELECT name FROM sqlite_temp_master")).rows
                .length === 1;
        await client.execute(insert("kept"));
        await client.execute("CREATE TEMP TABLE marker (id TEXT)");

        expect(await catchError(client.execute(insert("kept")))).toMatchObject({
            code: "SQLITE_CONSTRAINT",
        });
        expect(await hasMarker()).toBe(true);

        const release = await holdWriteLock(url);
        await catchError(client.execute(insert("lost")));
        release();
        expect(await hasMarker()).toBe(false);
    });

    it("throws the lock error when it cannot reconnect and recovers later", async () => {
        const data = path.join(directory, "data");
        const release = await holdWriteLock(url);
        renameSync(data, `${data}-moved`);
        expect(await catchError(client.execute(insert("lost")))).toMatchObject({
            code: "SQLITE_BUSY",
        });
        const reopenFailure = await catchError(client.execute(insert("lost")));
        expect(isSqliteLockError(reopenFailure)).toBe(false);

        renameSync(`${data}-moved`, data);
        release();
        await expectHealthy([]);
    });

    it("keeps the rows of an in-memory database", async () => {
        const memory = createSharedClient("file::memory:");
        try {
            await memory.execute(PROBE_TABLE);
            await memory.execute(insert("kept"));
            await memory.execute({
                sql: "ATTACH ? AS disk",
                args: [path.join(directory, "data", "shared.db")],
            });
            const release = await holdWriteLock(url);
            expect(
                await catchError(
                    memory.execute(
                        "INSERT INTO disk.probe (id) VALUES ('lost')",
                    ),
                ),
            ).toMatchObject({ code: "SQLITE_BUSY" });
            release();

            await memory.execute("INSERT INTO disk.probe (id) VALUES ('disk')");
            const { rows } = await memory.execute("SELECT id FROM main.probe");
            expect(rows).toMatchObject([{ id: "kept" }]);
            await expectHealthy(["disk"]);
        } finally {
            memory.close();
        }
    });

    it("refuses calls after close() and opens again on reconnect()", async () => {
        client.close();
        expect(client.closed).toBe(true);
        expect(await catchError(client.execute("SELECT 1"))).toMatchObject({
            code: "CLIENT_CLOSED",
        });

        await client.reconnect();
        expect(client.closed).toBe(false);
        await expectHealthy([]);
    });

    it("accepts local file URLs only", () => {
        expect(() => createSharedClient("libsql://example.test")).toThrow(
            "local file URL",
        );
        expect(() => createSharedClient(`${url}?mode=ro`)).toThrow(
            "local file URL",
        );
    });
});

describe("isSqliteLockError", () => {
    it("matches base, extended and wrapped lock codes only", () => {
        const withCode = (code: string) =>
            Object.assign(new Error("failed"), { code });
        const cyclic = new Error("cyclic");
        cyclic.cause = cyclic;

        for (const code of [
            "SQLITE_BUSY",
            "SQLITE_BUSY_SNAPSHOT",
            "SQLITE_LOCKED",
            "SQLITE_LOCKED_SHAREDCACHE",
        ]) {
            expect(isSqliteLockError(withCode(code))).toBe(true);
            expect(
                isSqliteLockError(
                    new Error("query", { cause: withCode(code) }),
                ),
            ).toBe(true);
        }
        for (const error of [
            withCode("SQLITE_CONSTRAINT_UNIQUE"),
            withCode("SQLITE_READONLY"),
            new Error("SQLITE_BUSY in text only"),
            cyclic,
            "SQLITE_BUSY",
            null,
        ]) {
            expect(isSqliteLockError(error)).toBe(false);
        }
    });
});
