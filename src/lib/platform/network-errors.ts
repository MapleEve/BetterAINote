interface NetworkErrorDetails {
    code?: unknown;
    syscall?: unknown;
    errors?: unknown;
}

function readDetails(error: unknown): NetworkErrorDetails | null {
    if (!error || typeof error !== "object") {
        return null;
    }
    const cause = (error as { cause?: unknown }).cause;
    return (
        cause && typeof cause === "object" ? cause : error
    ) as NetworkErrorDetails | null;
}

/**
 * True when the host could not be reached at all. macOS also answers this way
 * when it denies an app access to the local network. EHOSTUNREACH on an open
 * connection does not count: the request may already have been received. A
 * hostname with several addresses fails with one entry per attempt in `errors`.
 */
export function isHostUnreachable(error: unknown) {
    const details = readDetails(error);
    if (details?.code !== "EHOSTUNREACH") {
        return false;
    }
    if (Array.isArray(details.errors)) {
        return details.errors.every(
            (attempt: NetworkErrorDetails | null) =>
                attempt?.syscall === "connect",
        );
    }
    return details.syscall === "connect";
}

/** True when a request failed before anything could be sent. */
export function isConnectionNeverEstablished(error: unknown) {
    const code = readDetails(error)?.code;
    return (
        code === "ECONNREFUSED" ||
        code === "ENOTFOUND" ||
        isHostUnreachable(error)
    );
}
