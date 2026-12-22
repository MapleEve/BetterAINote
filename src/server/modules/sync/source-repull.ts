import {
    repullSourceRecordingForUser,
    SourceRepullError,
    type SourceRepullFailureReason,
} from "./sync-recordings";

export type SourceRepullState = "idle" | "running" | "succeeded" | "failed";

export type SourceRepullStatus = {
    state: SourceRepullState;
    startedAt: string | null;
    finishedAt: string | null;
    reason: SourceRepullFailureReason | null;
};

type SourceRepullEntry = {
    status: SourceRepullStatus;
    finishedAtMs: number | null;
    promise: Promise<SourceRepullStatus> | null;
};

// Failed outcomes are kept so a reload still explains the last failure; the
// cap only bounds memory for long-running servers.
const MAX_RETAINED_FAILURES = 500;
const IDLE_STATUS: SourceRepullStatus = {
    state: "idle",
    startedAt: null,
    finishedAt: null,
    reason: null,
};

const repullEntries = new Map<string, SourceRepullEntry>();

function entryKey(userId: string, recordingId: string) {
    return `${userId}\u0000${recordingId}`;
}

function pruneRetainedFailures() {
    let retained = 0;
    for (const entry of repullEntries.values()) {
        if (entry.finishedAtMs !== null) retained += 1;
    }
    // Map iteration follows insertion order, so the oldest failures go first.
    for (const [key, entry] of repullEntries) {
        if (retained <= MAX_RETAINED_FAILURES) break;
        if (entry.finishedAtMs !== null) {
            repullEntries.delete(key);
            retained -= 1;
        }
    }
}

/**
 * Returns the current or last failed repull for a recording. A failure stays
 * visible until the next repull attempt, or until the source data is updated
 * afterwards (for example by a later sync), at which point it is stale.
 */
export function getSourceRepullStatus(
    userId: string,
    recordingId: string,
    sourceUpdatedAt?: string | null,
): SourceRepullStatus {
    const key = entryKey(userId, recordingId);
    const entry = repullEntries.get(key);
    if (!entry) {
        return IDLE_STATUS;
    }

    if (
        entry.status.state === "failed" &&
        entry.status.finishedAt &&
        sourceUpdatedAt &&
        sourceUpdatedAt > entry.status.finishedAt
    ) {
        repullEntries.delete(key);
        return IDLE_STATUS;
    }

    return entry.status;
}

/**
 * Re-pulls one recording's source report. Concurrent calls for the same
 * recording join the in-flight run instead of starting another upstream pull.
 * Resolves with the final status; failures resolve as `failed` with a public
 * reason so every joined caller sees the same outcome.
 */
export function repullRecordingSource(
    userId: string,
    recordingId: string,
): Promise<SourceRepullStatus> {
    const key = entryKey(userId, recordingId);
    const existing = repullEntries.get(key);
    if (existing?.promise) {
        return existing.promise;
    }

    const now = new Date();
    const entry: SourceRepullEntry = {
        status: {
            state: "running",
            startedAt: now.toISOString(),
            finishedAt: null,
            reason: null,
        },
        finishedAtMs: null,
        promise: null,
    };

    const finish = (reason: SourceRepullFailureReason | null) => {
        const finishedAt = new Date();
        entry.status = {
            state: reason ? "failed" : "succeeded",
            startedAt: entry.status.startedAt,
            finishedAt: finishedAt.toISOString(),
            reason,
        };
        entry.finishedAtMs = finishedAt.getTime();
        entry.promise = null;
        if (reason) {
            // Re-insert so the newest failure is the last one pruned.
            repullEntries.delete(key);
            repullEntries.set(key, entry);
            pruneRetainedFailures();
        } else if (repullEntries.get(key) === entry) {
            // Success is reported to every joined caller through the promise;
            // there is nothing left to explain after a reload.
            repullEntries.delete(key);
        }
        return entry.status;
    };

    entry.promise = repullSourceRecordingForUser(userId, recordingId).then(
        () => finish(null),
        (error: unknown) => {
            if (!(error instanceof SourceRepullError)) {
                console.error("Source repull failed:", {
                    error: error instanceof Error ? error.name : "unknown",
                });
            }
            return finish(
                error instanceof SourceRepullError
                    ? error.reason
                    : "source-repull-failed",
            );
        },
    );
    repullEntries.set(key, entry);
    return entry.promise;
}

export function getSourceRepullFailureHttpStatus(
    reason: SourceRepullFailureReason,
) {
    switch (reason) {
        case "recording-not-found":
        case "source-recording-not-found":
            return 404;
        case "source-repull-unavailable":
        case "source-connection-unavailable":
            return 409;
        default:
            return 502;
    }
}
