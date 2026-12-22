export const DISMISSED_TRANSCRIPTION_RUNS_STORAGE_KEY =
    "dashboard-dismissed-transcription-runs";

/** Recording id to the `requestedAt` of the run whose banner was dismissed. */
export type DismissedTranscriptionRuns = Readonly<Record<string, string>>;

type TranscriptionRun = { requestedAt?: string } | null | undefined;

export function parseDismissedTranscriptionRuns(
    stored: string | null,
): DismissedTranscriptionRuns {
    if (!stored) return {};
    try {
        const value: unknown = JSON.parse(stored);
        if (!value || typeof value !== "object" || Array.isArray(value)) {
            return {};
        }
        return Object.fromEntries(
            Object.entries(value).filter(
                (entry): entry is [string, string] =>
                    typeof entry[1] === "string",
            ),
        );
    } catch {
        return {};
    }
}

export function isTranscriptionRunDismissed(
    runs: DismissedTranscriptionRuns,
    recordingId: string,
    job: TranscriptionRun,
) {
    return (
        job?.requestedAt !== undefined && runs[recordingId] === job.requestedAt
    );
}

export function dismissTranscriptionRun(
    runs: DismissedTranscriptionRuns,
    recordingId: string,
    job: TranscriptionRun,
): DismissedTranscriptionRuns {
    return job?.requestedAt === undefined ||
        runs[recordingId] === job.requestedAt
        ? runs
        : { ...runs, [recordingId]: job.requestedAt };
}
