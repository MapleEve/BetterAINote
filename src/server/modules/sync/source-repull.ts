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

const FINISHED_STATUS_TTL_MS = 60 * 60 * 1000;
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

function pruneFinishedEntries(nowMs: number) {
    for (const [key, entry] of repullEntries) {
        if (
            entry.finishedAtMs !== null &&
            nowMs - entry.finishedAtMs > FINISHED_STATUS_TTL_MS
        ) {
            repullEntries.delete(key);
        }
    }
}

export function getSourceRepullStatus(
    userId: string,
    recordingId: string,
): SourceRepullStatus {
    pruneFinishedEntries(Date.now());
    return (
        repullEntries.get(entryKey(userId, recordingId))?.status ?? IDLE_STATUS
    );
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
    pruneFinishedEntries(now.getTime());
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
