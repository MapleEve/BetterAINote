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

function readResultCode(value: unknown) {
    if (typeof value === "number") return value;
    return typeof value === "string" && /^-?\d+$/.test(value)
        ? Number(value)
        : null;
}

/**
 * Rejects an HTTP 200 reply that reports a failure in place of its content.
 *
 * An account without recordings must keep working, and platforms express that
 * as an empty array, null, or a missing field. Only an explicit failure marker
 * counts, so anything ambiguous passes.
 */
export function assertUpstreamReply(
    payload: unknown,
    content: unknown[] | object | null | undefined,
    httpStatus: number,
) {
    const isEmptyList = Array.isArray(content) && content.length === 0;
    if (content && Object.keys(content).length > 0) return;
    if (payload === null || payload === undefined || Array.isArray(payload)) {
        return;
    }
    if (typeof payload !== "object") {
        throw new SourceUpstreamError("Unexpected reply", httpStatus);
    }

    const reply = payload as Record<string, unknown>;
    if (reply.success === true) return;

    const codes = RESULT_CODE_FIELDS.map((field) =>
        readResultCode(reply[field]),
    ).filter((code) => code !== null);
    // Next to a real list only a certain failure counts. Without one, codes
    // that some platform may use for success still prove nothing.
    const failureCode = codes.find((code) =>
        isEmptyList
            ? code < 0 || (code >= 400 && code < 600)
            : ![0, 1, 200].includes(code),
    );
    if (failureCode !== undefined) {
        throw new SourceUpstreamError("Reply failed", httpStatus, failureCode);
    }

    const reportsSignIn =
        !codes.includes(0) &&
        [reply.error, reply.message, reply.msg].some(
            (text) =>
                typeof text === "string" && SIGN_IN_FAILURE_PATTERN.test(text),
        );
    if (reply.success === false || reportsSignIn) {
        throw new SourceUpstreamError("Reply failed", httpStatus);
    }
}
