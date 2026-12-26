import {
    mkdirSync,
    mkdtempSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import createBuilderConfig, {
    getRequiredVstreamFiles,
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

    it("declares @mapleeve/vstream-asr in optionalDependencies using the public release tarball", () => {
        const pkg = JSON.parse(
            readFileSync(path.join(ROOT, "package.json"), "utf8"),
        ) as {
            dependencies?: Record<string, string>;
            optionalDependencies?: Record<string, string>;
        };

        expect(pkg.dependencies?.["@mapleeve/vstream-asr"]).toBeUndefined();
        expect(pkg.optionalDependencies?.["@mapleeve/vstream-asr"]).toBe(
            "https://github.com/MapleEve/vstream-asr/releases/download/v0.1.1/mapleeve-vstream-asr-0.1.1.tgz",
        );
    });

    it("keeps vstream packages external during bun build and stages @mapleeve/vstream-asr into server node_modules", () => {
        const buildScript = readFileSync(
            path.join(ROOT, "electron/build.mjs"),
            "utf8",
        );

        expect(buildScript).toContain('"@mapleeve/vstream-asr"');
        expect(buildScript).toContain('"vstream-asr"');
        expect(buildScript).toContain(
            'process.platform === "darwin" && process.arch === "arm64"',
        );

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

    it("requires vstream index.js and darwin-arm64 native addon on macOS arm64, and only checks other platforms when installed", () => {
        const missingDir = path.join(tempDir, "missing-vstream");
        const installedDir = path.join(tempDir, "installed-vstream");
        mkdirSync(installedDir, { recursive: true });

        expect(
            getRequiredVstreamFiles({
                platform: "darwin",
                arch: "arm64",
                installedDir: missingDir,
            }),
        ).toEqual([
            "node_modules/@mapleeve/vstream-asr/index.js",
            "node_modules/@mapleeve/vstream-asr/libvstream-asr.darwin-arm64.node",
        ]);

        expect(
            getRequiredVstreamFiles({
                platform: "linux",
                arch: "x64",
                installedDir: missingDir,
            }),
        ).toEqual([]);

        expect(
            getRequiredVstreamFiles({
                platform: "linux",
                arch: "x64",
                installedDir,
            }),
        ).toEqual(["node_modules/@mapleeve/vstream-asr/index.js"]);
    });

    it("enforces vstream bundle presence in afterPack for darwin-arm64 and skips cleanly on linux when absent", () => {
        const appDir = path.join(tempDir, "app");
        const serverDir = path.join(tempDir, "server");
        const output = path.join(tempDir, "out");
        const appOutDir = path.join(tempDir, "dist");
        const packagedServerDir = path.join(
            appOutDir,
            "BetterAINote.app/Contents/Resources/server",
        );
        mkdirSync(appDir, { recursive: true });
        mkdirSync(serverDir, { recursive: true });
        writePackagedFixture(packagedServerDir);

        const config = createBuilderConfig({ appDir, serverDir, output });
        const packager = { appInfo: { productFilename: "BetterAINote" } };

        expect(() =>
            config.afterPack({
                appOutDir,
                packager,
                electronPlatformName: "darwin",
                arch: 3, // Arch.arm64
            }),
        ).toThrow("libvstream-asr.darwin-arm64.node");

        expect(() =>
            config.afterPack({
                appOutDir,
                packager,
                electronPlatformName: "linux",
                arch: 1, // Arch.x64
            }),
        ).not.toThrow();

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
});
