"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { readResponseError } from "@/features/dashboard/response-error";
import type { Translator } from "@/features/dashboard/translator";
import { useRecordingChange } from "@/features/dashboard/use-recording-change";
import {
    type AiRenameState,
    aiRenameApplyStep,
    aiRenameButtonStep,
    aiRenameFailureFromResponse,
    isSameAiRenameSession,
    nextTitleGenerationConfigured,
} from "@/features/recordings/ai-rename-flow";
import type { Recording } from "@/types/recording";

/**
 * A title suggested from the transcript of the open recording: asked for,
 * reviewed, then written. Answers for a preview that has been left are
 * dropped.
 */
export function useAiRename({
    recording,
    initialRecordingId,
    hasTranscript,
    settingsOpen,
    onRetitled,
    onAppliedToOpen,
    t,
}: {
    recording: Recording | null;
    initialRecordingId: string | null;
    hasTranscript: boolean;
    settingsOpen: boolean;
    onRetitled: (recordingId: string, filename: string) => void;
    /** The written title is that of the recording still shown. */
    onAppliedToOpen: (filename: string) => void;
    t: Translator;
}) {
    const selectedRecordingId = recording?.id ?? null;
    const [aiOpen, setAiOpen] = useState(false);
    const [aiState, setAiState] = useState<AiRenameState>("loading");
    const [aiPreviewTitle, setAiPreviewTitle] = useState("");
    const [aiError, setAiError] = useState("");
    const aiRequestIdRef = useRef(0);
    const aiServerUnavailableRef = useRef(false);
    const [aiApplying, setAiApplying] = useState(false);
    const [titleGenerationConfigured, setTitleGenerationConfigured] = useState<
        boolean | null
    >(null);

    function reset() {
        setAiOpen(false);
        setAiState("loading");
        setAiPreviewTitle("");
        setAiError("");
        setAiApplying(false);
    }
    const selectedRecordingIdRef = useRecordingChange(
        recording,
        initialRecordingId,
        () => {
            aiRequestIdRef.current += 1;
            reset();
        },
    );

    const aiUnavailableIsService = Boolean(
        recording && titleGenerationConfigured === false && hasTranscript,
    );
    const aiUnavailableReason = recording
        ? titleGenerationConfigured === true && !hasTranscript
            ? t("recordingDetail.ai.needsTranscript")
            : aiUnavailableIsService
              ? t("recordingDetail.ai.serviceUnavailable")
              : ""
        : t("recordingDetail.ai.selectRecording");

    // Runs on mount and again whenever the settings dialog closes, so a service
    // configured there is usable without a reload.
    useEffect(() => {
        if (settingsOpen) return;
        let active = true;
        fetch("/api/settings/title-generation", { cache: "no-store" })
            .then((response) => (response.ok ? response.json() : null))
            .then((data: { titleGenerationApiKeySet?: boolean } | null) => {
                if (!active) return;
                setTitleGenerationConfigured((current) =>
                    nextTitleGenerationConfigured(current, data),
                );
            })
            .catch(() => {
                if (active) {
                    setTitleGenerationConfigured((current) =>
                        nextTitleGenerationConfigured(current, null),
                    );
                }
            });
        return () => {
            active = false;
        };
    }, [settingsOpen]);

    useEffect(() => {
        if (!selectedRecordingId || titleGenerationConfigured === null) return;
        if (aiUnavailableReason) {
            if (aiOpen) {
                setAiState("unavailable");
                setAiError(aiUnavailableReason);
            }
            return;
        }
        // Keep the panel open when the server itself reported the gap.
        if (aiState === "unavailable" && !aiServerUnavailableRef.current) {
            setAiOpen(false);
            setAiState("loading");
            setAiError("");
        }
    }, [
        aiOpen,
        aiState,
        aiUnavailableReason,
        selectedRecordingId,
        titleGenerationConfigured,
    ]);

    async function preview() {
        if (!recording) return;
        if (aiUnavailableReason) {
            setAiOpen(true);
            setAiState("unavailable");
            setAiError(aiUnavailableReason);
            setAiApplying(false);
            return;
        }
        const recordingId = recording.id;
        const requestId = aiRequestIdRef.current + 1;
        aiRequestIdRef.current = requestId;
        aiServerUnavailableRef.current = false;
        const isStale = () =>
            aiRequestIdRef.current !== requestId ||
            selectedRecordingIdRef.current !== recordingId;
        setAiOpen(true);
        setAiState("loading");
        setAiPreviewTitle("");
        setAiError("");
        setAiApplying(false);
        const fail = (code: string | null) => {
            if (isStale()) return;
            const failure = aiRenameFailureFromResponse(code);
            setAiError(
                failure.state === "error"
                    ? t("recordingDetail.ai.noResult")
                    : failure.reason === "transcript"
                      ? t("recordingDetail.ai.needsTranscript")
                      : t("recordingDetail.ai.serviceUnavailable"),
            );
            aiServerUnavailableRef.current = failure.state === "unavailable";
            setAiState(failure.state);
        };
        try {
            const response = await fetch(
                `/api/recordings/${recordingId}/rename/auto`,
                {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ mode: "preview" }),
                },
            );
            const data = (await response.json().catch(() => null)) as {
                filename?: string;
                code?: string;
            } | null;
            if (isStale()) return;
            if (!response.ok || !data?.filename?.trim()) {
                fail(data?.code ?? null);
                return;
            }
            setAiPreviewTitle(data.filename.trim());
            setAiState("preview");
        } catch {
            fail(null);
        }
    }

    async function apply() {
        if (!recording || !aiPreviewTitle.trim()) return;
        const recordingId = recording.id;
        const session = { recordingId, requestId: aiRequestIdRef.current };
        const isCurrent = () =>
            isSameAiRenameSession(session, {
                recordingId: selectedRecordingIdRef.current,
                requestId: aiRequestIdRef.current,
            });
        const step = aiRenameApplyStep(aiState);
        if (step === "review") {
            setAiState("review");
            return;
        }
        if (step !== "commit") return;
        const filename = aiPreviewTitle.trim();
        setAiApplying(true);
        try {
            const response = await fetch(
                `/api/recordings/${recordingId}/rename`,
                {
                    method: "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ filename }),
                },
            );
            if (!response.ok) {
                const error = await readResponseError(
                    response,
                    t("recordingDetail.ai.writebackFailed"),
                );
                toast.error(error);
                return;
            }
            onRetitled(recordingId, filename);
            toast.success(t("recordingDetail.ai.applied"));
            // The user may have moved on while this was saving.
            if (!isCurrent()) return;
            onAppliedToOpen(filename);
            setAiOpen(false);
            setAiState("loading");
            setAiPreviewTitle("");
            setAiError("");
        } catch {
            toast.error(t("recordingDetail.ai.writebackFailed"));
        } finally {
            if (isCurrent()) setAiApplying(false);
        }
    }

    function close() {
        aiRequestIdRef.current += 1;
        setAiOpen(false);
        setAiApplying(false);
    }

    function press() {
        const step = aiRenameButtonStep({ applying: aiApplying, open: aiOpen });
        if (step === "close") close();
        if (step === "generate") void preview();
    }

    return {
        /** What the preview and its button need. */
        panel: {
            open: aiOpen,
            state: aiState,
            suggestion: aiPreviewTitle,
            failure: aiError,
            applying: aiApplying,
            unavailableReason: aiUnavailableReason,
            onPress: press,
            onApply: () => void apply(),
            onClose: close,
            onRegenerate: () => void preview(),
        },
        /** Another overlay takes over; a preview on its way still arrives. */
        hide: () => setAiOpen(false),
        /** As `hide`, and no longer shows as writing. */
        dismiss: () => {
            setAiOpen(false);
            setAiApplying(false);
        },
        /** Another recording was picked. */
        reset,
    };
}
