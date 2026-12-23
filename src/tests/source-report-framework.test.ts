import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { type ComponentProps, createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { LanguageProvider } from "@/components/language-provider";
import {
    SourceReportView,
    type SourceReportViewProps,
} from "@/features/dashboard/components/source-report-view";
import { translate } from "@/lib/i18n";
import {
    CANONICAL_SOT_REFERENCE_ROOT_ENV,
    resolveVerifiedCanonicalSotReference,
    resolveVerifiedSotReference,
} from "../../e2e/helpers/canonical-sot-reference";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CANONICAL_SOT_VERIFIER_FIXTURE_RELATIVE_ROOT =
    "e2e/fixtures/canonical-sot-verifier/root";
const CANONICAL_SOT_VERIFIER_FIXTURE_ROOT = path.join(
    ROOT,
    "..",
    CANONICAL_SOT_VERIFIER_FIXTURE_RELATIVE_ROOT,
);
const CANONICAL_SOT_VERIFIER_FIXTURE_INTEGRITY_PATH = path.join(
    ROOT,
    "../e2e/fixtures/canonical-sot-verifier/integrity.json",
);
const CANONICAL_SOT_VERIFIER_FIXTURE_SNAPSHOT = {
    fileCount: 1,
    manifestSha256:
        "c68935faf874d06a3003526cc37d78997c2ed93482863036b4315b6151d10d3b",
};

function read(relativePath: string) {
    return readFileSync(path.join(ROOT, relativePath), "utf8");
}

async function withCanonicalSotReferenceRoot<T>(
    configuredRoot: string | undefined,
    callback: () => Promise<T>,
) {
    const previousCanonicalSotReferenceRoot =
        process.env[CANONICAL_SOT_REFERENCE_ROOT_ENV];

    if (configuredRoot === undefined) {
        delete process.env[CANONICAL_SOT_REFERENCE_ROOT_ENV];
    } else {
        process.env[CANONICAL_SOT_REFERENCE_ROOT_ENV] = configuredRoot;
    }

    try {
        return await callback();
    } finally {
        if (previousCanonicalSotReferenceRoot === undefined) {
            delete process.env[CANONICAL_SOT_REFERENCE_ROOT_ENV];
        } else {
            process.env[CANONICAL_SOT_REFERENCE_ROOT_ENV] =
                previousCanonicalSotReferenceRoot;
        }
    }
}

function listFixtureFiles(directory: string, root = directory): string[] {
    return readdirSync(directory, { withFileTypes: true })
        .sort((left, right) => left.name.localeCompare(right.name))
        .flatMap((entry) => {
            const target = path.join(directory, entry.name);
            if (entry.isDirectory()) {
                return listFixtureFiles(target, root);
            }
            return [path.relative(root, target).split(path.sep).join("/")];
        });
}

describe("source report framework integration", () => {
    const report = (overrides: Partial<SourceReportViewProps> = {}) => {
        const props: SourceReportViewProps = {
            durationLabel: "02:05",
            hasAudio: true,
            hidden: false,
            language: "zh-CN",
            onOpenSource: vi.fn(),
            onRefresh: vi.fn(),
            onRepull: vi.fn(),
            onViewLog: vi.fn(),
            openAvailable: true,
            openLabel: "在 TicNote 中打开",
            provider: {
                key: "ticnote",
                name: "TicNote",
                sentenceName: "TicNote",
            },
            readable: "音频 · 转写",
            recordedAt: "2026-05-01 10:00",
            repull: {
                available: true,
                disabled: false,
                failure: null,
                loading: false,
            },
            segmentCount: 1,
            segments: [
                {
                    id: "s1",
                    speaker: "Maple",
                    text: "来源逐字稿",
                    time: "00:00 – 00:05",
                },
            ],
            state: "loaded",
            subState: "complete",
            summaryAvailable: true,
            summaryLines: ["第一点", "第二点"],
            summaryStatus: { label: "已生成", tone: "ok" },
            syncStatus: { label: "已同步", tone: "ok" },
            title: "Weekly sync",
            transcriptAvailable: true,
            transcriptStatus: { label: "已生成", tone: "ok" },
            updatedAt: "2026-05-01 11:00",
            ...overrides,
        };
        return renderToStaticMarkup(
            createElement(
                LanguageProvider,
                { language: "zh-CN" } as ComponentProps<
                    typeof LanguageProvider
                >,
                createElement(SourceReportView, props),
            ),
        );
    };
    const buttonTag = (html: string, testId: string) =>
        html.match(
            new RegExp(`<button(?=[^>]*data-testid="${testId}")[^>]*>`),
        )?.[0];

    it("keeps both surfaces on the neutral source-report endpoint", () => {
        expect(
            read("features/recordings/components/source-report-panel.tsx"),
        ).toMatch(/`\/api\/recordings\/\$\{recordingId\}\/source-report`/);
        expect(read("features/dashboard/workstation.tsx")).toMatch(
            /`\/api\/recordings\/\$\{selectedRecordingId\}\/source-report`/,
        );
    });

    it("shows what the source delivered, with its summary and facts", () => {
        const html = report();
        for (const text of [
            "来源逐字稿",
            "Maple",
            "00:00 – 00:05",
            "第一点",
            "第二点",
            "Weekly sync",
            "2026-05-01 10:00",
            "2026-05-01 11:00",
            "音频 · 转写",
            "已同步",
        ]) {
            expect(html).toContain(text);
        }
        for (const section of ["transcript", "summary", "metadata"]) {
            expect(html).toContain(`source-report-section-${section}`);
        }
        for (const action of ["open-source", "repull", "refresh"]) {
            const button = buttonTag(html, `source-report-${action}`);
            expect(button).toBeDefined();
            expect(button).not.toContain("disabled");
        }
        expect(html).not.toContain("source-report-missing");
    });

    it("says which part the source did not deliver", () => {
        const html = report({
            hasAudio: false,
            segments: [],
            subState: "both-missing",
            summaryAvailable: false,
            summaryLines: [],
            transcriptAvailable: false,
        });
        expect(html).toContain(
            translate("zh-CN", "sourceReport.sourceOnlyNoAudio"),
        );
        expect(html).toContain(
            translate("zh-CN", "sourceReport.transcriptMissing"),
        );
        expect(html).toContain(
            translate("zh-CN", "sourceReport.summaryMissing"),
        );
        expect(html).not.toContain("source-report-section-summary");
        expect(html).toMatch(
            /<ol(?=[^>]*data-testid="source-report-segments")(?=[^>]*hidden="")/,
        );
    });

    it("explains unavailable, running and failed source actions", () => {
        const unavailable = report({
            openAvailable: false,
            repull: {
                available: false,
                disabled: true,
                failure: null,
                loading: false,
            },
        });
        for (const [action, key] of [
            ["open-source", "openSourceUnavailable"],
            ["repull", "repullUnavailable"],
        ]) {
            const button = buttonTag(unavailable, `source-report-${action}`);
            expect(button).toContain('disabled=""');
            expect(button).toContain(
                `title="${translate("zh-CN", `sourceReport.${key}`)}"`,
            );
        }

        const running = report({
            repull: {
                available: true,
                disabled: true,
                failure: null,
                loading: true,
            },
        });
        expect(buttonTag(running, "source-report-repull")).toContain(
            'aria-busy="true"',
        );
        expect(running).toContain(
            translate("zh-CN", "sourceReport.repullingSource"),
        );

        const failed = report({
            repull: {
                available: true,
                disabled: false,
                failure: { message: "来源暂时不可用", reason: null },
                loading: false,
            },
        });
        expect(failed).toMatch(/<p[^>]*role="alert"[^>]*>来源暂时不可用<\/p>/);
    });

    it("announces loading, failure and a recording without a source", () => {
        const loading = report({ state: "loading" });
        expect(loading).toContain('aria-busy="true"');
        expect(loading).not.toContain("来源逐字稿");

        const failed = report({ state: "error" });
        expect(failed).toContain('role="alert"');
        expect(failed).toContain('aria-live="assertive"');
        expect(failed).toContain(translate("zh-CN", "sourceReport.errorTitle"));
        expect(buttonTag(failed, "source-report-refresh")).toBeDefined();
        expect(buttonTag(failed, "source-report-activity-log")).toBeDefined();

        const empty = report({ state: "empty" });
        expect(empty).toContain(
            translate("zh-CN", "sourceReport.noLinkedSourceTitle"),
        );
        expect(empty).not.toContain('role="alert"');
    });

    it("returns explicit UNPROVEN evidence when the canonical SOT root is unset", async () => {
        await withCanonicalSotReferenceRoot(undefined, async () => {
            await expect(
                resolveVerifiedCanonicalSotReference(),
            ).resolves.toEqual({
                available: false,
                reason: "UNPROVEN: canonical audit skipped because BETTERAINOTE_CANONICAL_SOT_REFERENCE_ROOT is not set.",
            });
        });
    });

    it("verifies the tracked sanitized fixture with the same manifest verifier used for the real handoff", async () => {
        await withCanonicalSotReferenceRoot(
            CANONICAL_SOT_VERIFIER_FIXTURE_RELATIVE_ROOT,
            async () => {
                await expect(
                    resolveVerifiedSotReference({
                        rootEnvironmentVariable:
                            CANONICAL_SOT_REFERENCE_ROOT_ENV,
                        snapshot: CANONICAL_SOT_VERIFIER_FIXTURE_SNAPSHOT,
                        subject: "sanitized verifier fixture",
                    }),
                ).resolves.toMatchObject({
                    available: true,
                    reference: {
                        root: CANONICAL_SOT_VERIFIER_FIXTURE_ROOT,
                    },
                    snapshot: CANONICAL_SOT_VERIFIER_FIXTURE_SNAPSHOT,
                });
            },
        );
    });

    it("returns explicit UNPROVEN evidence when the verifier fixture root is missing", async () => {
        await withCanonicalSotReferenceRoot(
            `${CANONICAL_SOT_VERIFIER_FIXTURE_RELATIVE_ROOT}/missing`,
            async () => {
                await expect(
                    resolveVerifiedSotReference({
                        rootEnvironmentVariable:
                            CANONICAL_SOT_REFERENCE_ROOT_ENV,
                        snapshot: CANONICAL_SOT_VERIFIER_FIXTURE_SNAPSHOT,
                        subject: "sanitized verifier fixture",
                    }),
                ).resolves.toEqual({
                    available: false,
                    reason: "UNPROVEN: canonical audit skipped because BETTERAINOTE_CANONICAL_SOT_REFERENCE_ROOT does not resolve to a readable handoff root.",
                });
            },
        );
    });

    it("keeps the verifier fixture tracked, structure-only, and integrity-pinned", () => {
        const integrity = JSON.parse(
            readFileSync(CANONICAL_SOT_VERIFIER_FIXTURE_INTEGRITY_PATH, "utf8"),
        );
        const fixtureFiles = listFixtureFiles(
            CANONICAL_SOT_VERIFIER_FIXTURE_ROOT,
        );
        const trackedPaths = [
            "e2e/fixtures/canonical-sot-verifier/integrity.json",
            ...fixtureFiles.map(
                (relativePath) =>
                    `e2e/fixtures/canonical-sot-verifier/root/${relativePath}`,
            ),
        ];

        expect(integrity).toEqual({
            fixtureRole: "synthetic canonical SOT verifier structure fixture",
            sourceMaterial: "synthetic; no private handoff content copied",
            prohibitedContent: [
                "recordings",
                "transcripts",
                "tokens",
                "private identifiers",
            ],
            requiredFiles: ["project/ui_kits/web/index.html"],
            snapshot: CANONICAL_SOT_VERIFIER_FIXTURE_SNAPSHOT,
        });
        expect(fixtureFiles).toEqual(integrity.requiredFiles);
        expect(
            readFileSync(
                path.join(
                    CANONICAL_SOT_VERIFIER_FIXTURE_ROOT,
                    "project/ui_kits/web/index.html",
                ),
                "utf8",
            ),
        ).toBe(
            '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Canonical SOT verifier fixture</title></head><body>synthetic structure-only fixture</body></html>\n',
        );

        for (const trackedPath of trackedPaths) {
            expect(() =>
                execFileSync(
                    "git",
                    ["ls-files", "--error-unmatch", trackedPath],
                    {
                        cwd: path.join(ROOT, ".."),
                        stdio: "pipe",
                    },
                ),
            ).not.toThrow();
        }
    });

    it("marks a legacy handoff-layout root as explicit UNPROVEN evidence", async () => {
        await withCanonicalSotReferenceRoot(
            CANONICAL_SOT_VERIFIER_FIXTURE_ROOT,
            async () => {
                await expect(
                    resolveVerifiedCanonicalSotReference(),
                ).resolves.toEqual({
                    available: false,
                    reason: "UNPROVEN: canonical audit skipped because BETTERAINOTE_CANONICAL_SOT_REFERENCE_ROOT does not match the verified 182-file handoff manifest.",
                });
            },
        );
    });
});
