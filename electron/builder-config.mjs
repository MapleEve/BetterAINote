import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");

const VSTREAM_PACKAGE_DIR = "node_modules/@mapleeve/vstream-asr";
const VSTREAM_INDEX_FILE = `${VSTREAM_PACKAGE_DIR}/index.js`;

/** What the packaged app cannot start without, excluding target-specific native addons. */
const BASE_REQUIRED_SERVER_FILES = [
    "server.cjs",
    "worker.cjs",
    "migrate.cjs",
    ".next/BUILD_ID",
    ".next/required-server-files.json",
    ".next/static",
    "public/assets",
    "node_modules/next/dist/server/lib/start-server.js",
    "node_modules/libsql/index.js",
    ...["core", "library", "transcripts", "voiceprints", "search"].map(
        (shard) => `src/db/migrations/${shard}/meta/_journal.json`,
    ),
];

/**
 * @param {number | string | undefined} arch
 * @returns {string}
 */
export function normalizeArch(arch) {
    if (arch === 0) return "ia32";
    if (arch === 1) return "x64";
    if (arch === 3) return "arm64";
    if (typeof arch === "string" && arch) return arch;
    return process.arch;
}

/**
 * @param {string} [platform]
 * @param {string} [libc]
 * @returns {"gnu" | "musl"}
 */
export function detectLibc(platform = process.platform, libc) {
    if (libc === "gnu" || libc === "musl") {
        return libc;
    }
    if (platform === "linux" && process.platform === "linux") {
        return process.report?.getReport?.()?.header?.glibcVersionRuntime
            ? "gnu"
            : "musl";
    }
    return "gnu";
}

/**
 * @param {string} [platform]
 * @param {string} [arch]
 * @param {string} [libc]
 */
export function getVstreamBinaryFilename(
    platform = process.platform,
    arch = process.arch,
    libc,
) {
    if (platform === "darwin" && arch === "arm64") {
        return "libvstream-asr.darwin-arm64.node";
    }
    if (platform === "darwin" && arch === "x64") {
        return "libvstream-asr.darwin-x64.node";
    }
    if (platform === "win32" && arch === "x64") {
        return "libvstream-asr.win32-x64-msvc.node";
    }
    if (platform === "win32" && arch === "arm64") {
        return "libvstream-asr.win32-arm64-msvc.node";
    }
    if (platform === "win32" && arch === "ia32") {
        return "libvstream-asr.win32-ia32-msvc.node";
    }
    if (platform === "linux" && arch === "x64") {
        return `libvstream-asr.linux-x64-${detectLibc(platform, libc)}.node`;
    }
    if (platform === "linux" && arch === "arm64") {
        return `libvstream-asr.linux-arm64-${detectLibc(platform, libc)}.node`;
    }
    throw new Error(
        `Unsupported platform/arch for vstream-asr: ${platform}/${arch}`,
    );
}

/**
 * @param {string} [platform]
 * @param {string} [arch]
 * @param {string} [libc]
 */
export function getLibsqlNativePackage(
    platform = process.platform,
    arch = process.arch,
    libc,
) {
    if (platform === "darwin" && arch === "arm64") {
        return "@libsql/darwin-arm64";
    }
    if (platform === "darwin" && arch === "x64") {
        return "@libsql/darwin-x64";
    }
    if (platform === "win32" && arch === "x64") {
        return "@libsql/win32-x64-msvc";
    }
    if (platform === "linux" && arch === "x64") {
        return `@libsql/linux-x64-${detectLibc(platform, libc)}`;
    }
    if (platform === "linux" && arch === "arm64") {
        return `@libsql/linux-arm64-${detectLibc(platform, libc)}`;
    }
    throw new Error(
        `Unsupported platform/arch for @libsql native addon: ${platform}/${arch}`,
    );
}

/**
 * @param {{
 *   platform?: string;
 *   arch?: string;
 *   libc?: string;
 * }} [options]
 */
export function getRequiredServerFiles({
    platform = process.platform,
    arch = process.arch,
    libc,
} = {}) {
    return [
        ...BASE_REQUIRED_SERVER_FILES,
        `node_modules/${getLibsqlNativePackage(platform, arch, libc)}/index.node`,
    ];
}

/**
 * @param {string} appOutDir
 * @param {string} productFilename
 * @param {string} [platform]
 */
export function getPackagedServerDir(
    appOutDir,
    productFilename,
    platform = process.platform,
) {
    if (platform === "darwin") {
        return path.join(
            appOutDir,
            `${productFilename}.app`,
            "Contents/Resources/server",
        );
    }
    return path.join(appOutDir, "resources", "server");
}

/**
 * @param {Record<string, string | undefined>} [env]
 */
export function isVstreamBundleRequired(env = process.env) {
    return env.BETTERAINOTE_REQUIRE_VSTREAM_BUNDLE?.trim() === "1";
}

/**
 * @param {{
 *   platform?: string;
 *   arch?: string;
 *   libc?: string;
 *   vstreamBundled?: boolean;
 *   requireVstreamBundle?: boolean;
 * }} [options]
 */
export function getRequiredVstreamFiles({
    platform = process.platform,
    arch = process.arch,
    libc,
    vstreamBundled = false,
    requireVstreamBundle = isVstreamBundleRequired(),
} = {}) {
    if (!vstreamBundled && !requireVstreamBundle) {
        return [];
    }
    return [
        VSTREAM_INDEX_FILE,
        `${VSTREAM_PACKAGE_DIR}/${getVstreamBinaryFilename(platform, arch, libc)}`,
    ];
}

/**
 * @param {{
 *   appDir: string;
 *   serverDir: string;
 *   output: string;
 *   platform?: string;
 *   arch?: string;
 *   libc?: string;
 *   dirOnly?: boolean;
 *   vstreamBundled?: boolean;
 *   env?: Record<string, string | undefined>;
 * }} options
 */
export default function createBuilderConfig({
    appDir,
    serverDir,
    output,
    platform = process.platform,
    arch = process.arch,
    libc,
    dirOnly = false,
    vstreamBundled = false,
    env = process.env,
}) {
    const { devDependencies } = JSON.parse(
        readFileSync(path.join(root, "package.json"), "utf8"),
    );
    const targetArchDefault = normalizeArch(arch);
    const iconPath = path.join(root, "electron/assets/icon.png");

    return {
        appId: "io.github.mapleeve.betterainote",
        productName: "BetterAINote",
        electronVersion: devDependencies.electron,
        directories: { app: appDir, output: path.join(output, "dist") },
        // Without the exclusion the repository's own node_modules is added.
        files: [
            "main.cjs",
            "preload.cjs",
            "package.json",
            "!**/node_modules/**",
        ],
        extraResources: [
            { from: serverDir, to: "server", filter: ["**/*"] },
            // electron-builder leaves out a node_modules folder it finds at
            // the top of a source directory, unless it is the source itself.
            {
                from: path.join(serverDir, "node_modules"),
                to: "server/node_modules",
                filter: ["**/*"],
            },
        ],
        npmRebuild: false,
        electronLanguages: ["en", "zh_CN"],
        electronFuses: {
            runAsNode: false,
            enableNodeOptionsEnvironmentVariable: false,
            enableNodeCliInspectArguments: false,
        },
        mac: {
            target: [
                { target: dirOnly ? "dir" : "dmg", arch: [targetArchDefault] },
            ],
            category: "public.app-category.productivity",
            icon: iconPath,
            // Ad-hoc only. Installing on other Macs needs a Developer ID
            // signature with the hardened runtime, and notarization.
            identity: "-",
            hardenedRuntime: false,
            extendInfo: {
                NSLocalNetworkUsageDescription:
                    "BetterAINote connects to the transcription and recording services you set up on your local network.",
            },
        },
        win: {
            target: [
                { target: dirOnly ? "dir" : "nsis", arch: [targetArchDefault] },
            ],
            icon: iconPath,
        },
        linux: {
            target: dirOnly
                ? [{ target: "dir", arch: [targetArchDefault] }]
                : [
                      { target: "AppImage", arch: [targetArchDefault] },
                      { target: "tar.gz", arch: [targetArchDefault] },
                  ],
            category: "Utility",
            icon: iconPath,
        },
        afterPack({
            appOutDir,
            packager,
            electronPlatformName,
            arch: packArch,
        }) {
            const targetPlatform = electronPlatformName ?? platform;
            const targetArch =
                packArch === undefined
                    ? targetArchDefault
                    : normalizeArch(packArch);
            const packaged = getPackagedServerDir(
                appOutDir,
                packager.appInfo.productFilename,
                targetPlatform,
            );
            const requiredFiles = [
                ...getRequiredServerFiles({
                    platform: targetPlatform,
                    arch: targetArch,
                    libc,
                }),
                ...getRequiredVstreamFiles({
                    platform: targetPlatform,
                    arch: targetArch,
                    libc,
                    vstreamBundled,
                    requireVstreamBundle: isVstreamBundleRequired(env),
                }),
            ];
            const missing = requiredFiles.filter(
                (file) => !existsSync(path.join(packaged, file)),
            );
            if (missing.length > 0) {
                throw new Error(
                    `The packaged app is missing: ${missing.join(", ")}`,
                );
            }
        },
    };
}
