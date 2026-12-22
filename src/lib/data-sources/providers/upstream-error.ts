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
