import {
    type Client,
    type InArgs,
    type InStatement,
    LibsqlError,
    type Replicated,
    type TransactionMode,
} from "@libsql/client";
import { Sqlite3Client } from "@libsql/client/sqlite3";
import NativeDatabase from "libsql";

const LOCK_ERROR_CODE = /^SQLITE_(BUSY|LOCKED)(_|$)/;
// SQLite only recognizes an in-memory database behind the file scheme.
const IN_MEMORY_PATH = "file::memory:";
const PRAGMA_ASSIGNMENT = /^\s*PRAGMA\s+(\w+)\s*=/i;

/** Matches SQLITE_BUSY, SQLITE_LOCKED and their extended codes, also as a cause. */
export function isSqliteLockError(
    error: unknown,
    seen = new Set<unknown>(),
): boolean {
    if (!error || typeof error !== "object" || seen.has(error)) {
        return false;
    }
    seen.add(error);

    const { code, cause } = error as { code?: unknown; cause?: unknown };
    return (
        (typeof code === "string" && LOCK_ERROR_CODE.test(code)) ||
        isSqliteLockError(cause, seen)
    );
}

/**
 * Opens a native handle that handles statements failing on a lock.
 *
 * libsql 0.5.29 leaves such a statement running until it is garbage collected.
 * Until then later writes on the handle report success without being committed,
 * and a failed write or COMMIT keeps its file lock even when the handle is
 * closed. The binding has no reset, so those statements are run again where they
 * cannot change anything: with query_only on, a write stops at SQLITE_READONLY,
 * and a COMMIT stops because its transaction is already over.
 *
 * A read outside a transaction is not run again: it holds no lock yet, and it
 * could wait for the busy timeout a second time. It is harmless as long as
 * nothing else uses the handle, so `onLocked` has to retire it. All of this
 * happens before the driver call returns, so no other caller can get in between.
 */
function openDatabase(databasePath: string, onLocked: () => void) {
    const database = new NativeDatabase(databasePath, {});
    const prepare = database.prepare.bind(database);
    let lockedStatements: Array<() => unknown> = [];

    function endLockedStatements() {
        // Inside a transaction a repeated COMMIT could succeed. The owner has to
        // end the transaction first, and that statement gets here again.
        if (lockedStatements.length === 0 || database.inTransaction) {
            return;
        }

        const statements = lockedStatements;
        lockedStatements = [];
        onLocked();
        database.exec("PRAGMA query_only = ON");
        try {
            for (const runAgain of statements) {
                try {
                    runAgain();
                } catch {
                    // Failing is what ends a write or a COMMIT.
                }
            }
        } finally {
            database.exec("PRAGMA query_only = OFF");
        }
    }

    database.prepare = ((sql: string) => {
        const statement: NativeDatabase.Statement = prepare(sql);
        const guard =
            <T>(step: (...parameters: unknown[]) => T, mayWrite: boolean) =>
            (...parameters: unknown[]) => {
                try {
                    const result = step(...parameters);
                    endLockedStatements();
                    return result;
                } catch (error) {
                    if (isSqliteLockError(error)) {
                        if (mayWrite || database.inTransaction) {
                            // The same step also reads all rows of a SELECT, so
                            // one that succeeds now ends as well.
                            lockedStatements.push(() => step(...parameters));
                            endLockedStatements();
                        } else {
                            onLocked();
                        }
                    }
                    throw error;
                }
            };

        // The driver uses all() for statements that return rows.
        statement.run = guard(statement.run.bind(statement), true);
        statement.all = guard(
            statement.all.bind(statement),
            /\breturning\b/i.test(sql),
        );
        return statement;
    }) as typeof database.prepare;

    return database;
}

function resolveDatabasePath(url: string) {
    const match = /^file:(?:\/\/(?:localhost)?(?=\/))?([^?#]+)$/i.exec(url);
    if (!match) {
        throw new Error("Shared SQLite clients require a local file URL");
    }
    const databasePath = decodeURIComponent(match[1]);
    return databasePath === ":memory:" ? IN_MEMORY_PATH : databasePath;
}

interface Connection {
    database: NativeDatabase.Database;
    client: Client;
    /** A lock made a statement fail here, so nothing may use it anymore. */
    retired: boolean;
}

class SharedClient implements Client {
    readonly protocol = "file";
    closed = false;
    readonly #path: string;
    readonly #pragmas = new Map<string, string>();
    #connection: Connection | null;

    constructor(url: string) {
        this.#path = resolveDatabasePath(url);
        this.#connection = this.#open();
    }

    execute(stmt: InStatement): ReturnType<Client["execute"]>;
    execute(sql: string, args?: InArgs): ReturnType<Client["execute"]>;
    async execute(stmtOrSql: InStatement, args?: InArgs) {
        const sql = typeof stmtOrSql === "string" ? stmtOrSql : stmtOrSql.sql;
        const pragma = PRAGMA_ASSIGNMENT.exec(sql)?.[1].toLowerCase();

        return this.#run(async ({ client }) => {
            const result = await (typeof stmtOrSql === "string"
                ? client.execute(stmtOrSql, args)
                : client.execute(stmtOrSql));
            if (pragma) {
                this.#pragmas.set(pragma, sql);
            }
            return result;
        });
    }

    batch(
        stmts: Array<InStatement | [string, InArgs?]>,
        mode?: TransactionMode,
    ) {
        return this.#run(({ client }) => client.batch(stmts, mode));
    }

    migrate(stmts: InStatement[]) {
        return this.#run(({ client }) => client.migrate(stmts));
    }

    executeMultiple(sql: string) {
        return this.#run(({ client }) => client.executeMultiple(sql));
    }

    transaction(mode: TransactionMode = "write") {
        return this.#run(({ client, database }) => {
            const transaction = client.transaction(mode);
            if (database.inTransaction) {
                // The transaction now owns this handle. The next call opens
                // another one here, because the driver would open it unguarded.
                this.#connection = null;
            }
            return transaction;
        });
    }

    sync(): Promise<Replicated> {
        return this.#run(({ client }) => client.sync());
    }

    async reconnect() {
        this.#disconnect();
        this.closed = false;
        this.#connection = this.#open();
    }

    close() {
        this.closed = true;
        this.#disconnect();
    }

    async #run<T>(operation: (connection: Connection) => Promise<T>) {
        if (this.closed) {
            throw new LibsqlError("The client is closed", "CLIENT_CLOSED");
        }
        if (!this.#connection || this.#connection.retired) {
            this.#connection = this.#open();
        }
        const connection = this.#connection;

        try {
            return await operation(connection);
        } finally {
            if (connection.retired) {
                this.#discard(connection);
            }
        }
    }

    /** Never throws, so the caller still gets the lock error. */
    #discard(connection: Connection) {
        if (this.#connection === connection) {
            this.#connection = null;
        }
        try {
            connection.client.close();
        } catch {
            // Nothing uses this handle anymore.
        }
    }

    #disconnect() {
        const connection = this.#connection;
        this.#connection = null;
        connection?.client.close();
    }

    #open(): Connection {
        const database = openDatabase(this.#path, () => {
            // Replacing an in-memory database would empty it.
            connection.retired = this.#path !== IN_MEMORY_PATH;
        });
        const connection: Connection = {
            database,
            client: new Sqlite3Client(this.#path, {}, database, "number"),
            retired: false,
        };
        try {
            for (const sql of this.#pragmas.values()) {
                database.exec(sql);
            }
        } catch (error) {
            database.close();
            throw error;
        }
        return connection;
    }
}

/**
 * Creates a client for a connection that stays open and is shared by many
 * callers. When a lock makes a statement fail, the client drops its connection
 * before it throws the original error, and the next call gets a new one with the
 * same PRAGMA settings. A client that is closed after one use does not need this.
 *
 * Like the timed library read client, this depends on the exact pinned pair
 * `@libsql/client@0.17.3` + `libsql@0.5.29`. Rerun
 * `src/tests/shared-sqlite-client.test.ts` when either one changes.
 */
export function createSharedClient(url: string): Client {
    return new SharedClient(url);
}
