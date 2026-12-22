export type AiRenameState =
    | "loading"
    | "preview"
    | "review"
    | "error"
    | "unavailable";

export type AiRenameFailure =
    | { state: "unavailable"; reason: "service" | "transcript" }
    | { state: "error"; reason: "generation" };

/**
 * Maps a failed POST /api/recordings/[id]/rename/auto response to the panel
 * state. Only a missing service or transcript is "unavailable"; anything
 * else is a retryable generation error.
 */
export function aiRenameFailureFromResponse(
    code: string | null | undefined,
): AiRenameFailure {
    if (code === "title-generation-unavailable") {
        return { state: "unavailable", reason: "service" };
    }
    if (code === "transcript-missing") {
        return { state: "unavailable", reason: "transcript" };
    }
    return { state: "error", reason: "generation" };
}

/**
 * Apply is a two-step confirmation: the first press on a suggested title
 * opens the review (old vs new) step, the second press saves it through the
 * same rename endpoint as manual renames.
 */
export function aiRenameApplyStep(
    state: AiRenameState,
): "review" | "commit" | null {
    if (state === "preview") return "review";
    if (state === "review") return "commit";
    return null;
}
