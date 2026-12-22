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
 * Opens a native handle that ends every statement a lock made fail.
 *
 * libsql 0.5.29 leaves such a statement running until it is garbage collected.
 * Until then later writes on the handle report success without being committed,
 * and closing the handle does not always give up its file lock. The binding has
 * no reset, so the statement is run again where it can only fail: with
 * query_only on, a write stops at SQLITE_READONLY, and a COMMIT stops because
 * its transaction is already over. This happens before the driver call returns,
 * so no other caller can use the handle in between.
 */
function openDatabase(databasePath: string) {
    const database = new NativeDatabase(databasePath, {});
    const prepare = database.prepare.bind(database);
    let lockedStatements: Array<() => unknown> = [];

    function endLockedStatements() {
        // Inside a transaction a repeated COMMIT could succeed. The owner has to
        // roll back first, and that ROLLBACK gets here again.
        if (lockedStatements.length === 0 || database.inTransaction) {
            return;
        }

        const statements = lockedStatements;
        lockedStatements = [];
        database.exec("PRAGMA query_only = ON");
        try {
            for (const runAgain of statements) {
                try {
                    runAgain();
                } catch {
                    // Expected: failing is what ends the statement.
                }
            }
        } finally {
            database.exec("PRAGMA query_only = OFF");
        }
    }

    database.prepare = ((sql: string) => {
        const statement: NativeDatabase.Statement = prepare(sql);
        const run = statement.run.bind(statement);
        const all = statement.all.bind(statement);
        const guard =
            <T>(step: (...parameters: unknown[]) => T) =>
            (...parameters: unknown[]) => {
                try {
                    const result = step(...parameters);
                    endLockedStatements();
                    return result;
                } catch (error) {
                    if (isSqliteLockError(error)) {
                        lockedStatements.push(() => run());
                        endLockedStatements();
                    }
                    throw error;
                }
            };

        statement.run = guard(run);
        statement.all = guard(all);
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
    // SQLite only recognizes an in-memory database behind the file scheme.
    return databasePath === ":memory:" ? "file::memory:" : databasePath;
}

interface Connection {
    database: NativeDatabase.Database;
    client: Client;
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
        if (!this.closed && !this.#connection) {
            this.#connection = this.#open();
        }
        const connection = this.#connection;
        if (!connection) {
            throw new LibsqlError("The client is closed", "CLIENT_CLOSED");
        }

        try {
            return await operation(connection);
        } catch (error) {
            if (isSqliteLockError(error)) {
                this.#replace(connection);
            }
            throw error;
        }
    }

    /** Never throws, so the caller still gets the lock error. */
    #replace(connection: Connection) {
        if (
            // Another caller may have replaced it already.
            this.#connection !== connection ||
            // Replacing an in-memory database would empty it.
            this.#path === "file::memory:" ||
            // A caller that began a transaction with SQL still has to end it.
            connection.database.inTransaction
        ) {
            return;
        }

        try {
            this.#disconnect();
            this.#connection = this.#open();
        } catch {
            // Without a connection the next call opens one.
        }
    }

    #disconnect() {
        const connection = this.#connection;
        this.#connection = null;
        connection?.client.close();
    }

    #open(): Connection {
        const database = openDatabase(this.#path);
        try {
            for (const sql of this.#pragmas.values()) {
                database.exec(sql);
            }
        } catch (error) {
            database.close();
            throw error;
        }
        return {
            database,
            client: new Sqlite3Client(this.#path, {}, database, "number"),
        };
    }
}

/**
 * Creates a client for a connection that stays open and is shared by many
 * callers. When a lock makes a call fail, the client gets a new connection with
 * the same PRAGMA settings before it throws the original error. A client that is
 * closed after one use does not need this.
 *
 * Like the timed library read client, this depends on the exact pinned pair
 * `@libsql/client@0.17.3` + `libsql@0.5.29`. Rerun
 * `src/tests/shared-sqlite-client.test.ts` when either one changes.
 */
export function createSharedClient(url: string): Client {
    return new SharedClient(url);
}
