import {
    isActiveTranscriptionJob,
    normalizePublicTranscriptionJob,
    type PublicTranscriptionTranscript,
    type ResolvedTranscriptionState,
    resolveTranscriptionState,
    type TranscriptionActivityEntry,
    type TranscriptionActivityResponse,
    type TranscriptionStateResponse,
} from "@/lib/transcription/job-state";

export type TranscriptionServiceErrorCategory =
    | "unauthorized"
    | "not-found"
    | "unavailable"
    | "network"
    | "unknown";

export class TranscriptionServiceError extends Error {
    constructor(public readonly category: TranscriptionServiceErrorCategory) {
        super(`Transcription request failed: ${category}`);
        this.name = "TranscriptionServiceError";
    }
}

export interface QueueTranscriptionResult<
    TTranscript extends
        PublicTranscriptionTranscript = PublicTranscriptionTranscript,
> extends TranscriptionStateResponse<TTranscript> {
    queued: boolean;
}

function endpoint(recordingId: string) {
    return `/api/recordings/${encodeURIComponent(recordingId)}/transcribe`;
}

function categoryForStatus(status: number): TranscriptionServiceErrorCategory {
    if (status === 429 || status >= 500) return "network";
    if (status === 401 || status === 403) return "unauthorized";
    if (status === 404) return "not-found";
    if (status === 400 || status === 409 || status === 422) {
        return "unavailable";
    }
    return "unknown";
}

async function readJson(response: Response) {
    try {
        return (await response.json()) as Record<string, unknown>;
    } catch {
        return {};
    }
}

function normalizeTranscript(
    value: unknown,
): PublicTranscriptionTranscript | null {
    if (!value || typeof value !== "object") return null;
    const candidate = value as Record<string, unknown>;
    if (typeof candidate.text !== "string") return null;

    return {
        text: candidate.text,
        detectedLanguage:
            typeof candidate.detectedLanguage === "string"
                ? candidate.detectedLanguage
                : null,
        transcriptionType:
            typeof candidate.transcriptionType === "string"
                ? candidate.transcriptionType
                : null,
        supportsSpeakers:
            typeof candidate.supportsSpeakers === "boolean"
                ? candidate.supportsSpeakers
                : true,
        speakerMap:
            candidate.speakerMap && typeof candidate.speakerMap === "object"
                ? (candidate.speakerMap as Record<string, string>)
                : null,
        segments: Array.isArray(candidate.segments)
            ? candidate.segments.flatMap(normalizeSegment)
            : null,
    };
}

function optionalString(value: unknown) {
    return typeof value === "string" ? value : null;
}

function optionalNumber(value: unknown) {
    return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function normalizeSegment(
    value: unknown,
): NonNullable<PublicTranscriptionTranscript["segments"]> {
    if (!value || typeof value !== "object") return [];
    const segment = value as Record<string, unknown>;

    return [
        {
            text: optionalString(segment.text),
            speakerLabel: optionalString(segment.speakerLabel),
            displaySpeaker: optionalString(segment.displaySpeaker),
            startMs: optionalNumber(segment.startMs),
            endMs: optionalNumber(segment.endMs),
        },
    ];
}

export function normalizeTranscriptionResponse(
    value: unknown,
): TranscriptionStateResponse {
    const candidate =
        value && typeof value === "object"
            ? (value as Record<string, unknown>)
            : {};

    return {
        transcript: normalizeTranscript(candidate.transcript),
        job: normalizePublicTranscriptionJob(candidate.job),
    };
}

async function request(
    recordingId: string,
    init: RequestInit,
): Promise<Record<string, unknown>> {
    let response: Response;
    try {
        response = await fetch(endpoint(recordingId), init);
    } catch (error) {
        if (init.signal?.aborted) throw error;
        throw new TranscriptionServiceError("network");
    }

    const data = await readJson(response);
    if (!response.ok) {
        throw new TranscriptionServiceError(categoryForStatus(response.status));
    }
    return data;
}

export async function getRecordingTranscription(
    recordingId: string,
    signal?: AbortSignal,
) {
    return normalizeTranscriptionResponse(
        await request(recordingId, { cache: "no-store", signal }),
    );
}

export async function queueRecordingTranscription(
    recordingId: string,
    options: { force?: boolean; signal?: AbortSignal } = {},
): Promise<QueueTranscriptionResult> {
    const data = await request(recordingId, {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(options.force ? { force: true } : {}),
        signal: options.signal,
    });
    const normalized = normalizeTranscriptionResponse(data);

    return {
        ...normalized,
        queued: data.queued === true,
    };
}

function normalizeActivityEntry(value: unknown): TranscriptionActivityEntry[] {
    if (!value || typeof value !== "object") return [];
    const entry = value as Record<string, unknown>;
    const job = normalizePublicTranscriptionJob(entry.job);
    if (
        !job ||
        typeof entry.recordingId !== "string" ||
        typeof entry.title !== "string"
    ) {
        return [];
    }

    return [
        {
            recordingId: entry.recordingId,
            title: entry.title,
            canRetranscribe: entry.canRetranscribe === true,
            job,
        },
    ];
}

/** Throws unless the answer is complete, so a caller keeps what it has. */
export async function getTranscriptionActivity(
    completedSince: string | null,
    signal?: AbortSignal,
): Promise<TranscriptionActivityResponse> {
    const query = completedSince
        ? `?completedSince=${encodeURIComponent(completedSince)}`
        : "";
    const response = await fetch(`/api/recordings/activity${query}`, {
        cache: "no-store",
        signal,
    });
    if (!response.ok) {
        throw new TranscriptionServiceError(categoryForStatus(response.status));
    }

    const data = await readJson(response);
    const checkedAt = data.checkedAt;
    if (
        typeof checkedAt !== "string" ||
        Number.isNaN(Date.parse(checkedAt)) ||
        !Array.isArray(data.entries)
    ) {
        throw new TranscriptionServiceError("unknown");
    }

    return {
        checkedAt,
        entries: data.entries.flatMap(normalizeActivityEntry),
    };
}

function waitForNextPoll(delayMs: number, signal: AbortSignal) {
    return new Promise<void>((resolve, reject) => {
        if (signal.aborted) {
            reject(signal.reason);
            return;
        }

        const timeoutId = window.setTimeout(() => {
            signal.removeEventListener("abort", abort);
            resolve();
        }, delayMs);
        const abort = () => {
            window.clearTimeout(timeoutId);
            reject(signal.reason);
        };
        signal.addEventListener("abort", abort, { once: true });
    });
}

export async function pollRecordingTranscription(
    recordingId: string,
    options: {
        signal: AbortSignal;
        intervalMs?: number;
        onSnapshot: (
            snapshot: ResolvedTranscriptionState,
        ) => void | Promise<void>;
    },
) {
    const intervalMs = options.intervalMs ?? 3000;

    while (!options.signal.aborted) {
        try {
            const snapshot = resolveTranscriptionState(
                await getRecordingTranscription(recordingId, options.signal),
            );
            if (options.signal.aborted) return;
            await options.onSnapshot(snapshot);
            if (!isActiveTranscriptionJob(snapshot.job)) return;
        } catch (error) {
            if (options.signal.aborted) return;
            if (
                !(error instanceof TranscriptionServiceError) ||
                error.category !== "network"
            ) {
                throw error;
            }
        }

        try {
            await waitForNextPoll(intervalMs, options.signal);
        } catch {
            return;
        }
    }
}
