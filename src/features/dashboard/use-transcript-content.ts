"use client";

import {
    type Dispatch,
    type SetStateAction,
    useCallback,
    useEffect,
    useRef,
    useState,
} from "react";
import { readResponseError } from "@/features/dashboard/response-error";
import {
    areTranscriptionsEqual,
    hasTranscriptContent,
    mergeTranscriptionData,
    type TranscriptionData,
    type TranscriptionPollTranscriptData,
} from "@/features/dashboard/transcript-data";
import type { Translator } from "@/features/dashboard/translator";

/**
 * The list only carries the text of a transcript. The segments of the open one
 * are read when it is shown.
 */
export function useTranscriptContent({
    recordingId: selectedRecordingId,
    transcription: selectedTranscription,
    setTranscriptions,
    t,
}: {
    recordingId: string | null;
    transcription: TranscriptionData | undefined;
    setTranscriptions: Dispatch<SetStateAction<Map<string, TranscriptionData>>>;
    t: Translator;
}) {
    const loadingTranscriptIdsRef = useRef<Set<string>>(new Set());
    const [loadingTranscriptIds, setLoadingTranscriptIds] = useState<
        Set<string>
    >(() => new Set());
    const [transcriptLoadErrors, setTranscriptLoadErrors] = useState<
        Map<string, string>
    >(() => new Map());

    const markTranscriptLoading = useCallback((recordingId: string) => {
        setLoadingTranscriptIds((previous) => {
            if (previous.has(recordingId)) {
                return previous;
            }
            const next = new Set(previous);
            next.add(recordingId);
            return next;
        });
    }, []);

    const clearTranscriptLoading = useCallback((recordingId: string) => {
        setLoadingTranscriptIds((previous) => {
            if (!previous.has(recordingId)) {
                return previous;
            }
            const next = new Set(previous);
            next.delete(recordingId);
            return next;
        });
    }, []);

    const loadRecordingTranscription = useCallback(
        async (recordingId: string) => {
            if (loadingTranscriptIdsRef.current.has(recordingId)) {
                return null;
            }

            loadingTranscriptIdsRef.current.add(recordingId);
            markTranscriptLoading(recordingId);
            setTranscriptLoadErrors((previous) => {
                if (!previous.has(recordingId)) {
                    return previous;
                }
                const next = new Map(previous);
                next.delete(recordingId);
                return next;
            });

            try {
                const response = await fetch(`/api/recordings/${recordingId}`, {
                    cache: "no-store",
                    headers: { Accept: "application/json" },
                });
                if (!response.ok) {
                    throw new Error(
                        await readResponseError(
                            response,
                            t("recordingDetail.transcriptReadFailed"),
                        ),
                    );
                }

                const data = (await response.json()) as {
                    transcription?: TranscriptionPollTranscriptData | null;
                };
                const transcription = data.transcription;
                if (!transcription) {
                    setTranscriptions((previous) => {
                        const current = previous.get(recordingId);
                        if (hasTranscriptContent(current)) {
                            return previous;
                        }
                        const next = new Map(previous);
                        next.set(recordingId, {
                            ...current,
                            hasTranscript: false,
                            text: null,
                            segments: null,
                        });
                        return next;
                    });
                    return null;
                }

                setTranscriptions((previous) => {
                    const current = previous.get(recordingId);
                    const merged = mergeTranscriptionData(current, {
                        hasTranscript:
                            hasTranscriptContent({
                                text: transcription.text,
                                segments: transcription.segments,
                            }) || Boolean(current?.hasTranscript),
                        text: transcription.text ?? null,
                        language: transcription.detectedLanguage ?? null,
                        speakerMap: transcription.speakerMap ?? null,
                        segments: transcription.segments ?? null,
                    });
                    if (areTranscriptionsEqual(current, merged)) {
                        return previous;
                    }
                    const next = new Map(previous);
                    next.set(recordingId, merged);
                    return next;
                });
                return transcription;
            } catch (error) {
                const message =
                    error instanceof Error && error.message.trim()
                        ? error.message
                        : t("recordingDetail.transcriptReadFailed");
                setTranscriptLoadErrors((previous) => {
                    const next = new Map(previous);
                    next.set(recordingId, message);
                    return next;
                });
                return null;
            } finally {
                loadingTranscriptIdsRef.current.delete(recordingId);
                clearTranscriptLoading(recordingId);
            }
        },
        [clearTranscriptLoading, markTranscriptLoading, setTranscriptions, t],
    );

    useEffect(() => {
        const recordingId = selectedRecordingId;
        if (
            !recordingId ||
            !selectedTranscription?.hasTranscript ||
            selectedTranscription.segments !== undefined
        ) {
            return;
        }

        void loadRecordingTranscription(recordingId);
    }, [
        loadRecordingTranscription,
        selectedRecordingId,
        selectedTranscription,
    ]);

    const handleSpeakersChanged = useCallback(
        (recordingId: string, speakerMap: Record<string, string>) => {
            // Keyed by the saved recording, which may no longer be selected.
            setTranscriptions((previous) => {
                const current = previous.get(recordingId);
                if (!current) {
                    return previous;
                }
                const next = new Map(previous);
                next.set(recordingId, {
                    ...current,
                    speakerMap,
                    segments: current.segments?.map((segment) => ({
                        ...segment,
                        displaySpeaker:
                            speakerMap[segment.speakerLabel ?? ""]?.trim() ||
                            segment.speakerLabel,
                    })),
                });
                return next;
            });
        },
        [setTranscriptions],
    );

    return {
        isTranscriptLoading: selectedRecordingId
            ? loadingTranscriptIds.has(selectedRecordingId)
            : false,
        transcriptLoadError: selectedRecordingId
            ? (transcriptLoadErrors.get(selectedRecordingId) ?? null)
            : null,
        loadRecordingTranscription,
        handleSpeakersChanged,
    };
}
