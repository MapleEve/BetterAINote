"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useLanguage } from "@/components/language-provider";

export type SourceRepullUiState = "idle" | "loading" | "success" | "error";

export interface SourceRepullSnapshot {
    state: "idle" | "running" | "succeeded" | "failed";
    reason?: string | null;
}

type SourceRepullFailureMessageKey =
    | "sourceReport.repullConnectionUnavailable"
    | "sourceReport.repullRecordingMissing"
    | "sourceReport.repullUnavailable"
    | "sourceReport.repullFailed";

export function sourceRepullFailureMessageKey(
    reason: string | null | undefined,
): SourceRepullFailureMessageKey {
    switch (reason) {
        case "source-connection-unavailable":
            return "sourceReport.repullConnectionUnavailable";
        case "source-recording-not-found":
            return "sourceReport.repullRecordingMissing";
        case "source-repull-unavailable":
            return "sourceReport.repullUnavailable";
        default:
            return "sourceReport.repullFailed";
    }
}

/**
 * Drives the recording-scoped "re-pull source" action. The server joins
 * duplicate requests for the same recording, so resuming a run that is still
 * in flight after a reload is just another POST.
 */
export function useSourceRepull<TReport>({
    recordingId,
    onReport,
}: {
    recordingId: string | null;
    onReport: (report: TReport) => void;
}) {
    const { t } = useLanguage();
    const [state, setState] = useState<SourceRepullUiState>("idle");
    const [failureReason, setFailureReason] = useState<string | null>(null);
    const recordingIdRef = useRef(recordingId);
    const onReportRef = useRef(onReport);
    recordingIdRef.current = recordingId;
    onReportRef.current = onReport;

    useEffect(() => {
        void recordingId;
        setState("idle");
        setFailureReason(null);
    }, [recordingId]);

    const run = useCallback(async () => {
        const targetRecordingId = recordingIdRef.current;
        if (!targetRecordingId) {
            return;
        }

        const fail = (reason: string | null) => {
            setState("error");
            setFailureReason(reason);
            toast.error(t(sourceRepullFailureMessageKey(reason)));
        };

        setState("loading");
        setFailureReason(null);
        try {
            const response = await fetch(
                `/api/recordings/${targetRecordingId}/source-report`,
                { method: "POST", cache: "no-store" },
            );
            const payload = await response.json().catch(() => null);
            if (recordingIdRef.current !== targetRecordingId) {
                return;
            }

            if (!response.ok || !payload) {
                fail(payload?.repull?.reason ?? null);
                return;
            }

            onReportRef.current(payload as TReport);
            setState("success");
            toast.success(t("sourceReport.repullComplete"));
        } catch {
            if (recordingIdRef.current === targetRecordingId) {
                fail(null);
            }
        }
    }, [t]);

    const resume = useCallback(
        (snapshot: SourceRepullSnapshot | null | undefined) => {
            if (snapshot?.state === "running") {
                void run();
            } else if (snapshot?.state === "failed") {
                setState("error");
                setFailureReason(snapshot.reason ?? null);
            }
        },
        [run],
    );

    return {
        state,
        failureReason,
        failureMessage:
            state === "error"
                ? t(sourceRepullFailureMessageKey(failureReason))
                : null,
        run,
        resume,
    };
}
