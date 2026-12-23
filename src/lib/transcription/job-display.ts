import { normalizeTranscriptionFailureReason } from "./job-state";

export interface TranscriptionJobLike {
    status?: string | null;
    remoteStatus?: string | null;
}

export type TranscriptionJobDisplayState =
    | "queuedLocal"
    | "queuedRemote"
    | "converting"
    | "denoising"
    | "transcribingAudio"
    | "identifying"
    | "processing";

const ACTIVE_TRANSCRIPTION_JOB_STATUSES = new Set([
    "pending",
    "submitted",
    "processing",
]);

export function isActiveTranscriptionJob(job?: TranscriptionJobLike | null) {
    return ACTIVE_TRANSCRIPTION_JOB_STATUSES.has(job?.status ?? "");
}

export function getTranscriptionJobDisplayState(
    job?: TranscriptionJobLike | null,
): TranscriptionJobDisplayState | null {
    if (!isActiveTranscriptionJob(job)) {
        return null;
    }

    if (job?.status === "pending") {
        return "queuedLocal";
    }

    switch (job?.remoteStatus) {
        case "queued":
            return "queuedRemote";
        case "converting":
            return "converting";
        case "denoising":
            return "denoising";
        case "transcribing":
            return "transcribingAudio";
        case "identifying":
            return "identifying";
        default:
            return "processing";
    }
}

/**
 * i18n key of the short state label shared by the recording list row and the
 * Activity Center, so both name an active job the same way.
 */
export function getTranscriptionJobStateLabelKey(
    job?: TranscriptionJobLike | null,
) {
    const state = getTranscriptionJobDisplayState(job);
    return state ? `transcriptionJobState.${state}` : null;
}

type Translator = (
    key: string,
    replacements?: Record<string, string | number>,
) => string;

/** What to tell the user about a failed job, never the service's own words. */
export function getTranscriptionFailureText(
    t: Translator,
    reason: string | undefined,
    hasTranscript: boolean,
) {
    if (reason === "not-submitted") {
        return withKeptTranscript(
            t,
            t("recordingDetail.retx.submitNotSent"),
            hasTranscript,
        );
    }
    const known = normalizeTranscriptionFailureReason(reason);
    return withKeptTranscript(
        t,
        t(`transcriptionFailure.${known}`),
        // A result that failed to save may have been written in part.
        hasTranscript && known !== "save-failed",
    );
}

function withKeptTranscript(t: Translator, reason: string, kept: boolean) {
    return kept ? t("recordingDetail.retx.transcriptKept", { reason }) : reason;
}

export type RetranscriptionBannerState =
    | "completed"
    | "failed"
    | "idle"
    | "queued"
    | "running"
    | "unavailable";

/**
 * Banner of a transcription run. "Again" and "the current result" are only
 * said when there is an earlier transcript. After a finished run the caller
 * has to say whether one was replaced, because by then there always is one.
 */
export function getRetranscriptionBannerCopy(
    t: Translator,
    {
        failureReason,
        hasTranscript,
        job,
        state,
    }: {
        failureReason?: string;
        hasTranscript: boolean;
        job?: TranscriptionJobLike | null;
        state: RetranscriptionBannerState;
    },
) {
    const key = (name: string) => `recordingDetail.retx.${name}`;
    switch (state) {
        case "completed":
            return {
                title: t(
                    key(
                        hasTranscript
                            ? "completedTitle"
                            : "firstCompletedTitle",
                    ),
                ),
                description: t(
                    key(
                        hasTranscript
                            ? "completedDescription"
                            : "firstCompletedDescription",
                    ),
                ),
            };
        case "failed":
            return {
                title: t(
                    key(hasTranscript ? "failedTitle" : "firstFailedTitle"),
                ),
                description: getTranscriptionFailureText(
                    t,
                    failureReason,
                    hasTranscript,
                ),
            };
        case "running":
            return {
                title: t(
                    key(hasTranscript ? "runningTitle" : "firstRunningTitle"),
                ),
                description: t(
                    key(
                        hasTranscript
                            ? "runningDescription"
                            : "firstRunningDescription",
                    ),
                    {
                        stage: t(
                            getTranscriptionJobStateLabelKey(job) ??
                                "transcriptionJobState.processing",
                        ),
                    },
                ),
            };
        case "queued":
            return {
                title: t(key("queuedTitle")),
                description: t(key("queuedDescription")),
            };
        case "idle":
        case "unavailable":
            return {
                title: t(key("idleTitle")),
                description: t(key("idleDescription")),
            };
    }
}
