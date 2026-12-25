import type { TranscriptionJobData } from "@/features/dashboard/transcript-data";
import {
    getTranscriptionJobDisplayState,
    isActiveTranscriptionJob,
} from "@/lib/transcription/job-display";

export type RetxState =
    | "idle"
    | "queued"
    | "running"
    | "failed"
    | "submit-failed"
    | "completed"
    | "unavailable";

export function isRetxActive(state: string): boolean {
    return state === "queued" || state === "running";
}

export function getRetxStateFromActiveJob(
    job: TranscriptionJobData | null | undefined,
): Extract<RetxState, "queued" | "running"> | null {
    const displayState = getTranscriptionJobDisplayState(job);
    if (!displayState) {
        return null;
    }

    return displayState === "queuedLocal" || displayState === "queuedRemote"
        ? "queued"
        : "running";
}

/** Forgets queued or running progress; outcomes stay. */
export function dropRetxProgress(
    states: Map<string, RetxState>,
    recordingId: string,
) {
    const state = states.get(recordingId);
    if (state !== "queued" && state !== "running") return states;
    const next = new Map(states);
    next.delete(recordingId);
    return next;
}

/**
 * What the banner of the open recording shows: what this page did last, else
 * what the job says.
 */
export function resolveRetxState({
    explicit,
    hasRecording,
    hasAudio,
    job,
    dismissed,
}: {
    explicit: RetxState;
    hasRecording: boolean;
    hasAudio: boolean;
    job: TranscriptionJobData | null | undefined;
    /** Whether the user dismissed the outcome of this run. */
    dismissed: boolean;
}): Exclude<RetxState, "submit-failed"> {
    if (explicit !== "idle") {
        return explicit === "submit-failed" ? "failed" : explicit;
    }
    if (!hasRecording || !hasAudio) return "unavailable";
    if (!job) return "idle";
    if (isActiveTranscriptionJob(job)) {
        return getRetxStateFromActiveJob(job) ?? "running";
    }
    if (dismissed) return "idle";
    if (job.status === "failed") return "failed";
    return job.status === "succeeded" ? "completed" : "idle";
}
