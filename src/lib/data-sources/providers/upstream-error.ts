/** An upstream platform refused a request, by HTTP status or its own code. */
export class SourceUpstreamError extends Error {
    constructor(
        message: string,
        readonly status: number,
        /** The platform's own result code, when it sent one. */
        readonly upstreamCode: number | null = null,
    ) {
        super(message);
        this.name = "SourceUpstreamError";
    }
}

/** True when the platform no longer accepts the saved sign-in details. */
export function isSourceSignInRejected(error: unknown) {
    return error instanceof SourceUpstreamError && error.status === 401;
}

/** True when the sign-in works but may not read what was asked for. */
export function isSourcePermissionDenied(error: unknown) {
    return error instanceof SourceUpstreamError && error.status === 403;
}

/**
 * Narrows a failed connection check to a code the UI can explain.
 * Anything unrecognized stays `invalid-connection`.
 */
export function getConnectionFailureCode(error: unknown) {
    if (isSourceSignInRejected(error) || isSourcePermissionDenied(error)) {
        return "connection-rejected";
    }

    if (error instanceof SourceUpstreamError) {
        return error.status === 429 || error.status >= 500
            ? "connection-unreachable"
            : "invalid-connection";
    }

    // fetch() reports DNS, TLS and socket failures as TypeError.
    return error instanceof TypeError
        ? "connection-unreachable"
        : "invalid-connection";
}

const RESULT_CODE_FIELDS = ["code", "status", "errcode", "errorCode"] as const;
const SIGN_IN_FAILURE_PATTERN =
    /expired|unauthori[sz]ed|forbidden|not logged in|invalid (?:token|session)|登录|过期|失效/i;

function readFailureCode(value: unknown) {
    const code =
        typeof value === "string" && /^-?\d+$/.test(value)
            ? Number(value)
            : value;
    // Codes that are words, or that some platform may use for success, prove
    // nothing on their own.
    return typeof code === "number" && ![0, 1, 200].includes(code)
        ? code
        : null;
}

/**
 * Rejects an HTTP 200 reply that reports a failure instead of a list.
 *
 * An account without recordings must keep working, and platforms express that
 * as an empty array, null, or a missing field. Only an explicit failure marker
 * counts, and never when the reply did contain items.
 */
export function assertUpstreamListReply(
    payload: unknown,
    itemCount: number,
    httpStatus: number,
) {
    if (itemCount > 0) return;

    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
        throw new SourceUpstreamError("Unexpected list reply", httpStatus);
    }

    const reply = payload as Record<string, unknown>;
    for (const field of RESULT_CODE_FIELDS) {
        const code = readFailureCode(reply[field]);
        if (code !== null) {
            throw new SourceUpstreamError(
                "List reply failed",
                httpStatus,
                code,
            );
        }
    }

    const text = [reply.error, reply.message, reply.msg].find(
        (value) => typeof value === "string",
    );
    if (
        reply.success === false ||
        (typeof text === "string" && SIGN_IN_FAILURE_PATTERN.test(text))
    ) {
        throw new SourceUpstreamError("List reply failed", httpStatus);
    }
}
