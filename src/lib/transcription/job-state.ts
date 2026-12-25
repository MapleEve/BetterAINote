export const TRANSCRIPTION_JOB_STATUSES = [
    "pending",
    "submitted",
    "processing",
    "succeeded",
    "failed",
] as const;

export type TranscriptionJobStatus =
    (typeof TRANSCRIPTION_JOB_STATUSES)[number];

export const PUBLIC_TRANSCRIPTION_REMOTE_STATUSES = [
    "queued",
    "converting",
    "denoising",
    "transcribing",
    "identifying",
    "processing",
    "completed",
    "failed",
] as const;

export type PublicTranscriptionRemoteStatus =
    (typeof PUBLIC_TRANSCRIPTION_REMOTE_STATUSES)[number];

export const TRANSCRIPTION_FAILURE_REASONS = [
    "not-configured",
    "audio-unavailable",
    "service-unreachable",
    "unauthorized",
    "rejected",
    "service-failed",
    "result-unknown",
    "save-failed",
    "unknown",
] as const;

export type TranscriptionFailureReason =
    (typeof TRANSCRIPTION_FAILURE_REASONS)[number];

export interface PublicTranscriptionJob {
    status: TranscriptionJobStatus;
    remoteStatus: PublicTranscriptionRemoteStatus | null;
    /** A recording reuses its job row; this tells one run from the next. */
    requestedAt?: string;
    completedAt?: string;
    failureReason?: TranscriptionFailureReason;
}

/** One recording's run as the notices need it, on any list page. */
export interface TranscriptionActivityEntry {
    recordingId: string;
    title: string;
    canRetranscribe: boolean;
    job: PublicTranscriptionJob;
}

export interface TranscriptionActivityResponse {
    /** Server time of this answer. */
    checkedAt: string;
    entries: TranscriptionActivityEntry[];
}

export interface PublicTranscriptionTranscript {
    text: string;
    detectedLanguage: string | null;
    transcriptionType: string | null;
    supportsSpeakers?: boolean;
    speakerMap: Record<string, string> | null;
    segments: Array<{
        text?: string | null;
        speakerLabel?: string | null;
        displaySpeaker?: string | null;
        startMs?: number | null;
        endMs?: number | null;
    }> | null;
}

export interface TranscriptionStateResponse<
    TTranscript extends
        PublicTranscriptionTranscript = PublicTranscriptionTranscript,
> {
    transcript: TTranscript | null;
    job: PublicTranscriptionJob | null;
}

export type ResolvedTranscriptionState<
    TTranscript extends
        PublicTranscriptionTranscript = PublicTranscriptionTranscript,
> =
    | {
          state: "active";
          transcript: TTranscript | null;
          job: PublicTranscriptionJob;
      }
    | {
          state: "failed";
          transcript: TTranscript | null;
          job: PublicTranscriptionJob;
      }
    | {
          state: "completed";
          transcript: TTranscript;
          job: PublicTranscriptionJob | null;
      }
    | {
          state: "idle";
          transcript: null;
          job: PublicTranscriptionJob | null;
      };

const TRANSCRIPTION_JOB_STATUS_SET = new Set<string>(
    TRANSCRIPTION_JOB_STATUSES,
);
const PUBLIC_REMOTE_STATUS_SET = new Set<string>(
    PUBLIC_TRANSCRIPTION_REMOTE_STATUSES,
);
const FAILURE_REASON_SET = new Set<string>(TRANSCRIPTION_FAILURE_REASONS);

export function isTranscriptionJobStatus(
    value: unknown,
): value is TranscriptionJobStatus {
    return typeof value === "string" && TRANSCRIPTION_JOB_STATUS_SET.has(value);
}

export function normalizePublicTranscriptionRemoteStatus(
    value: unknown,
): PublicTranscriptionRemoteStatus | null {
    return typeof value === "string" && PUBLIC_REMOTE_STATUS_SET.has(value)
        ? (value as PublicTranscriptionRemoteStatus)
        : null;
}

export function normalizeTranscriptionFailureReason(
    value: unknown,
): TranscriptionFailureReason {
    return typeof value === "string" && FAILURE_REASON_SET.has(value)
        ? (value as TranscriptionFailureReason)
        : "unknown";
}

export function normalizePublicTranscriptionJob(
    value: unknown,
): PublicTranscriptionJob | null {
    if (!value || typeof value !== "object") {
        return null;
    }

    const candidate = value as Record<string, unknown>;
    if (!isTranscriptionJobStatus(candidate.status)) {
        return null;
    }

    return {
        status: candidate.status,
        remoteStatus: normalizePublicTranscriptionRemoteStatus(
            candidate.remoteStatus,
        ),
        ...(typeof candidate.requestedAt === "string"
            ? { requestedAt: candidate.requestedAt }
            : {}),
        ...(typeof candidate.completedAt === "string"
            ? { completedAt: candidate.completedAt }
            : {}),
        ...(candidate.failureReason !== undefined
            ? {
                  failureReason: normalizeTranscriptionFailureReason(
                      candidate.failureReason,
                  ),
              }
            : {}),
    };
}

export function isActiveTranscriptionJob(
    job?: Pick<PublicTranscriptionJob, "status"> | null,
) {
    return (
        job?.status === "pending" ||
        job?.status === "submitted" ||
        job?.status === "processing"
    );
}

export function arePublicTranscriptionJobsEqual(
    left?: PublicTranscriptionJob | null,
    right?: PublicTranscriptionJob | null,
) {
    return (
        (left?.status ?? null) === (right?.status ?? null) &&
        (left?.remoteStatus ?? null) === (right?.remoteStatus ?? null) &&
        left?.requestedAt === right?.requestedAt &&
        left?.completedAt === right?.completedAt &&
        left?.failureReason === right?.failureReason
    );
}

export function resolveTranscriptionState<
    TTranscript extends PublicTranscriptionTranscript,
>(
    response?: Partial<TranscriptionStateResponse<TTranscript>> | null,
): ResolvedTranscriptionState<TTranscript> {
    const job = normalizePublicTranscriptionJob(response?.job);
    const transcript = response?.transcript ?? null;

    if (job && isActiveTranscriptionJob(job)) {
        return { state: "active", transcript, job };
    }

    if (job?.status === "failed") {
        return { state: "failed", transcript, job };
    }

    if (transcript) {
        return { state: "completed", transcript, job };
    }

    return { state: "idle", transcript: null, job };
}
