// Builds the desktop client.
//   bun run electron:build    packages the desktop client into out/electron
//   bun run electron:dev      runs the client unpackaged, on test data
// Flags:
//   --reuse-next              skips the Next build when only electron/ changed
//   --platform=<darwin|win32|linux>
//   --arch=<arm64|x64>
//   --libc=<gnu|musl>
//   --dir                     builds an unpacked app directory instead of an installer
import { spawnSync } from "node:child_process";
import {
    cpSync,
    existsSync,
    mkdirSync,
    readdirSync,
    readFileSync,
    realpathSync,
    rmSync,
    statSync,
    writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
    archFromString,
    Platform,
    build as packageApp,
} from "electron-builder";
import createBuilderConfig, {
    getLibsqlNativePackage,
    getVstreamBinaryFilename,
    isVstreamBundleRequired,
} from "./builder-config.mjs";

const root = path.resolve(import.meta.dirname, "..");
const output = path.join(root, "out/electron");
const appDir = path.join(output, "app");
const serverDir = path.join(output, "server");
const standalone = path.join(root, ".next/standalone");
const isDev = process.argv.includes("--dev");
const VSTREAM_TARGET_PACKAGE = "@mapleeve/vstream-asr";

/**
 * @param {readonly string[]} argv
 * @param {string} flag
 */
function readCliOption(argv, flag) {
    const prefix = `--${flag}=`;
    for (let index = 0; index < argv.length; index += 1) {
        const arg = argv[index];
        if (arg.startsWith(prefix)) {
            return arg.slice(prefix.length);
        }
        if (arg === `--${flag}`) {
            const next = argv[index + 1];
            if (next !== undefined && !next.startsWith("--")) {
                return next;
            }
            return "";
        }
    }
    return undefined;
}

/**
 * @param {readonly string[]} [argv]
 * @param {Record<string, string | undefined>} [env]
 */
export function parseBuildTarget(
    argv = process.argv.slice(2),
    env = process.env,
) {
    const cliPlatform = readCliOption(argv, "platform");
    const cliArch = readCliOption(argv, "arch");
    const cliLibc = readCliOption(argv, "libc");

    const platform = (
        cliPlatform !== undefined
            ? cliPlatform
            : env.BETTERAINOTE_ELECTRON_PLATFORM?.trim() || process.platform
    ).trim();
    const arch = (
        cliArch !== undefined
            ? cliArch
            : env.BETTERAINOTE_ELECTRON_ARCH?.trim() || process.arch
    ).trim();
    const rawLibc = (
        cliLibc !== undefined
            ? cliLibc
            : env.BETTERAINOTE_ELECTRON_LIBC?.trim() || ""
    ).trim();
    const libc = rawLibc || undefined;

    if (libc !== undefined && libc !== "gnu" && libc !== "musl") {
        throw new Error(
            `Unsupported libc "${libc}" (expected "gnu" or "musl")`,
        );
    }

    // Fail fast on unsupported platform/arch combinations before starting Next build.
    getLibsqlNativePackage(platform, arch, libc);
    getVstreamBinaryFilename(platform, arch, libc);

    return {
        platform,
        arch,
        libc,
        dirOnly: argv.includes("--dir"),
    };
}

/**
 * @param {{
 *   rootDir?: string;
 *   env?: Record<string, string | undefined>;
 *   platform?: string;
 *   arch?: string;
 *   libc?: string;
 * }} [options]
 */
export function resolveLibsqlNativeDir({
    rootDir = root,
    env = process.env,
    platform = process.platform,
    arch = process.arch,
    libc,
} = {}) {
    const nativePackage = getLibsqlNativePackage(platform, arch, libc);
    const explicitDir = env.BETTERAINOTE_LIBSQL_NATIVE_DIR?.trim();

    if (explicitDir) {
        const resolvedDir = path.isAbsolute(explicitDir)
            ? explicitDir
            : path.resolve(rootDir, explicitDir);
        let isDir = false;
        try {
            isDir =
                existsSync(resolvedDir) && statSync(resolvedDir).isDirectory();
        } catch {
            isDir = false;
        }
        if (!isDir) {
            throw new Error(
                `Invalid BETTERAINOTE_LIBSQL_NATIVE_DIR (${resolvedDir}) for ${nativePackage}: directory does not exist`,
            );
        }
        if (!existsSync(path.join(resolvedDir, "index.node"))) {
            throw new Error(
                `Invalid BETTERAINOTE_LIBSQL_NATIVE_DIR (${resolvedDir}) for ${nativePackage}: missing required file: index.node`,
            );
        }
        return { nativePackage, sourceDir: resolvedDir, sourceKind: "env" };
    }

    const defaultDir = path.join(rootDir, "node_modules", nativePackage);
    let isDefaultDir = false;
    try {
        isDefaultDir =
            existsSync(defaultDir) && statSync(defaultDir).isDirectory();
    } catch {
        isDefaultDir = false;
    }
    if (isDefaultDir && existsSync(path.join(defaultDir, "index.node"))) {
        return {
            nativePackage,
            sourceDir: defaultDir,
            sourceKind: "node_modules",
        };
    }

    throw new Error(
        `Missing native SQLite package ${nativePackage} (${path.join(defaultDir, "index.node")}). For cross-target packaging, unpack ${nativePackage} and set BETTERAINOTE_LIBSQL_NATIVE_DIR to that directory.`,
    );
}

/**
 * @param {string} dir
 * @param {{ platform?: string; arch?: string; libc?: string }} [options]
 */
export function validateVstreamBundleDir(
    dir,
    { platform = process.platform, arch = process.arch, libc } = {},
) {
    const requiredFiles = [
        "package.json",
        "index.js",
        getVstreamBinaryFilename(platform, arch, libc),
    ];
    if (!existsSync(dir)) {
        return { valid: false, dirExists: false, missing: requiredFiles };
    }
    let isDir = false;
    try {
        isDir = statSync(dir).isDirectory();
    } catch {
        isDir = false;
    }
    if (!isDir) {
        return { valid: false, dirExists: false, missing: requiredFiles };
    }

    const missing = requiredFiles.filter(
        (file) => !existsSync(path.join(dir, file)),
    );
    return {
        valid: missing.length === 0,
        dirExists: true,
        missing,
    };
}

/**
 * @param {{
 *   rootDir?: string;
 *   env?: Record<string, string | undefined>;
 *   platform?: string;
 *   arch?: string;
 *   libc?: string;
 * }} [options]
 */
export function resolveVstreamBundleSource({
    rootDir = root,
    env = process.env,
    platform = process.platform,
    arch = process.arch,
    libc,
} = {}) {
    const explicitDir = env.BETTERAINOTE_VSTREAM_BUNDLE_DIR?.trim();
    if (explicitDir) {
        const resolvedDir = path.isAbsolute(explicitDir)
            ? explicitDir
            : path.resolve(rootDir, explicitDir);
        const validation = validateVstreamBundleDir(resolvedDir, {
            platform,
            arch,
            libc,
        });
        if (!validation.valid) {
            const detail = validation.dirExists
                ? `missing required files: ${validation.missing.join(", ")}`
                : "directory does not exist";
            throw new Error(
                `Invalid BETTERAINOTE_VSTREAM_BUNDLE_DIR (${resolvedDir}): ${detail}`,
            );
        }
        return { sourceDir: resolvedDir, sourceKind: "env" };
    }

    const fallbackCandidates = [
        {
            sourceDir: path.join(rootDir, "node_modules/@mapleeve/vstream-asr"),
            sourceKind: "node_modules",
        },
        {
            sourceDir: path.join(rootDir, "node_modules/vstream-asr"),
            sourceKind: "node_modules",
        },
        {
            sourceDir: path.join(rootDir, "tmp/vstream-asr"),
            sourceKind: "tmp",
        },
    ];

    for (const candidate of fallbackCandidates) {
        const validation = validateVstreamBundleDir(candidate.sourceDir, {
            platform,
            arch,
            libc,
        });
        if (validation.valid) {
            return candidate;
        }
    }

    if (isVstreamBundleRequired(env)) {
        const binaryFile = getVstreamBinaryFilename(platform, arch, libc);
        throw new Error(
            `BETTERAINOTE_REQUIRE_VSTREAM_BUNDLE=1 is set, but no valid ${VSTREAM_TARGET_PACKAGE} bundle (package.json, index.js, ${binaryFile}) was found in BETTERAINOTE_VSTREAM_BUNDLE_DIR, node_modules/@mapleeve/vstream-asr, node_modules/vstream-asr, or tmp/vstream-asr.`,
        );
    }

    return null;
}

/**
 * @param {{
 *   targetServerDir: string;
 *   rootDir?: string;
 *   env?: Record<string, string | undefined>;
 *   platform?: string;
 *   arch?: string;
 *   libc?: string;
 *   logger?: { info: (message: string) => void };
 * }} options
 */
export function stageVstreamBundle({
    targetServerDir,
    rootDir = root,
    env = process.env,
    platform = process.platform,
    arch = process.arch,
    libc,
    logger = console,
}) {
    const resolved = resolveVstreamBundleSource({
        rootDir,
        env,
        platform,
        arch,
        libc,
    });

    if (!resolved) {
        logger.info(
            `[electron:build] Optional ${VSTREAM_TARGET_PACKAGE} bundle not found; continuing open-source build without bundled vstream plugin.`,
        );
        return {
            bundled: false,
            sourceDir: null,
            sourceKind: null,
            targetDir: null,
            binaryFile: null,
        };
    }

    const binaryFile = getVstreamBinaryFilename(platform, arch, libc);
    const targetDir = path.join(
        targetServerDir,
        "node_modules",
        VSTREAM_TARGET_PACKAGE,
    );
    rmSync(targetDir, { recursive: true, force: true });
    mkdirSync(targetDir, { recursive: true });

    const filesToStage = ["package.json", "index.js", binaryFile];
    if (existsSync(path.join(resolved.sourceDir, "index.d.ts"))) {
        filesToStage.push("index.d.ts");
    }
    for (const file of filesToStage) {
        cpSync(
            path.join(resolved.sourceDir, file),
            path.join(targetDir, file),
            { dereference: true },
        );
    }

    logger.info(
        `[electron:build] Bundled ${VSTREAM_TARGET_PACKAGE} (${binaryFile}) from ${resolved.sourceKind}.`,
    );
    return {
        bundled: true,
        sourceDir: resolved.sourceDir,
        sourceKind: resolved.sourceKind,
        targetDir,
        binaryFile,
    };
}

function run(command, args, env = process.env) {
    const { status } = spawnSync(command, args, {
        cwd: root,
        env,
        stdio: "inherit",
    });
    if (status !== 0) {
        throw new Error(`Failed: ${command} ${args.join(" ")}`);
    }
}

function bundle(entry, outfile, external) {
    run("bun", [
        "build",
        path.join(root, entry),
        "--target=node",
        "--format=cjs",
        ...external.flatMap((name) => ["--external", name]),
        "--outfile",
        outfile,
    ]);
}

function copy(from, to) {
    if (!existsSync(from)) {
        throw new Error(`Missing build input: ${path.relative(root, from)}`);
    }
    cpSync(from, to, { recursive: true, dereference: true });
}

/**
 * Next writes this machine's checkout path into its build output. It is not
 * used at runtime and must not ship.
 */
function removeBuildPaths(directory) {
    for (const entry of readdirSync(directory, {
        recursive: true,
        withFileTypes: true,
    })) {
        if (!entry.isFile() || !/\.(?:c?js|json|html|rsc)$/.test(entry.name)) {
            continue;
        }
        const file = path.join(entry.parentPath, entry.name);
        const contents = readFileSync(file, "utf8");
        const cleaned = contents
            .replaceAll(root, "/app")
            .replaceAll(encodeURIComponent(root), encodeURIComponent("/app"));
        if (cleaned !== contents) {
            writeFileSync(file, cleaned);
        }
    }
}

function stage(target) {
    rmSync(output, { recursive: true, force: true });
    mkdirSync(appDir, { recursive: true });
    mkdirSync(serverDir, { recursive: true });

    const { version, description } = JSON.parse(
        readFileSync(path.join(root, "package.json"), "utf8"),
    );
    writeFileSync(
        path.join(appDir, "package.json"),
        JSON.stringify({
            name: "betterainote",
            productName: "BetterAINote",
            version,
            description,
            author: "BetterAINote Contributors",
            main: "main.cjs",
        }),
    );
    bundle("electron/main.ts", path.join(appDir, "main.cjs"), ["electron"]);
    bundle("electron/preload.ts", path.join(appDir, "preload.cjs"), [
        "electron",
    ]);

    const native = [
        "libsql",
        "@libsql/client",
        "@mapleeve/vstream-asr",
        "vstream-asr",
    ];
    bundle(
        "electron/server-entry.ts",
        path.join(serverDir, "server.cjs"),
        native,
    );
    bundle("src/worker/index.ts", path.join(serverDir, "worker.cjs"), native);
    bundle("src/db/migrate.ts", path.join(serverDir, "migrate.cjs"), native);

    // Listed one by one: the standalone folder also traces docs, tests and
    // source files, and could pick up a local .env.
    copy(
        path.join(standalone, "package.json"),
        path.join(serverDir, "package.json"),
    );
    copy(path.join(standalone, ".next"), path.join(serverDir, ".next"));
    copy(path.join(root, ".next/static"), path.join(serverDir, ".next/static"));
    copy(path.join(root, "public"), path.join(serverDir, "public"));
    copy(
        path.join(root, "src/db/migrations"),
        path.join(serverDir, "src/db/migrations"),
    );
    copy(
        path.join(standalone, "node_modules"),
        path.join(serverDir, "node_modules"),
    );
    // The image optimizer is not used: next.config.ts sets a custom loader.
    for (const unused of ["@img", "sharp"]) {
        rmSync(path.join(serverDir, "node_modules", unused), {
            recursive: true,
            force: true,
        });
    }
    // Next's tracing misses the native SQLite binary.
    const libsqlNative = resolveLibsqlNativeDir(target);
    const libsqlTargetDir = path.join(
        serverDir,
        "node_modules",
        libsqlNative.nativePackage,
    );
    rmSync(libsqlTargetDir, { recursive: true, force: true });
    mkdirSync(path.dirname(libsqlTargetDir), { recursive: true });
    copy(libsqlNative.sourceDir, libsqlTargetDir);
    // Inject the optional vstream ASR plugin when configured or available locally.
    const vstreamStage = stageVstreamBundle({
        targetServerDir: serverDir,
        ...target,
    });
    for (const guide of readdirSync(serverDir, { recursive: true })) {
        if (/(?:^|[/\\])(?:AGENTS|CLAUDE)\.md$/.test(guide)) {
            rmSync(path.join(serverDir, guide));
        }
    }
    removeBuildPaths(serverDir);
    return { vstreamBundled: vstreamStage.bundled };
}

function runDev() {
    const dataDir =
        process.env.BETTERAINOTE_DATA_DIR ??
        path.join(root, "tmp/electron-dev");
    run("electron", [appDir], {
        ...process.env,
        BETTERAINOTE_DATA_DIR: dataDir,
    });
}

async function main() {
    const target = parseBuildTarget();
    // Validate explicit or required vstream bundle and @libsql native addon
    // before Next build so misconfigured release builds fail fast.
    resolveVstreamBundleSource(target);
    resolveLibsqlNativeDir(target);
    if (!process.argv.includes("--reuse-next")) {
        run("bun", ["run", "build"]);
    }
    const { vstreamBundled } = stage(target);
    if (isDev) {
        runDev();
    } else {
        const builderPlatform =
            target.platform === "win32"
                ? "windows"
                : target.platform === "darwin"
                  ? "mac"
                  : "linux";
        await packageApp({
            projectDir: root,
            targets: Platform.fromString(builderPlatform).createTarget(
                null,
                archFromString(target.arch),
            ),
            config: createBuilderConfig({
                appDir,
                serverDir,
                output,
                ...target,
                vstreamBundled,
            }),
            publish: "never",
        });
    }
}

function isDirectExecution() {
    const entry = process.argv[1];
    if (!entry) return false;
    try {
        return (
            realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url))
        );
    } catch {
        return path.resolve(entry) === fileURLToPath(import.meta.url);
    }
}

if (isDirectExecution()) {
    main().catch((error) => {
        console.error(error instanceof Error ? error.message : error);
        process.exit(1);
    });
}
