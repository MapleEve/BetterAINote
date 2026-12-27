import {
    existsSync,
    lstatSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    rmSync,
    symlinkSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    parseBuildTarget,
    resolveLibsqlNativeDir,
    resolveVstreamBundleSource,
    stageVstreamBundle,
} from "../../electron/build.mjs";
import createBuilderConfig, {
    detectLibc,
    getLibsqlNativePackage,
    getPackagedServerDir,
    getRequiredServerFiles,
    getRequiredVstreamFiles,
    getVstreamBinaryFilename,
    normalizeArch,
} from "../../electron/builder-config.mjs";

const ROOT = process.cwd();

const UNIVERSAL_VSTREAM_BINARIES = [
    "libvstream-asr.darwin-arm64.node",
    "libvstream-asr.darwin-x64.node",
    "libvstream-asr.win32-x64-msvc.node",
    "libvstream-asr.linux-x64-gnu.node",
] as const;

function writePackagedFixture(
    packagedServerDir: string,
    extraFiles: string[] = [],
    {
        platform = process.platform,
        arch = process.arch,
        libc,
        omit = [] as string[],
    }: {
        platform?: string;
        arch?: string;
        libc?: string;
        omit?: string[];
    } = {},
) {
    const requiredBaseFiles = [
        ...getRequiredServerFiles({ platform, arch, libc }).map((entry) => {
            if (entry === ".next/static") return ".next/static/chunk.js";
            if (entry === "public/assets") return "public/assets/logo.svg";
            return entry;
        }),
        ...extraFiles,
    ];

    for (const rel of requiredBaseFiles) {
        if (omit.includes(rel)) continue;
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
        libc,
        omit = [] as string[],
        name = "@mapleeve/vstream-asr",
    }: {
        platform?: string;
        arch?: string;
        libc?: string;
        omit?: string[];
        name?: string;
    } = {},
) {
    mkdirSync(dir, { recursive: true });
    const binaryName = getVstreamBinaryFilename(platform, arch, libc);
    const files: Record<string, string> = {
        "package.json": JSON.stringify({
            name,
            version: "0.2.0",
            main: "index.js",
        }),
        "index.js":
            "module.exports = { audioFormat: () => ({ sampleRate: 16000, channels: 1 }) };\n",
        "index.d.ts":
            "export function audioFormat(): { sampleRate: number; channels: number };\n",
        [binaryName]: `binary-fixture:${binaryName}`,
    };

    for (const [file, contents] of Object.entries(files)) {
        if (omit.includes(file)) continue;
        writeFileSync(path.join(dir, file), contents, "utf8");
    }
}

function writeUniversalVstreamBundleFixture(
    dir: string,
    { includeTypes = true } = {},
) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(
        path.join(dir, "package.json"),
        JSON.stringify({
            name: "@mapleeve/vstream-asr",
            version: "0.2.0",
            main: "index.js",
        }),
        "utf8",
    );
    writeFileSync(
        path.join(dir, "index.js"),
        "module.exports = { audioFormat: () => ({ sampleRate: 16000, channels: 1 }) };\n",
        "utf8",
    );
    if (includeTypes) {
        writeFileSync(
            path.join(dir, "index.d.ts"),
            "export function audioFormat(): { sampleRate: number; channels: number };\n",
            "utf8",
        );
    }
    writeFileSync(path.join(dir, "README.md"), "# universal fixture\n", "utf8");
    for (const binary of UNIVERSAL_VSTREAM_BINARIES) {
        writeFileSync(path.join(dir, binary), `binary:${binary}`, "utf8");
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

    it("resolves vstream binary filenames and @libsql native packages across supported platforms and rejects unsupported combos", () => {
        expect(normalizeArch(0)).toBe("ia32");
        expect(normalizeArch(1)).toBe("x64");
        expect(normalizeArch(3)).toBe("arm64");
        expect(normalizeArch("arm64")).toBe("arm64");
        expect(normalizeArch(undefined)).toBe(process.arch);

        expect(detectLibc("linux", "gnu")).toBe("gnu");
        expect(detectLibc("linux", "musl")).toBe("musl");
        expect(detectLibc("darwin")).toBe("gnu");

        expect(getVstreamBinaryFilename("darwin", "arm64")).toBe(
            "libvstream-asr.darwin-arm64.node",
        );
        expect(getVstreamBinaryFilename("darwin", "x64")).toBe(
            "libvstream-asr.darwin-x64.node",
        );
        expect(getVstreamBinaryFilename("win32", "x64")).toBe(
            "libvstream-asr.win32-x64-msvc.node",
        );
        expect(getVstreamBinaryFilename("win32", "arm64")).toBe(
            "libvstream-asr.win32-arm64-msvc.node",
        );
        expect(getVstreamBinaryFilename("win32", "ia32")).toBe(
            "libvstream-asr.win32-ia32-msvc.node",
        );
        expect(getVstreamBinaryFilename("linux", "x64", "gnu")).toBe(
            "libvstream-asr.linux-x64-gnu.node",
        );
        expect(getVstreamBinaryFilename("linux", "x64", "musl")).toBe(
            "libvstream-asr.linux-x64-musl.node",
        );
        expect(getVstreamBinaryFilename("linux", "arm64", "gnu")).toBe(
            "libvstream-asr.linux-arm64-gnu.node",
        );
        expect(getVstreamBinaryFilename("linux", "arm64", "musl")).toBe(
            "libvstream-asr.linux-arm64-musl.node",
        );
        expect(() => getVstreamBinaryFilename("freebsd", "x64")).toThrow(
            "Unsupported platform/arch for vstream-asr: freebsd/x64",
        );
        expect(() => getVstreamBinaryFilename("darwin", "ia32")).toThrow(
            "Unsupported platform/arch for vstream-asr: darwin/ia32",
        );

        expect(getLibsqlNativePackage("darwin", "arm64")).toBe(
            "@libsql/darwin-arm64",
        );
        expect(getLibsqlNativePackage("darwin", "x64")).toBe(
            "@libsql/darwin-x64",
        );
        expect(getLibsqlNativePackage("win32", "x64")).toBe(
            "@libsql/win32-x64-msvc",
        );
        expect(getLibsqlNativePackage("linux", "x64", "gnu")).toBe(
            "@libsql/linux-x64-gnu",
        );
        expect(getLibsqlNativePackage("linux", "x64", "musl")).toBe(
            "@libsql/linux-x64-musl",
        );
        expect(getLibsqlNativePackage("linux", "arm64", "gnu")).toBe(
            "@libsql/linux-arm64-gnu",
        );
        expect(getLibsqlNativePackage("linux", "arm64", "musl")).toBe(
            "@libsql/linux-arm64-musl",
        );
        expect(() => getLibsqlNativePackage("win32", "arm64")).toThrow(
            "Unsupported platform/arch for @libsql native addon: win32/arm64",
        );
        expect(() => getLibsqlNativePackage("freebsd", "x64")).toThrow(
            "Unsupported platform/arch for @libsql native addon: freebsd/x64",
        );
    });

    it("parses build target CLI flags, env vars, defaults, and rejects invalid targets", () => {
        expect(parseBuildTarget([], {})).toEqual({
            platform: process.platform,
            arch: process.arch,
            libc: undefined,
            dirOnly: false,
        });

        expect(
            parseBuildTarget([], {
                BETTERAINOTE_ELECTRON_PLATFORM: "linux",
                BETTERAINOTE_ELECTRON_ARCH: "x64",
                BETTERAINOTE_ELECTRON_LIBC: "musl",
            }),
        ).toEqual({
            platform: "linux",
            arch: "x64",
            libc: "musl",
            dirOnly: false,
        });

        expect(
            parseBuildTarget(
                ["--platform=win32", "--arch=x64", "--dir", "--reuse-next"],
                {
                    BETTERAINOTE_ELECTRON_PLATFORM: "linux",
                    BETTERAINOTE_ELECTRON_ARCH: "arm64",
                },
            ),
        ).toEqual({
            platform: "win32",
            arch: "x64",
            libc: undefined,
            dirOnly: true,
        });

        expect(
            parseBuildTarget([
                "--platform=linux",
                "--arch=arm64",
                "--libc=gnu",
            ]),
        ).toEqual({
            platform: "linux",
            arch: "arm64",
            libc: "gnu",
            dirOnly: false,
        });

        expect(() =>
            parseBuildTarget(["--platform=freebsd", "--arch=x64"], {}),
        ).toThrow("Unsupported platform/arch");
        expect(() =>
            parseBuildTarget(["--platform=win32", "--arch=arm64"], {}),
        ).toThrow("Unsupported platform/arch for @libsql native addon");
        expect(() =>
            parseBuildTarget(
                ["--platform=linux", "--arch=x64", "--libc=uclibc"],
                {},
            ),
        ).toThrow('Unsupported libc "uclibc"');
    });

    it("stages ONLY the single target binary from a universal 4-platform vstream bundle", () => {
        const workspaceRoot = path.join(tempDir, "workspace");
        const universalDir = path.join(tempDir, "universal-vstream");
        mkdirSync(workspaceRoot, { recursive: true });
        writeUniversalVstreamBundleFixture(universalDir);

        const targets = [
            {
                platform: "darwin",
                arch: "arm64",
                expectedBinary: "libvstream-asr.darwin-arm64.node",
            },
            {
                platform: "darwin",
                arch: "x64",
                expectedBinary: "libvstream-asr.darwin-x64.node",
            },
            {
                platform: "win32",
                arch: "x64",
                expectedBinary: "libvstream-asr.win32-x64-msvc.node",
            },
            {
                platform: "linux",
                arch: "x64",
                libc: "gnu",
                expectedBinary: "libvstream-asr.linux-x64-gnu.node",
            },
        ] as const;

        for (const target of targets) {
            const serverDir = path.join(
                tempDir,
                `server-${target.platform}-${target.arch}`,
            );
            mkdirSync(serverDir, { recursive: true });
            const logger = { info: vi.fn() };
            const staged = stageVstreamBundle({
                targetServerDir: serverDir,
                rootDir: workspaceRoot,
                env: { BETTERAINOTE_VSTREAM_BUNDLE_DIR: universalDir },
                platform: target.platform,
                arch: target.arch,
                libc: "libc" in target ? target.libc : undefined,
                logger,
            });

            expect(staged.bundled).toBe(true);
            expect(staged.sourceKind).toBe("env");
            expect(staged.binaryFile).toBe(target.expectedBinary);
            expect(logger.info).toHaveBeenCalledWith(
                expect.stringContaining(target.expectedBinary),
            );
            expect(logger.info).toHaveBeenCalledWith(
                expect.stringContaining("from env"),
            );

            const stagedDir = path.join(
                serverDir,
                "node_modules/@mapleeve/vstream-asr",
            );
            const entries = readdirSync(stagedDir).sort();
            expect(entries).toEqual(
                [
                    "index.d.ts",
                    "index.js",
                    target.expectedBinary,
                    "package.json",
                ].sort(),
            );

            for (const binary of UNIVERSAL_VSTREAM_BINARIES) {
                expect(existsSync(path.join(stagedDir, binary))).toBe(
                    binary === target.expectedBinary,
                );
            }
            expect(existsSync(path.join(stagedDir, "README.md"))).toBe(false);
        }

        // Optional index.d.ts may be absent without failing staging.
        const noTypesDir = path.join(tempDir, "universal-no-types");
        const serverNoTypes = path.join(tempDir, "server-no-types");
        mkdirSync(serverNoTypes, { recursive: true });
        writeUniversalVstreamBundleFixture(noTypesDir, { includeTypes: false });
        stageVstreamBundle({
            targetServerDir: serverNoTypes,
            rootDir: workspaceRoot,
            env: { BETTERAINOTE_VSTREAM_BUNDLE_DIR: noTypesDir },
            platform: "linux",
            arch: "x64",
            libc: "gnu",
            logger: { info: vi.fn() },
        });
        expect(
            readdirSync(
                path.join(serverNoTypes, "node_modules/@mapleeve/vstream-asr"),
            ).sort(),
        ).toEqual([
            "index.js",
            "libvstream-asr.linux-x64-gnu.node",
            "package.json",
        ]);
    });

    it("resolves @libsql native package via explicit env dir or node_modules and fails fast when invalid or missing", () => {
        const workspaceRoot = path.join(tempDir, "workspace");
        const explicitDir = path.join(tempDir, "libsql-linux-x64");
        const nodeModulesDir = path.join(
            workspaceRoot,
            "node_modules/@libsql/darwin-arm64",
        );
        mkdirSync(explicitDir, { recursive: true });
        mkdirSync(nodeModulesDir, { recursive: true });
        writeFileSync(path.join(explicitDir, "index.node"), "elf", "utf8");
        writeFileSync(path.join(nodeModulesDir, "index.node"), "macho", "utf8");

        expect(
            resolveLibsqlNativeDir({
                rootDir: workspaceRoot,
                env: { BETTERAINOTE_LIBSQL_NATIVE_DIR: explicitDir },
                platform: "linux",
                arch: "x64",
                libc: "gnu",
            }),
        ).toEqual({
            nativePackage: "@libsql/linux-x64-gnu",
            sourceDir: explicitDir,
            sourceKind: "env",
        });

        expect(
            resolveLibsqlNativeDir({
                rootDir: workspaceRoot,
                env: {},
                platform: "darwin",
                arch: "arm64",
            }),
        ).toEqual({
            nativePackage: "@libsql/darwin-arm64",
            sourceDir: nodeModulesDir,
            sourceKind: "node_modules",
        });

        expect(() =>
            resolveLibsqlNativeDir({
                rootDir: workspaceRoot,
                env: {
                    BETTERAINOTE_LIBSQL_NATIVE_DIR: path.join(
                        tempDir,
                        "missing-dir",
                    ),
                },
                platform: "darwin",
                arch: "arm64",
            }),
        ).toThrow(/Invalid BETTERAINOTE_LIBSQL_NATIVE_DIR.*does not exist/);

        const emptyDir = path.join(tempDir, "empty-libsql");
        mkdirSync(emptyDir, { recursive: true });
        expect(() =>
            resolveLibsqlNativeDir({
                rootDir: workspaceRoot,
                env: { BETTERAINOTE_LIBSQL_NATIVE_DIR: emptyDir },
                platform: "win32",
                arch: "x64",
            }),
        ).toThrow(/Invalid BETTERAINOTE_LIBSQL_NATIVE_DIR.*index\.node/);

        expect(() =>
            resolveLibsqlNativeDir({
                rootDir: workspaceRoot,
                env: {},
                platform: "win32",
                arch: "x64",
            }),
        ).toThrow(/@libsql\/win32-x64-msvc.*BETTERAINOTE_LIBSQL_NATIVE_DIR/);
    });

    it("exposes mac, win, and linux target configurations for both installer and --dir modes", () => {
        const appDir = path.join(tempDir, "app");
        const serverDir = path.join(tempDir, "server");
        const output = path.join(tempDir, "out");

        const installerConfig = createBuilderConfig({
            appDir,
            serverDir,
            output,
            platform: "linux",
            arch: "x64",
            dirOnly: false,
        });
        expect(installerConfig.mac.target).toEqual([
            { target: "dmg", arch: ["x64"] },
        ]);
        expect(installerConfig.win.target).toEqual([
            { target: "nsis", arch: ["x64"] },
        ]);
        expect(installerConfig.linux.target).toEqual([
            { target: "AppImage", arch: ["x64"] },
            { target: "tar.gz", arch: ["x64"] },
        ]);
        expect(installerConfig.linux.category).toBe("Utility");
        expect(installerConfig.win.icon).toContain("electron/assets/icon.png");
        expect(installerConfig.linux.icon).toContain(
            "electron/assets/icon.png",
        );

        const dirConfig = createBuilderConfig({
            appDir,
            serverDir,
            output,
            platform: "darwin",
            arch: "arm64",
            dirOnly: true,
        });
        expect(dirConfig.mac.target).toEqual([
            { target: "dir", arch: ["arm64"] },
        ]);
        expect(dirConfig.win.target).toEqual([
            { target: "dir", arch: ["arm64"] },
        ]);
        expect(dirConfig.linux.target).toEqual([
            { target: "dir", arch: ["arm64"] },
        ]);
    });

    it("validates afterPack across all 4 targets and all 3 OS packaged server layouts", () => {
        const appDir = path.join(tempDir, "app");
        const serverDir = path.join(tempDir, "server");
        const output = path.join(tempDir, "out");
        const packager = { appInfo: { productFilename: "BetterAINote" } };

        const cases = [
            {
                platform: "darwin",
                arch: "arm64",
                packArch: 3,
                expectedServerSubpath:
                    "BetterAINote.app/Contents/Resources/server",
                libsqlFile: "node_modules/@libsql/darwin-arm64/index.node",
                vstreamFile:
                    "node_modules/@mapleeve/vstream-asr/libvstream-asr.darwin-arm64.node",
            },
            {
                platform: "darwin",
                arch: "x64",
                packArch: 1,
                expectedServerSubpath:
                    "BetterAINote.app/Contents/Resources/server",
                libsqlFile: "node_modules/@libsql/darwin-x64/index.node",
                vstreamFile:
                    "node_modules/@mapleeve/vstream-asr/libvstream-asr.darwin-x64.node",
            },
            {
                platform: "win32",
                arch: "x64",
                packArch: 1,
                expectedServerSubpath: "resources/server",
                libsqlFile: "node_modules/@libsql/win32-x64-msvc/index.node",
                vstreamFile:
                    "node_modules/@mapleeve/vstream-asr/libvstream-asr.win32-x64-msvc.node",
            },
            {
                platform: "linux",
                arch: "x64",
                libc: "gnu",
                packArch: 1,
                expectedServerSubpath: "resources/server",
                libsqlFile: "node_modules/@libsql/linux-x64-gnu/index.node",
                vstreamFile:
                    "node_modules/@mapleeve/vstream-asr/libvstream-asr.linux-x64-gnu.node",
            },
        ] as const;

        for (const testCase of cases) {
            const appOutDir = path.join(
                tempDir,
                `dist-${testCase.platform}-${testCase.arch}`,
            );
            const expectedPackagedDir = path.join(
                appOutDir,
                testCase.expectedServerSubpath,
            );
            expect(
                getPackagedServerDir(
                    appOutDir,
                    "BetterAINote",
                    testCase.platform,
                ),
            ).toBe(expectedPackagedDir);

            const config = createBuilderConfig({
                appDir,
                serverDir,
                output,
                platform: testCase.platform,
                arch: testCase.arch,
                libc: "libc" in testCase ? testCase.libc : undefined,
                vstreamBundled: true,
                env: { BETTERAINOTE_REQUIRE_VSTREAM_BUNDLE: "1" },
            });

            // Complete packaged output passes.
            writePackagedFixture(
                expectedPackagedDir,
                [
                    "node_modules/@mapleeve/vstream-asr/index.js",
                    testCase.vstreamFile,
                ],
                {
                    platform: testCase.platform,
                    arch: testCase.arch,
                    libc: "libc" in testCase ? testCase.libc : undefined,
                },
            );
            expect(() =>
                config.afterPack({
                    appOutDir,
                    packager,
                    electronPlatformName: testCase.platform,
                    arch: testCase.packArch,
                }),
            ).not.toThrow();

            // Missing vstream binary fails with exact filename.
            rmSync(path.join(expectedPackagedDir, testCase.vstreamFile));
            expect(() =>
                config.afterPack({
                    appOutDir,
                    packager,
                    electronPlatformName: testCase.platform,
                    arch: testCase.packArch,
                }),
            ).toThrow(testCase.vstreamFile);

            // Restore vstream binary and remove @libsql native addon -> fails with exact filename.
            writeFileSync(
                path.join(expectedPackagedDir, testCase.vstreamFile),
                "restored",
                "utf8",
            );
            rmSync(path.join(expectedPackagedDir, testCase.libsqlFile));
            expect(() =>
                config.afterPack({
                    appOutDir,
                    packager,
                    electronPlatformName: testCase.platform,
                    arch: testCase.packArch,
                }),
            ).toThrow(testCase.libsqlFile);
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
        writePackagedFixture(packagedServerDir, [], {
            platform: "darwin",
            arch: "arm64",
        });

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
            platform: "darwin",
            arch: "arm64",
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
        writePackagedFixture(packagedServerDir, [], {
            platform: "darwin",
            arch: "arm64",
        });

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
            platform: "darwin",
            arch: "arm64",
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
        writePackagedFixture(
            packagedServerDir,
            [
                "node_modules/@mapleeve/vstream-asr/index.js",
                "node_modules/@mapleeve/vstream-asr/libvstream-asr.darwin-arm64.node",
            ],
            {
                platform: "darwin",
                arch: "arm64",
            },
        );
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
        writePackagedFixture(packagedServerDir, [], {
            platform: "darwin",
            arch: "arm64",
        });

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
            platform: "darwin",
            arch: "arm64",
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
