import {
    normalizePublicTranscriptionRemoteStatus,
    type PublicTranscriptionJob,
    type TranscriptionFailureReason,
} from "./job-state";

type TranscriptionJobRecord = {
    status: string;
    remoteStatus?: string | null;
    lastError?: string | null;
    providerJobId?: string | null;
    submissionState?: string | null;
    requestedAt?: Date | null;
    completedAt?: Date | null;
};

const NOT_CONFIGURED_ERRORS = new Set([
    "No private transcription service URL configured",
    "No transcription API configured",
    "vstream transcription plugin is not installed",
    // Reached when the URL is removed while a job is running.
    "Private transcription job is missing its remote job id or base URL",
]);

// How the runtime itself reports a request that never got through.
const REQUEST_NOT_DELIVERED =
    /^(?:unable to connect|fetch failed|connect econnrefused|getaddrinfo)/i;

const UNREACHABLE_ERROR =
    /unable to connect|connection (?:error|refused|was closed)|network socket disconnected|econnrefused|econnreset|enotfound|fetch failed|network error|timed? ?out/i;

/** Reads the HTTP status our providers put at the start of their messages. */
export function readTranscriptionErrorStatus(message: string) {
    const match =
        message.match(/^(\d{3}) /) ?? message.match(/failed \((\d{3})\)/);
    return match ? Number(match[1]) : null;
}

/**
 * Turns the stored error of a failed job into a fixed reason. The stored text
 * can quote the transcription service, so it must never reach the interface.
 */
export function classifyTranscriptionFailure(
    job: Omit<TranscriptionJobRecord, "status">,
): TranscriptionFailureReason {
    if (job.submissionState === "uncertain") {
        return "result-unknown";
    }

    const error = job.lastError ?? "";
    if (NOT_CONFIGURED_ERRORS.has(error)) {
        return "not-configured";
    }
    if (error.startsWith("Failed to download file from")) {
        return "audio-unavailable";
    }
    // The worker marks the remote side completed before it saves the result.
    if (job.remoteStatus === "completed") {
        return "save-failed";
    }

    // Once a job was accepted, only our own polling message carries a status of
    // the service; other text is the service describing its failure.
    const acceptedJobFailed =
        Boolean(job.providerJobId) &&
        !error.startsWith("Voice-transcribe job polling failed");
    if (REQUEST_NOT_DELIVERED.test(error)) {
        return "service-unreachable";
    }
    if (acceptedJobFailed) {
        return "service-failed";
    }

    switch (readTranscriptionErrorStatus(error)) {
        case null:
            break;
        case 401:
        case 403:
            return "unauthorized";
        case 400:
        case 413:
        case 415:
        case 422:
            return "rejected";
        case 404:
        case 408:
        case 502:
        case 503:
        case 504:
            return "service-unreachable";
        default:
            return "service-failed";
    }

    return UNREACHABLE_ERROR.test(error) ? "service-unreachable" : "unknown";
}

export function serializePublicTranscriptionJob<TStatus extends string>(
    job: TranscriptionJobRecord & { status: TStatus },
) {
    return {
        status: job.status,
        remoteStatus: normalizePublicTranscriptionRemoteStatus(
            job.remoteStatus,
        ),
        ...(job.requestedAt
            ? { requestedAt: job.requestedAt.toISOString() }
            : {}),
        ...(job.completedAt
            ? { completedAt: job.completedAt.toISOString() }
            : {}),
        ...(job.status === "failed"
            ? { failureReason: classifyTranscriptionFailure(job) }
            : {}),
    } satisfies Omit<PublicTranscriptionJob, "status"> & { status: string };
}
