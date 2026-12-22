"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useLanguage } from "@/components/language-provider";
import {
    createSourceRepullController,
    type SourceRepullUiState,
    sourceRepullFailureMessageKey,
} from "./source-repull-controller";

export {
    type SourceRepullSnapshot,
    type SourceRepullUiState,
    sourceRepullFailureMessageKey,
} from "./source-repull-controller";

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
    const translateRef = useRef(t);
    recordingIdRef.current = recordingId;
    onReportRef.current = onReport;
    translateRef.current = t;

    const [controller] = useState(() =>
        createSourceRepullController<TReport>({
            fetchImpl: (input, init) => fetch(input, init),
            getRecordingId: () => recordingIdRef.current,
            onReport: (report) => onReportRef.current(report),
            onStateChange: (nextState, reason) => {
                setState(nextState);
                setFailureReason(reason);
            },
            onSuccess: () => {
                toast.success(
                    translateRef.current("sourceReport.repullComplete"),
                );
            },
            onFailure: (reason) => {
                toast.error(
                    translateRef.current(sourceRepullFailureMessageKey(reason)),
                );
            },
        }),
    );

    useEffect(() => {
        void recordingId;
        setState("idle");
        setFailureReason(null);
    }, [recordingId]);

    return {
        state,
        failureReason,
        failureMessage:
            state === "error"
                ? t(sourceRepullFailureMessageKey(failureReason))
                : null,
        run: controller.run,
        resume: controller.resume,
    };
}
