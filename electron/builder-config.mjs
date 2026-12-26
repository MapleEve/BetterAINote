import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");

const VSTREAM_PACKAGE_DIR = "node_modules/@mapleeve/vstream-asr";
const VSTREAM_INDEX_FILE = `${VSTREAM_PACKAGE_DIR}/index.js`;

/** What the packaged app cannot start without. */
const REQUIRED_SERVER_FILES = [
    "server.cjs",
    "worker.cjs",
    "migrate.cjs",
    ".next/BUILD_ID",
    ".next/required-server-files.json",
    ".next/static",
    "public/assets",
    "node_modules/next/dist/server/lib/start-server.js",
    "node_modules/libsql/index.js",
    `node_modules/@libsql/${process.platform}-${process.arch}/index.node`,
    ...["core", "library", "transcripts", "voiceprints", "search"].map(
        (shard) => `src/db/migrations/${shard}/meta/_journal.json`,
    ),
];

function normalizeArch(arch) {
    if (arch === 3 || arch === "arm64") return "arm64";
    if (arch === 1 || arch === "x64") return "x64";
    if (typeof arch === "string" && arch) return arch;
    return process.arch;
}

/**
 * @param {string} [platform]
 * @param {string} [arch]
 */
export function getVstreamBinaryFilename(
    platform = process.platform,
    arch = process.arch,
) {
    return `libvstream-asr.${platform}-${arch}.node`;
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
 *   vstreamBundled?: boolean;
 *   requireVstreamBundle?: boolean;
 * }} [options]
 */
export function getRequiredVstreamFiles({
    platform = process.platform,
    arch = process.arch,
    vstreamBundled = false,
    requireVstreamBundle = isVstreamBundleRequired(),
} = {}) {
    if (!vstreamBundled && !requireVstreamBundle) {
        return [];
    }
    return [
        VSTREAM_INDEX_FILE,
        `${VSTREAM_PACKAGE_DIR}/${getVstreamBinaryFilename(platform, arch)}`,
    ];
}

/**
 * @param {{
 *   appDir: string;
 *   serverDir: string;
 *   output: string;
 *   vstreamBundled?: boolean;
 *   env?: Record<string, string | undefined>;
 * }} options
 */
export default function createBuilderConfig({
    appDir,
    serverDir,
    output,
    vstreamBundled = false,
    env = process.env,
}) {
    const { devDependencies } = JSON.parse(
        readFileSync(path.join(root, "package.json"), "utf8"),
    );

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
            target: [{ target: "dmg", arch: ["arm64"] }],
            category: "public.app-category.productivity",
            icon: path.join(root, "electron/assets/icon.png"),
            // Ad-hoc only. Installing on other Macs needs a Developer ID
            // signature with the hardened runtime, and notarization.
            identity: "-",
            hardenedRuntime: false,
            extendInfo: {
                NSLocalNetworkUsageDescription:
                    "BetterAINote connects to the transcription and recording services you set up on your local network.",
            },
        },
        afterPack({ appOutDir, packager, electronPlatformName, arch }) {
            const packaged = path.join(
                appOutDir,
                `${packager.appInfo.productFilename}.app`,
                "Contents/Resources/server",
            );
            const targetPlatform = electronPlatformName ?? process.platform;
            const targetArch =
                arch === undefined ? process.arch : normalizeArch(arch);
            const requiredFiles = [
                ...REQUIRED_SERVER_FILES,
                ...getRequiredVstreamFiles({
                    platform: targetPlatform,
                    arch: targetArch,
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
