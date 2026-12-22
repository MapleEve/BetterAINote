import { SourceUpstreamError } from "./providers/upstream-error";
import { SourceProviderSettingsError } from "./types";

const SAFE_CODE_PATTERN = /^[\w.-]{1,64}$/;

function readCode(error: object, field: string) {
    const value = (error as Record<string, unknown>)[field];
    if (typeof value === "number") return value;
    return typeof value === "string" && SAFE_CODE_PATTERN.test(value)
        ? value
        : undefined;
}

/**
 * The only form in which data source failures may be logged: error type,
 * status and codes. Messages are dropped because they can quote upstream
 * replies, signed URLs, or the parameters of a failed database query.
 */
export function summarizeSourceError(
    error: unknown,
    depth = 0,
): Record<string, unknown> {
    if (!error || typeof error !== "object") return { name: typeof error };

    const cause = (error as { cause?: unknown }).cause;
    return {
        name: readCode(error, "name") ?? "Error",
        code: readCode(error, "code"),
        status: readCode(error, "status"),
        ...(error instanceof SourceProviderSettingsError
            ? { reason: error.reason ?? undefined }
            : {}),
        ...(error instanceof SourceUpstreamError
            ? { upstreamCode: error.upstreamCode ?? undefined }
            : {}),
        cause:
            cause && depth < 3
                ? summarizeSourceError(cause, depth + 1)
                : undefined,
    };
}
