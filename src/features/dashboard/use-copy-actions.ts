"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { Translator } from "@/features/dashboard/translator";
import { useRecordingChange } from "@/features/dashboard/use-recording-change";
import { writeBrowserClipboardText } from "@/lib/platform/clipboard";
import type { Recording } from "@/types/recording";

export type DashboardCopyAction =
    | "local-transcript"
    | "source-transcript"
    | "source-report";

type CopyFeedback = {
    action: DashboardCopyAction;
    state: "ok" | "err";
} | null;

/** The copy buttons of the detail pane: one at a time, with a short outcome. */
export function useCopyActions({
    recording,
    initialRecordingId,
    localTranscriptText,
    sourceTranscriptText,
    sourceReportText,
    t,
}: {
    recording: Recording | null;
    initialRecordingId: string | null;
    localTranscriptText: string;
    sourceTranscriptText: string;
    sourceReportText: string;
    t: Translator;
}) {
    const [copyingAction, setCopyingAction] =
        useState<DashboardCopyAction | null>(null);
    const [copyFeedback, setCopyFeedback] = useState<CopyFeedback>(null);
    const copyFeedbackTimerRef = useRef<number | null>(null);

    const showCopyFeedback = useCallback(
        (action: DashboardCopyAction, state: "ok" | "err") => {
            if (copyFeedbackTimerRef.current) {
                window.clearTimeout(copyFeedbackTimerRef.current);
            }
            setCopyFeedback({ action, state });
            copyFeedbackTimerRef.current = window.setTimeout(() => {
                setCopyFeedback((current) =>
                    current?.action === action ? null : current,
                );
                copyFeedbackTimerRef.current = null;
            }, 1500);
        },
        [],
    );

    useRecordingChange(recording, initialRecordingId, () => {
        setCopyingAction(null);
        setCopyFeedback(null);
        if (copyFeedbackTimerRef.current) {
            window.clearTimeout(copyFeedbackTimerRef.current);
            copyFeedbackTimerRef.current = null;
        }
    });

    useEffect(() => {
        return () => {
            if (copyFeedbackTimerRef.current) {
                window.clearTimeout(copyFeedbackTimerRef.current);
            }
        };
    }, []);

    const copyLocalTranscript = useCallback(async () => {
        if (!localTranscriptText.trim()) {
            toast.error(t("transcription.noTranscript"));
            return;
        }

        setCopyingAction("local-transcript");
        try {
            await writeBrowserClipboardText(localTranscriptText);
            showCopyFeedback("local-transcript", "ok");
            toast.success(t("transcription.transcriptCopied"));
        } catch {
            showCopyFeedback("local-transcript", "err");
            toast.error(t("transcription.copyTranscriptFailed"));
        } finally {
            setCopyingAction(null);
        }
    }, [localTranscriptText, showCopyFeedback, t]);

    const copySourceMaterial = useCallback(
        async (kind: "source-transcript" | "source-report") => {
            const copyText =
                kind === "source-transcript"
                    ? sourceTranscriptText
                    : sourceReportText;

            if (!copyText.trim()) {
                toast.error(
                    kind === "source-transcript"
                        ? t("sourceReport.missingSourceTranscript")
                        : t("sourceReport.missingSourceReport"),
                );
                return;
            }

            setCopyingAction(kind);
            try {
                await writeBrowserClipboardText(copyText);
                showCopyFeedback(kind, "ok");
                toast.success(
                    kind === "source-transcript"
                        ? t("sourceReport.sourceTranscriptCopied")
                        : t("sourceReport.sourceReportCopied"),
                );
            } catch {
                showCopyFeedback(kind, "err");
                toast.error(t("sourceReport.copyFailed"));
            } finally {
                setCopyingAction(null);
            }
        },
        [showCopyFeedback, sourceReportText, sourceTranscriptText, t],
    );

    const copyFeedbackFor = (action: DashboardCopyAction) =>
        copyFeedback?.action === action ? copyFeedback.state : null;

    return {
        copyFeedbackFor,
        copyingAction,
        copyLocalTranscript,
        copySourceMaterial,
    };
}
