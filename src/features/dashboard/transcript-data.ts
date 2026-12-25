import { applySpeakerMap } from "@/lib/transcription/voice-transcribe-metadata";

export type TranscriptionData = {
    hasTranscript?: boolean;
    supportsSpeakers?: boolean;
    text?: string | null;
    language?: string | null;
    speakerMap?: Record<string, string> | null;
    segments?: TranscriptSegmentData[] | null;
};

type TranscriptSegmentData = {
    text?: string | null;
    speakerLabel?: string | null;
    displaySpeaker?: string | null;
    startMs?: number | null;
    endMs?: number | null;
};

type TranscriptTurn = {
    text: string;
    speakerName?: string | null;
    startMs?: number | null;
    endMs?: number | null;
};

export type TranscriptionPollTranscriptData = {
    text?: string | null;
    detectedLanguage?: string | null;
    supportsSpeakers?: boolean;
    speakerMap?: Record<string, string> | null;
    segments?: TranscriptSegmentData[] | null;
};

export type TranscriptionJobData = {
    status: string;
    remoteStatus?: string | null;
    requestedAt?: string;
    completedAt?: string;
    failureReason?: string;
};

export function transcriptionDataFromPoll(
    transcription: TranscriptionPollTranscriptData,
    keepExisting = false,
): TranscriptionData {
    return {
        hasTranscript:
            hasTranscriptContent({
                text: transcription.text,
                segments: transcription.segments,
            }) || keepExisting,
        ...(typeof transcription.supportsSpeakers === "boolean"
            ? { supportsSpeakers: transcription.supportsSpeakers }
            : {}),
        text: transcription.text ?? null,
        language: transcription.detectedLanguage ?? null,
        speakerMap: transcription.speakerMap ?? null,
        segments: transcription.segments ?? null,
    };
}

export function mergeTranscriptionData(
    current: TranscriptionData | undefined,
    incoming: TranscriptionData,
) {
    if (!current) {
        return incoming;
    }

    const textChanged =
        incoming.text !== undefined && incoming.text !== current.text;

    return {
        ...current,
        ...incoming,
        supportsSpeakers:
            incoming.supportsSpeakers === undefined
                ? current.supportsSpeakers
                : incoming.supportsSpeakers,
        text: incoming.text === undefined ? current.text : incoming.text,
        language:
            incoming.language === undefined
                ? current.language
                : incoming.language,
        speakerMap:
            incoming.speakerMap === undefined
                ? current.speakerMap
                : incoming.speakerMap,
        segments:
            incoming.segments === undefined
                ? textChanged
                    ? undefined
                    : current.segments
                : incoming.segments,
    };
}

function areSpeakerMapsEqual(
    left: Record<string, string> | null | undefined,
    right: Record<string, string> | null | undefined,
) {
    if (left === right) {
        return true;
    }

    const leftEntries = Object.entries(left ?? {});
    const rightEntries = Object.entries(right ?? {});
    return (
        leftEntries.length === rightEntries.length &&
        leftEntries.every(([key, value]) => right?.[key] === value)
    );
}

function areTranscriptSegmentsEqual(
    left: TranscriptSegmentData[] | null | undefined,
    right: TranscriptSegmentData[] | null | undefined,
) {
    if (left === right) {
        return true;
    }
    if (!left || !right || left.length !== right.length) {
        return false;
    }

    return left.every((segment, index) => {
        const candidate = right[index];
        return (
            candidate?.text === segment.text &&
            candidate.speakerLabel === segment.speakerLabel &&
            candidate.displaySpeaker === segment.displaySpeaker &&
            candidate.startMs === segment.startMs &&
            candidate.endMs === segment.endMs
        );
    });
}

export function areTranscriptionsEqual(
    left: TranscriptionData | undefined,
    right: TranscriptionData | undefined,
) {
    return (
        left === right ||
        (left?.hasTranscript === right?.hasTranscript &&
            left?.supportsSpeakers === right?.supportsSpeakers &&
            left?.text === right?.text &&
            left?.language === right?.language &&
            areSpeakerMapsEqual(left?.speakerMap, right?.speakerMap) &&
            areTranscriptSegmentsEqual(left?.segments, right?.segments))
    );
}

export function reconcileTranscriptionMaps(
    current: Map<string, TranscriptionData>,
    incoming: Map<string, TranscriptionData>,
) {
    const next = new Map(
        Array.from(incoming, ([recordingId, transcription]) => [
            recordingId,
            mergeTranscriptionData(current.get(recordingId), transcription),
        ]),
    );

    if (
        current.size === next.size &&
        Array.from(next).every(([recordingId, transcription]) =>
            areTranscriptionsEqual(current.get(recordingId), transcription),
        )
    ) {
        return current;
    }

    return next;
}

export function transcriptTurns(
    transcription: TranscriptionData | null | undefined,
): TranscriptTurn[] {
    const segmentTurns =
        transcription?.segments?.flatMap((segment) => {
            const text = segment.text?.trim();
            if (!text) {
                return [];
            }

            return [
                {
                    text,
                    speakerName:
                        segment.displaySpeaker?.trim() ||
                        segment.speakerLabel?.trim() ||
                        null,
                    startMs: segment.startMs,
                    endMs: segment.endMs,
                },
            ];
        }) ?? [];
    if (segmentTurns.length > 0) {
        return segmentTurns;
    }

    const trimmed = applySpeakerMap(
        transcription?.text ?? "",
        transcription?.speakerMap,
    ).trim();
    if (!trimmed) return [];
    const paragraphs = trimmed
        .split(/\n{2,}/)
        .map((part) => part.trim())
        .filter(Boolean);
    const turns = paragraphs.length > 0 ? paragraphs : [trimmed];
    return turns.map((text) => ({ text }));
}

export function hasTranscriptContent(
    transcription: TranscriptionData | null | undefined,
) {
    return Boolean(
        transcription?.text?.trim() ||
            transcription?.segments?.some((segment) =>
                Boolean(segment.text?.trim()),
            ),
    );
}

type TranscriptCopyState = "ready" | "missing" | "loading" | "error";

/** The text the copy button takes: the saved text, or what the turns say. */
export function localTranscriptTextOf(
    transcription: TranscriptionData | null | undefined,
    turns: readonly TranscriptTurn[],
) {
    return (
        applySpeakerMap(
            transcription?.text ?? "",
            transcription?.speakerMap,
        ).trim() || turns.map((turn) => turn.text).join("\n\n")
    );
}

export function localTranscriptCopyStateOf({
    loading,
    error,
    text,
}: {
    loading: boolean;
    error: string | null;
    text: string;
}): TranscriptCopyState {
    if (loading) return "loading";
    if (error && !text.trim()) return "error";
    return text.trim() ? "ready" : "missing";
}
