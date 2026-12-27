import {
    existsSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    rmSync,
    statSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createClient } from "@libsql/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDatabaseLayout } from "@/db/paths";
import {
    buildServiceEnv,
    getDataPaths,
    hasExistingData,
    readConfiguredDataDir,
} from "../../electron/data-dir";
import { ensureLocalUser, LOCAL_USER_ID } from "../../electron/local-user";
import { buildMenuTemplate } from "../../electron/menu";
import { describeSecretsError, getMessages } from "../../electron/messages";
import { loadOrCreateSecrets, type SecretCipher } from "../../electron/secrets";

let directory: string;

beforeEach(() => {
    directory = mkdtempSync(path.join(tmpdir(), "betterainote electron "));
});

afterEach(() => {
    vi.unstubAllGlobals();
    rmSync(directory, { recursive: true, force: true });
});

function createCipher(key = 0x5a, available = true): SecretCipher {
    const flip = (value: Buffer) =>
        Buffer.from(value.map((byte) => byte ^ key));
    return {
        isEncryptionAvailable: () => available,
        encryptString: (value) => flip(Buffer.from(value)),
        decryptString: (value) => flip(value).toString(),
    };
}

describe("desktop data directory", () => {
    it("uses the argument, then the variable, then the default", () => {
        const env = { BETTERAINOTE_DATA_DIR: "/tmp/from-env" };
        expect(readConfiguredDataDir(["--data-dir=/tmp/from-arg"], env)).toBe(
            "/tmp/from-arg",
        );
        expect(readConfiguredDataDir([], env)).toBe("/tmp/from-env");
        expect(readConfiguredDataDir([], {})).toBeNull();
    });

    it("refuses a bad value instead of falling back to real data", () => {
        for (const value of ["", "relative/path", "~/data"]) {
            expect(() =>
                readConfiguredDataDir([`--data-dir=${value}`], {}),
            ).toThrow("absolute path");
            expect(() =>
                readConfiguredDataDir([], { BETTERAINOTE_DATA_DIR: value }),
            ).toThrow("absolute path");
        }
    });

    it("knows every database file the services create", () => {
        const paths = getDataPaths(directory);
        for (const file of Object.values(getDatabaseLayout(paths.database))) {
            expect(paths.databases).toContain(file);
        }
    });

    it("treats any database or audio file as existing data", () => {
        const paths = getDataPaths(directory);
        expect(hasExistingData(paths)).toBe(false);
        mkdirSync(paths.audio);
        expect(hasExistingData(paths)).toBe(false);

        writeFileSync(path.join(paths.audio, "a.wav"), "");
        expect(hasExistingData(paths)).toBe(true);
        rmSync(paths.audio, { recursive: true });

        mkdirSync(path.dirname(paths.database));
        for (const file of paths.databases) {
            writeFileSync(file, "");
            expect(hasExistingData(paths)).toBe(true);
            rmSync(file);
        }
    });

    it("builds the service environment without the user's own variables except explicit vstream plugin and decoder overrides", () => {
        const secrets = {
            authSecret: "a".repeat(64),
            encryptionKey: "b".repeat(64),
        };
        const paths = getDataPaths(directory);
        const poisonedHostEnv: Record<string, string | undefined> = {
            DATABASE_PATH: "/tmp/other.db",
            ENCRYPTION_KEY: "c".repeat(64),
            BETTER_AUTH_SECRET: "d".repeat(64),
            HTTP_PROXY: "http://proxy.example.test",
            NODE_OPTIONS: "--require /tmp/evil.cjs",
            UNRELATED_SECRET: "leak",
            HOME: "/Users/example",
            XDG_CACHE_HOME: "/Users/example/.cache",
            BETTERAINOTE_VSTREAM_MODULE: "/opt/vstream/index.cjs",
            VSTREAM_ASR_MODULE: "/opt/vstream/fallback.cjs",
            FFMPEG_PATH: "/opt/homebrew/bin/ffmpeg",
        };

        const darwinEnv = buildServiceEnv(
            paths,
            secrets,
            poisonedHostEnv,
            "darwin",
        );
        expect(darwinEnv.DATABASE_PATH).toBe(paths.database);
        expect(darwinEnv.LOCAL_STORAGE_PATH).toBe(paths.audio);
        expect(path.isAbsolute(darwinEnv.LOCAL_STORAGE_PATH)).toBe(true);
        expect(darwinEnv.ENCRYPTION_KEY).toBe(secrets.encryptionKey);
        expect(darwinEnv.BETTER_AUTH_SECRET).toBe(secrets.authSecret);
        expect(darwinEnv.PATH).toBe(
            "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin",
        );
        expect(darwinEnv.HOME).toBe("/Users/example");
        expect(darwinEnv.XDG_CACHE_HOME).toBe("/Users/example/.cache");
        expect(darwinEnv.BETTERAINOTE_VSTREAM_MODULE).toBe(
            "/opt/vstream/index.cjs",
        );
        expect(darwinEnv.VSTREAM_ASR_MODULE).toBe("/opt/vstream/fallback.cjs");
        expect(darwinEnv.FFMPEG_PATH).toBe("/opt/homebrew/bin/ffmpeg");
        expect(darwinEnv).not.toHaveProperty("HTTP_PROXY");
        expect(darwinEnv).not.toHaveProperty("NODE_OPTIONS");
        expect(darwinEnv).not.toHaveProperty("UNRELATED_SECRET");

        const linuxEnv = buildServiceEnv(
            paths,
            secrets,
            {
                ...poisonedHostEnv,
                HOME: "/home/example",
                XDG_CACHE_HOME: "/home/example/.cache",
                FFMPEG_PATH: "/usr/bin/ffmpeg",
            },
            "linux",
        );
        expect(linuxEnv.PATH).toBe(
            "/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin",
        );
        expect(linuxEnv.HOME).toBe("/home/example");
        expect(linuxEnv.XDG_CACHE_HOME).toBe("/home/example/.cache");
        expect(linuxEnv.FFMPEG_PATH).toBe("/usr/bin/ffmpeg");
        expect(linuxEnv.DATABASE_PATH).toBe(paths.database);
        expect(linuxEnv.ENCRYPTION_KEY).toBe(secrets.encryptionKey);
        expect(linuxEnv).not.toHaveProperty("HTTP_PROXY");
        expect(linuxEnv).not.toHaveProperty("NODE_OPTIONS");
        expect(linuxEnv).not.toHaveProperty("UNRELATED_SECRET");

        const winEnv = buildServiceEnv(
            paths,
            secrets,
            {
                ...poisonedHostEnv,
                SYSTEMROOT: "C:\\Windows",
                ComSpec: "C:\\Windows\\System32\\cmd.exe",
                PATHEXT: ".COM;.EXE;.BAT;.CMD",
                USERPROFILE: "C:\\Users\\example",
                LOCALAPPDATA: "C:\\Users\\example\\AppData\\Local",
                APPDATA: "C:\\Users\\example\\AppData\\Roaming",
                TEMP: "C:\\Users\\example\\AppData\\Local\\Temp",
                TMP: "C:\\Users\\example\\AppData\\Local\\Temp",
                Path: "C:\\Windows\\System32;C:\\ffmpeg\\bin",
                FFMPEG_PATH: "C:\\ffmpeg\\bin\\ffmpeg.exe",
            },
            "win32",
        );
        expect(winEnv.PATH).toBe("C:\\Windows\\System32;C:\\ffmpeg\\bin");
        expect(winEnv.SystemRoot).toBe("C:\\Windows");
        expect(winEnv.ComSpec).toBe("C:\\Windows\\System32\\cmd.exe");
        expect(winEnv.PATHEXT).toBe(".COM;.EXE;.BAT;.CMD");
        expect(winEnv.USERPROFILE).toBe("C:\\Users\\example");
        expect(winEnv.LOCALAPPDATA).toBe("C:\\Users\\example\\AppData\\Local");
        expect(winEnv.APPDATA).toBe("C:\\Users\\example\\AppData\\Roaming");
        expect(winEnv.TEMP).toBe("C:\\Users\\example\\AppData\\Local\\Temp");
        expect(winEnv.TMP).toBe("C:\\Users\\example\\AppData\\Local\\Temp");
        expect(winEnv.FFMPEG_PATH).toBe("C:\\ffmpeg\\bin\\ffmpeg.exe");
        expect(winEnv.DATABASE_PATH).toBe(paths.database);
        expect(winEnv.ENCRYPTION_KEY).toBe(secrets.encryptionKey);
        expect(winEnv).not.toHaveProperty("HTTP_PROXY");
        expect(winEnv).not.toHaveProperty("NODE_OPTIONS");
        expect(winEnv).not.toHaveProperty("UNRELATED_SECRET");
        expect(winEnv).not.toHaveProperty("HOME");

        const winFallbackEnv = buildServiceEnv(paths, secrets, {}, "win32");
        expect(winFallbackEnv.PATH).toBe("C:\\Windows\\System32;C:\\Windows");
    });

    it("builds platform-appropriate application menus and localized messages for darwin, win32, and linux", () => {
        const darwinEn = getMessages("en-US", "darwin");
        const winEn = getMessages("en-US", "win32");
        const linuxEn = getMessages("en-US", "linux");
        const darwinZh = getMessages("zh-CN", "darwin");
        const winZh = getMessages("zh-CN", "win32");
        const linuxZh = getMessages("zh-CN", "linux");

        expect(darwinEn.file).toBe("File");
        expect(darwinZh.file).toBe("文件");

        expect(darwinEn.secretsUnavailable).toContain("macOS keychain");
        expect(darwinZh.secretsUnavailable).toContain("macOS 钥匙串");

        expect(winEn.secretsUnavailable).toContain(
            "Windows credential storage",
        );
        expect(winEn.secretsUnavailable).not.toContain("macOS");
        expect(winEn.secretsUnreadable).toContain("Windows credential storage");
        expect(winZh.secretsUnavailable).toContain("Windows 凭据存储");
        expect(winZh.secretsUnavailable).not.toContain("macOS");

        expect(linuxEn.secretsUnavailable).toContain("system keyring");
        expect(linuxEn.secretsUnavailable).not.toContain("macOS");
        expect(linuxEn.secretsUnreadable).toContain("system keyring");
        expect(linuxZh.secretsUnavailable).toContain("系统密钥环");
        expect(linuxZh.secretsUnavailable).not.toContain("macOS");

        const macMenu = buildMenuTemplate(darwinEn, "darwin");
        expect(macMenu.map((item) => item.label)).toEqual([
            "BetterAINote",
            "Edit",
            "View",
            "Window",
        ]);
        expect(
            (macMenu[3].submenu as Array<{ role?: string }>).map(
                (item) => item.role,
            ),
        ).toEqual(["minimize", "zoom", "close"]);

        for (const platform of ["win32", "linux"] as const) {
            const menu = buildMenuTemplate(
                getMessages("en-US", platform),
                platform,
            );
            expect(menu.map((item) => item.label)).toEqual([
                "File",
                "Edit",
                "View",
                "Window",
            ]);
            expect(
                (menu[0].submenu as Array<{ role?: string }>).map(
                    (item) => item.role,
                ),
            ).toEqual(["quit"]);
            expect(
                (menu[3].submenu as Array<{ role?: string }>).map(
                    (item) => item.role,
                ),
            ).toEqual(["minimize", "close"]);

            const zhMenu = buildMenuTemplate(
                getMessages("zh-CN", platform),
                platform,
            );
            expect(zhMenu[0].label).toBe("文件");
        }
    });
});

describe("desktop secrets", () => {
    const load = (
        cipher: SecretCipher,
        hasData = false,
        file = getDataPaths(directory).secrets,
    ) => loadOrCreateSecrets({ file, cipher, hasExistingData: hasData });

    it("creates the keys once and returns the same ones afterwards", () => {
        const { secrets: file } = getDataPaths(directory);
        const created = load(createCipher());

        expect(created.encryptionKey).toMatch(/^[0-9a-f]{64}$/);
        expect(created.authSecret).not.toBe(created.encryptionKey);
        expect(readFileSync(file, "utf8")).not.toContain(created.encryptionKey);
        expect(statSync(file).mode & 0o777).toBe(0o600);
        expect(readdirSync(directory)).toEqual(["secrets.json"]);

        // Also when the first launch stopped before creating the databases.
        expect(load(createCipher(), false)).toEqual(created);
        expect(load(createCipher(), true)).toEqual(created);
    });

    it("never replaces keys it cannot read", () => {
        const { secrets: file } = getDataPaths(directory);
        load(createCipher());
        const stored = readFileSync(file, "utf8");

        for (const [cipher, code] of [
            [createCipher(0x11), "unreadable"],
            [createCipher(0x5a, false), "unavailable"],
        ] as const) {
            expect(() => load(cipher)).toThrow(
                expect.objectContaining({ code }),
            );
            expect(readFileSync(file, "utf8")).toBe(stored);
        }

        for (const damaged of ["", "{}", stored.slice(0, 40)]) {
            writeFileSync(file, damaged);
            expect(() => load(createCipher())).toThrow(
                expect.objectContaining({ code: "unreadable" }),
            );
            expect(readFileSync(file, "utf8")).toBe(damaged);
        }
    });

    it("does not create keys for data that was encrypted with others", () => {
        const { secrets: file } = getDataPaths(directory);
        expect(() => load(createCipher(), true)).toThrow(
            expect.objectContaining({ code: "missing" }),
        );
        expect(() => load(createCipher(0x5a, false))).toThrow(
            expect.objectContaining({ code: "unavailable" }),
        );
        expect(existsSync(file)).toBe(false);
    });

    it("explains each problem in the system language", () => {
        for (const code of ["unavailable", "missing", "unreadable"] as const) {
            const zh = describeSecretsError(getMessages("zh-CN"), code, "/f");
            const en = describeSecretsError(getMessages("en-US"), code, "/f");
            expect(zh).toMatch(/[\u4e00-\u9fff]/);
            expect(en).not.toMatch(/[\u4e00-\u9fff]/);
        }
    });
});

describe("desktop local user", () => {
    it("stays the same single user on every launch", async () => {
        const url = pathToFileURL(path.join(directory, "core.db")).href;
        const client = createClient({ url });
        const baseline = readFileSync(
            path.join(
                process.cwd(),
                "src/db/migrations/core/0000_core_baseline.sql",
            ),
            "utf8",
        );
        await client.executeMultiple(
            baseline.replaceAll("--> statement-breakpoint", ""),
        );

        const [first, second] = await Promise.all([
            ensureLocalUser(url),
            ensureLocalUser(url),
        ]);
        await client.execute("UPDATE users SET name = 'Renamed'");
        const third = await ensureLocalUser(url);

        expect(first.id).toBe(LOCAL_USER_ID);
        expect(second).toEqual(first);
        expect(third).toEqual({ ...first, name: "Renamed" });
        expect(first.createdAt.getTime()).toBeGreaterThan(0);
        const { rows } = await client.execute(
            "SELECT count(*) AS total FROM users",
        );
        expect(rows[0].total).toBe(1);
        client.close();
    });
});

describe("desktop session", () => {
    it("signs in the local user only where the server entry set one", async () => {
        vi.resetModules();
        const { auth } = await import("@/lib/auth");
        const { getDesktopSession, setDesktopLocalUser } = await import(
            "@/lib/platform/desktop-session"
        );
        const key = Symbol.for("betterainote.desktop.local-user");

        // What a web deployment has, whatever its environment says.
        vi.stubEnv("BETTERAINOTE_DESKTOP", "1");
        expect(getDesktopSession()).toBeNull();
        await expect(
            auth.api.getSession({ headers: new Headers() }),
        ).resolves.toBeNull();
        vi.unstubAllEnvs();

        const now = new Date();
        setDesktopLocalUser({
            id: LOCAL_USER_ID,
            name: "Local",
            email: "desktop@local.betterainote.test",
            createdAt: now,
            updatedAt: now,
        });
        try {
            const session = await auth.api.getSession({
                headers: new Headers(),
            });
            expect(session?.user.id).toBe(LOCAL_USER_ID);
            expect(session?.session.expiresAt.getTime()).toBeGreaterThan(
                Date.now(),
            );
        } finally {
            delete (globalThis as Record<symbol, unknown>)[key];
        }
    });
});

describe("SQLite column types", () => {
    // libsql crashes Electron's utility process when it reads a BLOB.
    it("has no BLOB columns", () => {
        const migrations = path.join(process.cwd(), "src/db/migrations");
        const sources = readdirSync(migrations, { recursive: true })
            .map(String)
            .filter((file) => file.endsWith(".sql"))
            .map((file) => path.join(migrations, file));
        sources.push(
            path.join(process.cwd(), "src/db/migrate.ts"),
            path.join(
                process.cwd(),
                "src/server/modules/transcription/word-artifacts.ts",
            ),
        );

        expect(sources.length).toBeGreaterThan(5);
        for (const file of sources) {
            expect(readFileSync(file, "utf8"), file).not.toMatch(/\bblob\b/i);
        }
    });
});
