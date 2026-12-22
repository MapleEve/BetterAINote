import { describe, expect, it } from "vitest";
import {
    aiRenameApplyStep,
    aiRenameFailureFromResponse,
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
});
