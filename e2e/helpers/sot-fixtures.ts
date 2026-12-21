import { spawnSync } from "node:child_process";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
    CANONICAL_SOT_REFERENCE_PROVENANCE,
    CANONICAL_SOT_REFERENCE_ROOT_ENV,
} from "./canonical-sot-reference";

export function resolveSotFixtureProjectRoot(
    environment: Record<string, string | undefined> = process.env,
    cwd = process.cwd(),
) {
    const configuredRoot = environment[CANONICAL_SOT_REFERENCE_ROOT_ENV]?.trim();
    if (configuredRoot) {
        return path.resolve(cwd, configuredRoot);
    }

    const result = spawnSync(
        "git",
        ["rev-parse", "--path-format=absolute", "--git-common-dir"],
        { cwd, encoding: "utf8", stdio: "pipe" },
    );
    if (result.status !== 0 || result.error) {
        throw new Error(
            `${CANONICAL_SOT_REFERENCE_ROOT_ENV} is not set and the repository common root could not be resolved`,
        );
    }

    return path.join(
        path.dirname(result.stdout.trim()),
        ...CANONICAL_SOT_REFERENCE_PROVENANCE.handoff.projectRealpathSuffix,
    );
}

export const SOT_FIXTURE_PROJECT_ROOT = resolveSotFixtureProjectRoot();

export const SOT_FIXTURE_WEB_ROOT = path.join(
    SOT_FIXTURE_PROJECT_ROOT,
    "ui_kits/web",
);

export const SOT_FIXTURE_PREVIEW_ROOT = path.join(
    SOT_FIXTURE_PROJECT_ROOT,
    "preview",
);

export const SOT_FIXTURE_ASSET_ROOT = path.join(
    SOT_FIXTURE_PROJECT_ROOT,
    "assets",
);

export const SOT_SOURCE_ASSET_DIR = path.join(
    SOT_FIXTURE_ASSET_ROOT,
    "sources",
);

export function sotFixtureFileUrl(...segments: string[]) {
    return pathToFileURL(path.join(SOT_FIXTURE_PROJECT_ROOT, ...segments)).href;
}

export const SOT_COMPONENT_LIBRARY_URL = sotFixtureFileUrl(
    "ui_kits",
    "web",
    "component-library.html",
);

export const SOT_WORKSTATION_URL = sotFixtureFileUrl(
    "ui_kits",
    "web",
    "index.html",
);

export const SOT_SYSTEM_REFERENCE_URL = sotFixtureFileUrl(
    "preview",
    "19-system-reference.html",
);
