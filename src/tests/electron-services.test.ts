import { EventEmitter } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

class FakeProcess extends EventEmitter {
    stdout = new PassThrough();
    stderr = new PassThrough();
    postMessage = vi.fn();
    kill = vi.fn();
    pid: number | undefined;

    constructor(
        readonly file: string,
        pid: number,
    ) {
        super();
        this.pid = pid;
    }

    exit(code = 0) {
        this.pid = undefined;
        this.emit("exit", code);
    }
}

const { forked, fork } = vi.hoisted(() => {
    const forked: unknown[] = [];
    return { forked, fork: vi.fn() };
});
vi.mock("electron", () => ({ utilityProcess: { fork } }));

import { Services } from "../../electron/services";

const processes = forked as FakeProcess[];
const latest = (name: string) => {
    const found = processes.findLast((child) => child.file === `${name}.cjs`);
    if (!found) throw new Error(`${name} was not started`);
    return found;
};

describe("desktop services", () => {
    let logsDir: string;
    let signals: Array<[number, unknown]>;
    const onServerExit = vi.fn();
    const onWorkerGaveUp = vi.fn();
    let services: Services;

    beforeEach(() => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
        logsDir = mkdtempSync(path.join(tmpdir(), "betterainote-services-"));
        processes.length = 0;
        fork.mockReset();
        fork.mockImplementation((file: string) => {
            const child = new FakeProcess(
                path.basename(file),
                900_000 + processes.length,
            );
            processes.push(child);
            return child;
        });
        onServerExit.mockReset();
        onWorkerGaveUp.mockReset();
        signals = [];
        vi.spyOn(process, "kill").mockImplementation((pid, signal) => {
            signals.push([pid, signal]);
            return true;
        });
        services = new Services({
            serverDir: "/server",
            logsDir,
            env: { DATABASE_PATH: "/data/db" },
            onServerExit,
            onWorkerGaveUp,
        });
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vi.useRealTimers();
        rmSync(logsDir, { recursive: true, force: true });
    });

    async function startServer() {
        const started = services.start("credential");
        latest("migrate").exit(0);
        await vi.waitFor(() => latest("server"));
        latest("server").emit("message", { port: 4321 });
        return started;
    }

    it("starts the server only after the migration succeeded", async () => {
        const failed = services.start("credential");
        latest("migrate").exit(1);

        await expect(failed).rejects.toThrow("migration failed");
        expect(processes).toHaveLength(1);

        await expect(startServer()).resolves.toBe(4321);
        expect(latest("server").postMessage).toHaveBeenCalledWith({
            credential: "credential",
        });
        // Anything on the command line or in the environment is visible to
        // other programs of the user.
        expect(JSON.stringify(fork.mock.calls)).not.toContain("credential");
    });

    it("does not start the server after a quit during the migration", async () => {
        const started = services.start("credential");
        const stopped = services.stop();
        latest("migrate").exit(0);

        await expect(started).rejects.toThrow("Stopped while starting");
        await stopped;
        expect(processes).toHaveLength(1);
    });

    it("gives running services ten seconds before killing them", async () => {
        await startServer();
        services.startWorker();
        const worker = latest("worker");
        const server = latest("server");
        const [workerPid, serverPid] = [worker.pid, server.pid];

        const stopped = services.stop();
        expect(services.stop()).toBe(stopped);
        expect(signals).toEqual([
            [workerPid, "SIGTERM"],
            [serverPid, "SIGTERM"],
        ]);
        // Electron's own kill() would end the child after two seconds.
        expect(worker.kill).not.toHaveBeenCalled();
        expect(server.kill).not.toHaveBeenCalled();

        server.exit(0);
        await vi.advanceTimersByTimeAsync(9_900);
        expect(signals).toHaveLength(2);
        await vi.advanceTimersByTimeAsync(200);
        expect(signals.slice(2)).toEqual([[workerPid, "SIGKILL"]]);

        worker.exit(0);
        await stopped;
        expect(onServerExit).not.toHaveBeenCalled();
        expect(processes).toHaveLength(3);
    });

    it("stops at once when the services are already gone", async () => {
        await startServer();
        latest("server").exit(1);

        await services.stop();

        expect(onServerExit).toHaveBeenCalledOnce();
        expect(signals).toEqual([]);
    });

    it("restarts a crashing worker three times in five minutes", async () => {
        services.startWorker();
        for (let crash = 1; crash <= 3; crash++) {
            latest("worker").exit(1);
            expect(processes).toHaveLength(crash + 1);
        }
        latest("worker").exit(1);
        expect(processes).toHaveLength(4);
        expect(onWorkerGaveUp).toHaveBeenCalledOnce();
    });

    it("forgets worker crashes that are long past", async () => {
        services.startWorker();
        for (let crash = 1; crash <= 6; crash++) {
            latest("worker").exit(1);
            await vi.advanceTimersByTimeAsync(2 * 60_000);
        }
        expect(processes).toHaveLength(7);
        expect(onWorkerGaveUp).not.toHaveBeenCalled();
    });

    it("keeps the output of a service in its own log", async () => {
        await startServer();
        latest("server").stderr.write("[server] request failed\n");

        await vi.waitFor(() =>
            expect(
                readFileSync(path.join(logsDir, "server.log"), "utf8"),
            ).toContain("request failed"),
        );
    });
});
