// Builds the desktop client.
//   bun run electron:build    packages the .app and .dmg into out/electron
//   bun run electron:dev      runs the client unpackaged, on test data
// --reuse-next skips the Next build when only electron/ changed.
import { spawnSync } from "node:child_process";
import {
    cpSync,
    existsSync,
    mkdirSync,
    readdirSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from "node:fs";
import path from "node:path";
import { build as packageApp } from "electron-builder";
import createBuilderConfig from "./builder-config.mjs";

const root = path.resolve(import.meta.dirname, "..");
const output = path.join(root, "out/electron");
const appDir = path.join(output, "app");
const serverDir = path.join(output, "server");
const standalone = path.join(root, ".next/standalone");
const isDev = process.argv.includes("--dev");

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

function stage() {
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
    const nativePackage = `@libsql/${process.platform}-${process.arch}`;
    copy(
        path.join(root, "node_modules", nativePackage),
        path.join(serverDir, "node_modules", nativePackage),
    );
    // Bundle the prebuilt vstream ASR plugin when installed (required on macOS arm64).
    const vstreamPackage = "@mapleeve/vstream-asr";
    const vstreamSource = path.join(root, "node_modules", vstreamPackage);
    if (existsSync(vstreamSource)) {
        copy(
            vstreamSource,
            path.join(serverDir, "node_modules", vstreamPackage),
        );
    } else if (process.platform === "darwin" && process.arch === "arm64") {
        throw new Error(
            `Missing build input: ${path.relative(root, vstreamSource)}`,
        );
    }
    for (const guide of readdirSync(serverDir, { recursive: true })) {
        if (/(?:^|\/)(?:AGENTS|CLAUDE)\.md$/.test(guide)) {
            rmSync(path.join(serverDir, guide));
        }
    }
    removeBuildPaths(serverDir);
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

if (!process.argv.includes("--reuse-next")) {
    run("bun", ["run", "build"]);
}
stage();
if (isDev) {
    runDev();
} else {
    await packageApp({
        projectDir: root,
        config: createBuilderConfig({ appDir, serverDir, output }),
        publish: "never",
    });
}
