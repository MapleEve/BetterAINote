import { createWriteStream, mkdirSync, type WriteStream } from "node:fs";
import path from "node:path";
import { type UtilityProcess, utilityProcess } from "electron";

const START_TIMEOUT_MS = 60_000;
const STOP_TIMEOUT_MS = 10_000;
const MAX_WORKER_RESTARTS = 3;
const WORKER_RESTART_WINDOW_MS = 5 * 60_000;

type ServiceName = "migrate" | "server" | "worker";

interface ServicesOptions {
    serverDir: string;
    logsDir: string;
    env: Record<string, string>;
    onServerExit(): void;
    onWorkerGaveUp(): void;
}

/** Runs the migration, the local server and the background worker. */
export class Services {
    private server: UtilityProcess | null = null;
    private worker: UtilityProcess | null = null;
    private readonly logs = new Map<ServiceName, WriteStream>();
    private workerExits: number[] = [];
    private stopping: Promise<void> | null = null;

    constructor(private readonly options: ServicesOptions) {
        mkdirSync(options.logsDir, { recursive: true });
    }

    /** Resolves with the server's port once it can answer requests. */
    async start(credential: string): Promise<number> {
        await this.runMigration();
        if (this.stopping) {
            throw new Error("Stopped while starting");
        }
        return this.startServer(credential);
    }

    startWorker() {
        if (this.stopping) return;

        const worker = this.fork("worker");
        this.worker = worker;
        worker.once("exit", () => {
            this.worker = null;
            if (this.stopping) return;

            const now = Date.now();
            this.workerExits = this.workerExits.filter(
                (time) => now - time < WORKER_RESTART_WINDOW_MS,
            );
            this.workerExits.push(now);
            if (this.workerExits.length > MAX_WORKER_RESTARTS) {
                this.options.onWorkerGaveUp();
                return;
            }
            this.startWorker();
        });
    }

    /**
     * Lets the worker and the server finish what they are doing. Whatever is
     * still running after the shared time limit is killed.
     */
    stop(): Promise<void> {
        this.stopping ??= this.stopAll();
        return this.stopping;
    }

    private async stopAll() {
        const deadline = Date.now() + STOP_TIMEOUT_MS;
        // A sync started by hand runs in the server, so both get the full time.
        await Promise.all([
            this.stopProcess(this.worker, deadline),
            this.stopProcess(this.server, deadline),
        ]);
        for (const log of this.logs.values()) {
            log.end();
        }
    }

    private async stopProcess(child: UtilityProcess | null, deadline: number) {
        if (!child?.pid) return;

        const { pid } = child;
        const exited = new Promise<void>((resolve) => {
            child.once("exit", () => resolve());
        });
        // Not child.kill(): on macOS it blocks this process for up to two
        // seconds and then kills the child, however long it needs to finish.
        sendSignal(pid, "SIGTERM");
        const timer = setTimeout(
            () => sendSignal(pid, "SIGKILL"),
            Math.max(0, deadline - Date.now()),
        );
        await exited;
        clearTimeout(timer);
    }

    private async runMigration() {
        const migration = this.fork("migrate");
        const code = await withTimeout(
            new Promise<number>((resolve) => migration.once("exit", resolve)),
            () => migration.kill(),
        );
        if (code !== 0) {
            throw new Error(`Database migration failed with code ${code}`);
        }
    }

    private async startServer(credential: string) {
        const server = this.fork("server");
        this.server = server;

        const port = await withTimeout(
            new Promise<number>((resolve, reject) => {
                server.once("message", (message) => resolve(message.port));
                server.once("exit", (code) =>
                    reject(new Error(`The server exited with code ${code}`)),
                );
                server.postMessage({ credential });
            }),
            () => server.kill(),
        );
        server.once("exit", () => {
            this.server = null;
            if (!this.stopping) {
                this.options.onServerExit();
            }
        });
        return port;
    }

    private fork(name: ServiceName) {
        const { serverDir, env } = this.options;
        const child = utilityProcess.fork(
            path.join(serverDir, `${name}.cjs`),
            [],
            {
                cwd: serverDir,
                env,
                serviceName: `BetterAINote ${name}`,
                stdio: "pipe",
            },
        );
        const log = this.openLog(name);
        child.stdout?.pipe(log, { end: false });
        child.stderr?.pipe(log, { end: false });
        // A failed log stops reading; keep the pipes empty so the child does
        // not block on its own output.
        log.once("error", () => {
            child.stdout?.resume();
            child.stderr?.resume();
        });
        return child;
    }

    private openLog(name: ServiceName) {
        let log = this.logs.get(name);
        if (!log) {
            log = createWriteStream(
                path.join(this.options.logsDir, `${name}.log`),
                { mode: 0o600 },
            );
            // A full disk must not take the whole app down with it.
            log.on("error", () => {});
            this.logs.set(name, log);
        }
        return log;
    }
}

function sendSignal(pid: number, signal: NodeJS.Signals) {
    try {
        process.kill(pid, signal);
    } catch {
        // It exited in the meantime.
    }
}

async function withTimeout<T>(task: Promise<T>, onTimeout: () => void) {
    let timer: NodeJS.Timeout | undefined;
    try {
        return await Promise.race([
            task,
            new Promise<never>((_resolve, reject) => {
                timer = setTimeout(() => {
                    onTimeout();
                    reject(new Error("Timed out while starting"));
                }, START_TIMEOUT_MS);
            }),
        ]);
    } finally {
        clearTimeout(timer);
    }
}
