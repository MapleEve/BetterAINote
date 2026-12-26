import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const DOCS_ROOT = path.join(ROOT, "docs");
const PUBLIC_ROOT = path.join(ROOT, "public");

function collectInstructionFiles(directory: string): string[] {
    return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
        const fullPath = path.join(directory, entry.name);
        if (entry.isDirectory()) {
            return collectInstructionFiles(fullPath);
        }

        return entry.isFile() &&
            (entry.name === "AGENTS.md" || entry.name === "CLAUDE.md")
            ? [path.relative(ROOT, fullPath)]
            : [];
    });
}

describe("public release hygiene", () => {
    it("keeps agent instruction files out of the runtime public surface", () => {
        expect(collectInstructionFiles(PUBLIC_ROOT)).toEqual([]);
    });

    it("keeps agent instruction files out of publishable docs", () => {
        expect(collectInstructionFiles(DOCS_ROOT)).toEqual([]);
    });

    it("keeps generated hero source files out of the public git surface", () => {
        const ignored = readFileSync(path.join(ROOT, ".gitignore"), "utf8");
        const trackedRemotionFiles = execFileSync(
            "git",
            ["ls-files", "remotion"],
            { cwd: ROOT, encoding: "utf8" },
        )
            .trim()
            .split("\n")
            .filter(Boolean);
        const packageJson = readFileSync(
            path.join(ROOT, "package.json"),
            "utf8",
        );

        expect(ignored).toContain("/remotion/");
        expect(trackedRemotionFiles).toEqual([]);
        expect(packageJson).not.toContain("docs:hero");
        expect(packageJson).not.toContain("@remotion");
        expect(packageJson).not.toContain('"remotion"');
    });

    it("keeps compiled native .node binaries out of tracked git source files", () => {
        const trackedNativeBinaries = execFileSync(
            "git",
            ["ls-files", "*.node"],
            { cwd: ROOT, encoding: "utf8" },
        )
            .trim()
            .split("\n")
            .filter(Boolean);

        expect(trackedNativeBinaries).toEqual([]);
    });

    it("keeps private vstream package URLs out of package.json and bun.lock", () => {
        const pkg = JSON.parse(
            readFileSync(path.join(ROOT, "package.json"), "utf8"),
        ) as {
            dependencies?: Record<string, string>;
            optionalDependencies?: Record<string, string>;
            devDependencies?: Record<string, string>;
        };
        const bunLock = readFileSync(path.join(ROOT, "bun.lock"), "utf8");

        expect(pkg.dependencies?.["@mapleeve/vstream-asr"]).toBeUndefined();
        expect(
            pkg.optionalDependencies?.["@mapleeve/vstream-asr"],
        ).toBeUndefined();
        expect(pkg.devDependencies?.["@mapleeve/vstream-asr"]).toBeUndefined();
        expect(bunLock).not.toMatch(/https?:\/\/[^\s"]*vstream-asr/i);
        expect(bunLock).not.toContain("@mapleeve/vstream-asr");
    });
});
