"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { readResponseError } from "@/features/dashboard/response-error";
import type {
    TranscriptionData,
    TranscriptionPollTranscriptData,
} from "@/features/dashboard/transcript-data";
import type { Translator } from "@/features/dashboard/translator";

/**
 * The list only carries the text of a transcript. The segments of the open one
 * are read when it is shown.
 */
export function useTranscriptContent({
    recordingId: selectedRecordingId,
    transcription: selectedTranscription,
    recordReadTranscript,
    renameSpeakers,
    t,
}: {
    recordingId: string | null;
    transcription: TranscriptionData | undefined;
    recordReadTranscript: (
        recordingId: string,
        transcription: TranscriptionPollTranscriptData | null | undefined,
    ) => void;
    renameSpeakers: (
        recordingId: string,
        speakerMap: Record<string, string>,
    ) => void;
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
                recordReadTranscript(recordingId, transcription);
                return transcription || null;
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
        [
            clearTranscriptLoading,
            markTranscriptLoading,
            recordReadTranscript,
            t,
        ],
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

    return {
        isTranscriptLoading: selectedRecordingId
            ? loadingTranscriptIds.has(selectedRecordingId)
            : false,
        transcriptLoadError: selectedRecordingId
            ? (transcriptLoadErrors.get(selectedRecordingId) ?? null)
            : null,
        loadRecordingTranscription,
        handleSpeakersChanged: renameSpeakers,
    };
}
