import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.join(process.cwd(), "src");

function readSource(relativePath: string) {
    return readFileSync(path.join(ROOT, relativePath), "utf8");
}

describe("dashboard transcription panel integration", () => {
    it("keeps transcript, copy, and retranscription states in the mounted panel", () => {
        const panel = readSource(
            "features/dashboard/components/transcription-panel.tsx",
        );

        for (const hook of [
            'data-control="copy-local-transcript"',
            'data-control="retranscribe-recording"',
            'data-panel="dashboard-transcript-empty"',
        ]) {
            expect(panel).toContain(hook);
        }
    });
});
