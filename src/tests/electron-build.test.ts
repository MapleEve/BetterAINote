import {
    existsSync,
    lstatSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    rmSync,
    symlinkSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    resolveVstreamBundleSource,
    stageVstreamBundle,
} from "../../electron/build.mjs";
import createBuilderConfig, {
    getRequiredVstreamFiles,
    getVstreamBinaryFilename,
} from "../../electron/builder-config.mjs";

const ROOT = process.cwd();

function writePackagedFixture(
    packagedServerDir: string,
    extraFiles: string[] = [],
) {
    const requiredBaseFiles = [
        "server.cjs",
        "worker.cjs",
        "migrate.cjs",
        ".next/BUILD_ID",
        ".next/required-server-files.json",
        ".next/static/chunk.js",
        "public/assets/logo.svg",
        "node_modules/next/dist/server/lib/start-server.js",
        "node_modules/libsql/index.js",
        `node_modules/@libsql/${process.platform}-${process.arch}/index.node`,
        ...["core", "library", "transcripts", "voiceprints", "search"].map(
            (shard) => `src/db/migrations/${shard}/meta/_journal.json`,
        ),
        ...extraFiles,
    ];

    for (const rel of requiredBaseFiles) {
        const target = path.join(packagedServerDir, rel);
        mkdirSync(path.dirname(target), { recursive: true });
        writeFileSync(target, "fixture", "utf8");
    }
}

function writeVstreamBundleFixture(
    dir: string,
    {
        platform = "darwin",
        arch = "arm64",
        omit = [] as string[],
        name = "@mapleeve/vstream-asr",
    } = {},
) {
    mkdirSync(dir, { recursive: true });
    const binaryName = getVstreamBinaryFilename(platform, arch);
    const files: Record<string, string> = {
        "package.json": JSON.stringify({
            name,
            version: "0.1.1",
            main: "index.js",
        }),
        "index.js":
            "module.exports = { audioFormat: () => ({ sampleRate: 16000, channels: 1 }) };\n",
        "index.d.ts":
            "export function audioFormat(): { sampleRate: number; channels: number };\n",
        [binaryName]: "binary-fixture",
    };

    for (const [file, contents] of Object.entries(files)) {
        if (omit.includes(file)) continue;
        writeFileSync(path.join(dir, file), contents, "utf8");
    }
}

describe("electron build vstream plugin packaging", () => {
    let tempDir = "";

    beforeEach(() => {
        tempDir = mkdtempSync(path.join(tmpdir(), "betterainote-elec-build-"));
    });

    afterEach(() => {
        if (tempDir) {
            rmSync(tempDir, { recursive: true, force: true });
            tempDir = "";
        }
    });

    it("keeps private vstream package dependencies out of package.json and bun.lock", () => {
        const pkg = JSON.parse(
            readFileSync(path.join(ROOT, "package.json"), "utf8"),
        ) as {
            dependencies?: Record<string, string>;
            optionalDependencies?: Record<string, string>;
            devDependencies?: Record<string, string>;
        };
        const bunLock = readFileSync(path.join(ROOT, "bun.lock"), "utf8");

        expect(pkg.dependencies?.["@mapleeve/vstream-asr"]).toBeUndefined();
        expect(pkg.optionalDependencies).toBeUndefined();
        expect(pkg.devDependencies?.["@mapleeve/vstream-asr"]).toBeUndefined();
        expect(bunLock).not.toMatch(/https?:\/\/[^\s"]*vstream-asr/i);
        expect(bunLock).not.toContain("@mapleeve/vstream-asr");
    });

    it("keeps vstream packages external during bun build and keeps vstream-provider CJS-safe", () => {
        const buildScript = readFileSync(
            path.join(ROOT, "electron/build.mjs"),
            "utf8",
        );

        expect(buildScript).toContain('"@mapleeve/vstream-asr"');
        expect(buildScript).toContain('"vstream-asr"');
        expect(buildScript).toContain("BETTERAINOTE_VSTREAM_BUNDLE_DIR");
        expect(buildScript).toContain("BETTERAINOTE_REQUIRE_VSTREAM_BUNDLE");
        expect(buildScript).toContain("tmp/vstream-asr");

        // vstream-provider is bundled into CJS worker.cjs via `bun build --format=cjs`;
        // raw `import.meta` syntax would break Node CJS parsing at runtime.
        const vstreamProviderSource = readFileSync(
            path.join(
                ROOT,
                "src/lib/transcription/providers/vstream-provider.ts",
            ),
            "utf8",
        );
        expect(vstreamProviderSource).not.toMatch(/\bimport\.meta\b/);
    });

    it("mode 1: passes open-source packaging when no vstream source is configured and bundle is not required", () => {
        const workspaceRoot = path.join(tempDir, "workspace");
        const appDir = path.join(tempDir, "app");
        const serverDir = path.join(tempDir, "server");
        const output = path.join(tempDir, "out");
        const appOutDir = path.join(tempDir, "dist");
        const packagedServerDir = path.join(
            appOutDir,
            "BetterAINote.app/Contents/Resources/server",
        );
        mkdirSync(workspaceRoot, { recursive: true });
        mkdirSync(appDir, { recursive: true });
        mkdirSync(serverDir, { recursive: true });
        writePackagedFixture(packagedServerDir);

        const logger = { info: vi.fn() };
        const staged = stageVstreamBundle({
            targetServerDir: serverDir,
            rootDir: workspaceRoot,
            env: {},
            platform: "darwin",
            arch: "arm64",
            logger,
        });

        expect(staged.bundled).toBe(false);
        expect(staged.targetDir).toBeNull();
        expect(logger.info).toHaveBeenCalledTimes(1);
        expect(
            existsSync(
                path.join(serverDir, "node_modules/@mapleeve/vstream-asr"),
            ),
        ).toBe(false);

        expect(
            getRequiredVstreamFiles({
                platform: "darwin",
                arch: "arm64",
                vstreamBundled: false,
                requireVstreamBundle: false,
            }),
        ).toEqual([]);

        const config = createBuilderConfig({
            appDir,
            serverDir,
            output,
            vstreamBundled: staged.bundled,
            env: {},
        });
        const packager = { appInfo: { productFilename: "BetterAINote" } };

        expect(() =>
            config.afterPack({
                appOutDir,
                packager,
                electronPlatformName: "darwin",
                arch: 3, // Arch.arm64
            }),
        ).not.toThrow();
    });

    it("mode 2: injects valid BETTERAINOTE_VSTREAM_BUNDLE_DIR into server node_modules and enforces afterPack", () => {
        const workspaceRoot = path.join(tempDir, "workspace");
        const externalOrigin = path.join(tempDir, "external-origin");
        const externalLink = path.join(tempDir, "external-link");
        const appDir = path.join(tempDir, "app");
        const serverDir = path.join(tempDir, "server");
        const output = path.join(tempDir, "out");
        const appOutDir = path.join(tempDir, "dist");
        const packagedServerDir = path.join(
            appOutDir,
            "BetterAINote.app/Contents/Resources/server",
        );

        mkdirSync(workspaceRoot, { recursive: true });
        mkdirSync(appDir, { recursive: true });
        mkdirSync(serverDir, { recursive: true });
        writeVstreamBundleFixture(externalOrigin, {
            platform: "darwin",
            arch: "arm64",
        });
        symlinkSync(externalOrigin, externalLink);
        writePackagedFixture(packagedServerDir);

        const logger = { info: vi.fn() };
        const staged = stageVstreamBundle({
            targetServerDir: serverDir,
            rootDir: workspaceRoot,
            env: { BETTERAINOTE_VSTREAM_BUNDLE_DIR: externalLink },
            platform: "darwin",
            arch: "arm64",
            logger,
        });

        expect(staged.bundled).toBe(true);
        expect(staged.sourceKind).toBe("env");
        expect(staged.targetDir).toBe(
            path.join(serverDir, "node_modules/@mapleeve/vstream-asr"),
        );

        const stagedTarget = path.join(
            serverDir,
            "node_modules/@mapleeve/vstream-asr",
        );
        expect(lstatSync(stagedTarget).isSymbolicLink()).toBe(false);
        expect(existsSync(path.join(stagedTarget, "package.json"))).toBe(true);
        expect(existsSync(path.join(stagedTarget, "index.js"))).toBe(true);
        expect(existsSync(path.join(stagedTarget, "index.d.ts"))).toBe(true);
        expect(
            existsSync(
                path.join(stagedTarget, "libvstream-asr.darwin-arm64.node"),
            ),
        ).toBe(true);

        const config = createBuilderConfig({
            appDir,
            serverDir,
            output,
            vstreamBundled: staged.bundled,
            env: { BETTERAINOTE_VSTREAM_BUNDLE_DIR: externalLink },
        });
        const packager = { appInfo: { productFilename: "BetterAINote" } };

        // Fails if packaged output drops the injected files.
        expect(() =>
            config.afterPack({
                appOutDir,
                packager,
                electronPlatformName: "darwin",
                arch: 3,
            }),
        ).toThrow("libvstream-asr.darwin-arm64.node");

        // Passes once packaged app contains the injected files.
        writePackagedFixture(packagedServerDir, [
            "node_modules/@mapleeve/vstream-asr/index.js",
            "node_modules/@mapleeve/vstream-asr/libvstream-asr.darwin-arm64.node",
        ]);
        expect(() =>
            config.afterPack({
                appOutDir,
                packager,
                electronPlatformName: "darwin",
                arch: 3,
            }),
        ).not.toThrow();
    });

    it("mode 3: fails fast when BETTERAINOTE_REQUIRE_VSTREAM_BUNDLE=1 and no plugin source exists", () => {
        const workspaceRoot = path.join(tempDir, "workspace");
        const appDir = path.join(tempDir, "app");
        const serverDir = path.join(tempDir, "server");
        const output = path.join(tempDir, "out");
        const appOutDir = path.join(tempDir, "dist");
        const packagedServerDir = path.join(
            appOutDir,
            "BetterAINote.app/Contents/Resources/server",
        );
        mkdirSync(workspaceRoot, { recursive: true });
        mkdirSync(appDir, { recursive: true });
        mkdirSync(serverDir, { recursive: true });
        writePackagedFixture(packagedServerDir);

        expect(() =>
            resolveVstreamBundleSource({
                rootDir: workspaceRoot,
                env: { BETTERAINOTE_REQUIRE_VSTREAM_BUNDLE: "1" },
                platform: "darwin",
                arch: "arm64",
            }),
        ).toThrow("BETTERAINOTE_REQUIRE_VSTREAM_BUNDLE=1");

        const config = createBuilderConfig({
            appDir,
            serverDir,
            output,
            vstreamBundled: false,
            env: { BETTERAINOTE_REQUIRE_VSTREAM_BUNDLE: "1" },
        });
        const packager = { appInfo: { productFilename: "BetterAINote" } };

        expect(() =>
            config.afterPack({
                appOutDir,
                packager,
                electronPlatformName: "darwin",
                arch: 3,
            }),
        ).toThrow("libvstream-asr.darwin-arm64.node");
    });

    it("mode 4: fails fast when BETTERAINOTE_VSTREAM_BUNDLE_DIR is missing or incomplete", () => {
        const workspaceRoot = path.join(tempDir, "workspace");
        mkdirSync(workspaceRoot, { recursive: true });

        // Even if tmp/vstream-asr is valid, an invalid explicit env dir must fail fast and never fall back silently.
        writeVstreamBundleFixture(path.join(workspaceRoot, "tmp/vstream-asr"), {
            platform: "darwin",
            arch: "arm64",
        });

        const nonexistentDir = path.join(tempDir, "does-not-exist");
        expect(() =>
            resolveVstreamBundleSource({
                rootDir: workspaceRoot,
                env: { BETTERAINOTE_VSTREAM_BUNDLE_DIR: nonexistentDir },
                platform: "darwin",
                arch: "arm64",
            }),
        ).toThrow(/Invalid BETTERAINOTE_VSTREAM_BUNDLE_DIR.*does not exist/);

        const missingBinaryDir = path.join(tempDir, "missing-binary");
        writeVstreamBundleFixture(missingBinaryDir, {
            platform: "darwin",
            arch: "arm64",
            omit: ["libvstream-asr.darwin-arm64.node"],
        });
        expect(() =>
            resolveVstreamBundleSource({
                rootDir: workspaceRoot,
                env: { BETTERAINOTE_VSTREAM_BUNDLE_DIR: missingBinaryDir },
                platform: "darwin",
                arch: "arm64",
            }),
        ).toThrow("libvstream-asr.darwin-arm64.node");

        const missingIndexDir = path.join(tempDir, "missing-index");
        writeVstreamBundleFixture(missingIndexDir, {
            platform: "darwin",
            arch: "arm64",
            omit: ["index.js", "package.json"],
        });
        expect(() =>
            resolveVstreamBundleSource({
                rootDir: workspaceRoot,
                env: { BETTERAINOTE_VSTREAM_BUNDLE_DIR: missingIndexDir },
                platform: "darwin",
                arch: "arm64",
            }),
        ).toThrow(/package\.json.*index\.js/);
    });

    it("follows fallback lookup order: BETTERAINOTE_VSTREAM_BUNDLE_DIR > node_modules/@mapleeve/vstream-asr > node_modules/vstream-asr > tmp/vstream-asr", () => {
        const workspaceRoot = path.join(tempDir, "workspace");
        const scopedDir = path.join(
            workspaceRoot,
            "node_modules/@mapleeve/vstream-asr",
        );
        const unscopedDir = path.join(
            workspaceRoot,
            "node_modules/vstream-asr",
        );
        const tmpBundleDir = path.join(workspaceRoot, "tmp/vstream-asr");
        const envBundleDir = path.join(tempDir, "env-bundle");

        writeVstreamBundleFixture(tmpBundleDir, {
            platform: "darwin",
            arch: "arm64",
        });
        expect(
            resolveVstreamBundleSource({
                rootDir: workspaceRoot,
                env: {},
                platform: "darwin",
                arch: "arm64",
            }),
        ).toEqual({ sourceDir: tmpBundleDir, sourceKind: "tmp" });

        writeVstreamBundleFixture(unscopedDir, {
            platform: "darwin",
            arch: "arm64",
            name: "vstream-asr",
        });
        expect(
            resolveVstreamBundleSource({
                rootDir: workspaceRoot,
                env: {},
                platform: "darwin",
                arch: "arm64",
            }),
        ).toEqual({ sourceDir: unscopedDir, sourceKind: "node_modules" });

        writeVstreamBundleFixture(scopedDir, {
            platform: "darwin",
            arch: "arm64",
        });
        expect(
            resolveVstreamBundleSource({
                rootDir: workspaceRoot,
                env: {},
                platform: "darwin",
                arch: "arm64",
            }),
        ).toEqual({ sourceDir: scopedDir, sourceKind: "node_modules" });

        writeVstreamBundleFixture(envBundleDir, {
            platform: "darwin",
            arch: "arm64",
        });
        expect(
            resolveVstreamBundleSource({
                rootDir: workspaceRoot,
                env: { BETTERAINOTE_VSTREAM_BUNDLE_DIR: envBundleDir },
                platform: "darwin",
                arch: "arm64",
            }),
        ).toEqual({ sourceDir: envBundleDir, sourceKind: "env" });
    });
});
