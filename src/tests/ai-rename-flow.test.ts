import { describe, expect, it } from "vitest";
import {
    aiRenameApplyStep,
    aiRenameButtonStep,
    aiRenameFailureFromResponse,
    isSameAiRenameSession,
    nextTitleGenerationConfigured,
} from "@/features/recordings/ai-rename-flow";

describe("AI rename flow", () => {
    it("maps service and transcript gaps to the unavailable state", () => {
        expect(
            aiRenameFailureFromResponse("title-generation-unavailable"),
        ).toEqual({ state: "unavailable", reason: "service" });
        expect(aiRenameFailureFromResponse("transcript-missing")).toEqual({
            state: "unavailable",
            reason: "transcript",
        });
    });

    it("treats provider failures, network errors and unknown codes as retryable errors", () => {
        for (const code of ["title-generation-failed", null, undefined, "x"]) {
            expect(aiRenameFailureFromResponse(code)).toEqual({
                state: "error",
                reason: "generation",
            });
        }
    });

    it("requires a review step before committing a suggested title", () => {
        expect(aiRenameApplyStep("preview")).toBe("review");
        expect(aiRenameApplyStep("review")).toBe("commit");
        expect(aiRenameApplyStep("loading")).toBeNull();
        expect(aiRenameApplyStep("error")).toBeNull();
        expect(aiRenameApplyStep("unavailable")).toBeNull();
    });

    it("treats a save as stale once the panel was reopened or moved on", () => {
        const started = { recordingId: "rec-1", requestId: 3 };
        expect(isSameAiRenameSession(started, { ...started })).toBe(true);
        expect(
            isSameAiRenameSession(started, { ...started, requestId: 4 }),
        ).toBe(false);
        expect(
            isSameAiRenameSession(started, {
                ...started,
                recordingId: "rec-2",
            }),
        ).toBe(false);
    });

    it("keeps the last known availability when settings cannot be refetched", () => {
        expect(nextTitleGenerationConfigured(true, null)).toBe(true);
        expect(nextTitleGenerationConfigured(null, null)).toBe(false);
        expect(
            nextTitleGenerationConfigured(true, {
                titleGenerationApiKeySet: false,
            }),
        ).toBe(false);
        expect(
            nextTitleGenerationConfigured(false, {
                titleGenerationApiKeySet: true,
            }),
        ).toBe(true);
    });

    it("keeps the button from leaving a title that is being saved", () => {
        expect(aiRenameButtonStep({ applying: true, open: true })).toBe(
            "ignore",
        );
        expect(aiRenameButtonStep({ applying: false, open: true })).toBe(
            "close",
        );
        expect(aiRenameButtonStep({ applying: false, open: false })).toBe(
            "generate",
        );
    });
});
