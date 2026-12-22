import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { setDesktopLocalUser } from "../src/lib/platform/desktop-session";
import { ensureLocalUser } from "./local-user";
import { createRequestServer, type RequestHandler } from "./request-server";

// Below the 10 seconds after which the main process ends this one.
const SHUTDOWN_TIMEOUT_MS = 8_000;

// This process runs in the packaged server directory, next to Next itself.
const serverDir = process.cwd();
const serverRequire = createRequire(path.join(serverDir, "package.json"));

interface StartServerModule {
    getRequestHandlers(options: {
        dir: string;
        port: number;
        isDev: boolean;
        server: unknown;
        hostname: string;
        minimalMode: boolean;
        quiet: boolean;
    }): Promise<{ requestHandler: RequestHandler }>;
}

async function start(credential: string) {
    const databasePath = process.env.DATABASE_PATH;
    if (!databasePath) {
        throw new Error("DATABASE_PATH is not set");
    }

    const gate = createRequestServer(credential);
    process.on("SIGTERM", () => {
        void gate.drain(SHUTDOWN_TIMEOUT_MS).finally(() => process.exit(0));
    });
    const port = await gate.listen();

    // Only now, with the gate in place, may requests run as the local user.
    setDesktopLocalUser(
        await ensureLocalUser(pathToFileURL(databasePath).href),
    );

    const { config } = JSON.parse(
        readFileSync(
            path.join(serverDir, ".next/required-server-files.json"),
            "utf8",
        ),
    );
    process.env.__NEXT_PRIVATE_STANDALONE_CONFIG = JSON.stringify(config);

    // The same internal entry that the generated standalone server.js uses.
    // Next is pinned to an exact version; recheck this on every upgrade.
    const { getRequestHandlers } = serverRequire(
        "next/dist/server/lib/start-server",
    ) as StartServerModule;
    const { requestHandler } = await getRequestHandlers({
        dir: serverDir,
        port,
        isDev: false,
        server: gate.server,
        hostname: "127.0.0.1",
        minimalMode: false,
        quiet: true,
    });
    gate.setHandler(requestHandler);
    process.parentPort.postMessage({ port });
}

process.parentPort.once("message", ({ data }) => {
    start(data.credential).catch((error) => {
        console.error("[server] failed to start:", error);
        process.exit(1);
    });
});
