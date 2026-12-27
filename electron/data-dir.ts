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

function pickNonEmpty(
    env: Record<string, string | undefined>,
    ...keys: string[]
): string | undefined {
    for (const key of keys) {
        const value = env[key]?.trim();
        if (value) {
            return value;
        }
    }
    return undefined;
}

/**
 * The whole environment of the server, worker and migration processes. Nothing
 * unrelated is inherited, so a variable set on the user's machine cannot
 * redirect the database, replace a key, or alter runtime behavior. Only minimal
 * platform variables and explicit optional plugin/decoder overrides are
 * forwarded.
 */
export function buildServiceEnv(
    paths: DataPaths,
    secrets: AppSecrets,
    hostEnv: Record<string, string | undefined> = process.env,
    platform: NodeJS.Platform = process.platform,
): Record<string, string> {
    const env: Record<string, string> = {
        APP_URL: APP_ORIGIN,
        BETTER_AUTH_SECRET: secrets.authSecret,
        DATABASE_PATH: paths.database,
        ENCRYPTION_KEY: secrets.encryptionKey,
        LOCAL_STORAGE_PATH: paths.audio,
        NEXT_TELEMETRY_DISABLED: "1",
        NODE_ENV: "production",
    };

    const forward = (targetKey: string, ...sourceKeys: string[]) => {
        const value = pickNonEmpty(hostEnv, ...sourceKeys);
        if (value) {
            env[targetKey] = value;
        }
    };

    if (platform === "win32") {
        env.PATH =
            pickNonEmpty(hostEnv, "PATH", "Path") ??
            "C:\\Windows\\System32;C:\\Windows";
        forward("SystemRoot", "SystemRoot", "SYSTEMROOT");
        forward("ComSpec", "ComSpec", "COMSPEC");
        forward("PATHEXT", "PATHEXT");
        forward("USERPROFILE", "USERPROFILE");
        forward("LOCALAPPDATA", "LOCALAPPDATA");
        forward("APPDATA", "APPDATA");
        forward("TEMP", "TEMP");
        forward("TMP", "TMP");
    } else {
        env.PATH =
            platform === "darwin"
                ? "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
                : "/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin";
        forward("HOME", "HOME");
        forward("XDG_CACHE_HOME", "XDG_CACHE_HOME");
    }

    forward("BETTERAINOTE_VSTREAM_MODULE", "BETTERAINOTE_VSTREAM_MODULE");
    forward("VSTREAM_ASR_MODULE", "VSTREAM_ASR_MODULE");
    forward("FFMPEG_PATH", "FFMPEG_PATH");

    return env;
}
