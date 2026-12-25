import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { APP_ORIGIN } from "./access-gate";
import type { AppSecrets } from "./secrets";

const DATA_DIR_SWITCH = "--data-dir=";
const DATABASE_NAME = "betterainote";
const DATABASE_SUFFIXES = [
    "",
    "-library",
    "-transcripts",
    "-voiceprints",
    "-search",
    "-words",
];

/** Returns null when nothing is configured and the default applies. */
export function readConfiguredDataDir(
    argv: readonly string[],
    env: Record<string, string | undefined>,
) {
    const argument = argv.find((value) => value.startsWith(DATA_DIR_SWITCH));
    const configured =
        argument === undefined
            ? env.BETTERAINOTE_DATA_DIR
            : argument.slice(DATA_DIR_SWITCH.length);
    if (configured === undefined) {
        return null;
    }
    // Falling back to the default would write into the user's real data.
    if (!path.isAbsolute(configured)) {
        throw new Error("The data directory must be an absolute path.");
    }
    return path.resolve(configured);
}

export function getDataPaths(dataDir: string) {
    const databaseDir = path.join(dataDir, "db");
    return {
        audio: path.join(dataDir, "audio"),
        database: path.join(databaseDir, `${DATABASE_NAME}.db`),
        databases: DATABASE_SUFFIXES.map((suffix) =>
            path.join(databaseDir, `${DATABASE_NAME}${suffix}.db`),
        ),
        logs: path.join(dataDir, "logs"),
        secrets: path.join(dataDir, "secrets.json"),
        state: path.join(dataDir, "state.json"),
    };
}

export type DataPaths = ReturnType<typeof getDataPaths>;

export function hasExistingData(paths: DataPaths) {
    return (
        paths.databases.some((file) => existsSync(file)) ||
        (existsSync(paths.audio) && readdirSync(paths.audio).length > 0)
    );
}

/**
 * The whole environment of the server, worker and migration processes. Nothing
 * is inherited, so a variable set on the user's machine cannot redirect the
 * database or replace a key. Only explicit optional vstream plugin overrides
 * are forwarded.
 */
export function buildServiceEnv(
    paths: DataPaths,
    secrets: AppSecrets,
    hostEnv: Record<string, string | undefined> = process.env,
) {
    const vstreamModule = hostEnv.BETTERAINOTE_VSTREAM_MODULE?.trim();
    const vstreamAsrModule = hostEnv.VSTREAM_ASR_MODULE?.trim();

    return {
        APP_URL: APP_ORIGIN,
        BETTER_AUTH_SECRET: secrets.authSecret,
        DATABASE_PATH: paths.database,
        ENCRYPTION_KEY: secrets.encryptionKey,
        LOCAL_STORAGE_PATH: paths.audio,
        NEXT_TELEMETRY_DISABLED: "1",
        NODE_ENV: "production",
        PATH: "/usr/bin:/bin:/usr/sbin:/sbin",
        ...(vstreamModule
            ? { BETTERAINOTE_VSTREAM_MODULE: vstreamModule }
            : {}),
        ...(vstreamAsrModule ? { VSTREAM_ASR_MODULE: vstreamAsrModule } : {}),
    };
}
