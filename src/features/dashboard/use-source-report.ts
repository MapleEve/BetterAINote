"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
    buildSourceReportView,
    type SourceReportData,
    type SourceReportSnapshot,
} from "@/features/dashboard/source-report-data";
import type { Translator } from "@/features/dashboard/translator";
import { useRecordingChange } from "@/features/dashboard/use-recording-change";
import { useSourceRepull } from "@/features/source-report/use-source-repull";
import type { UiLanguage } from "@/lib/i18n";
import {
    refreshBrowserRoute,
    type useBrowserRouteController,
} from "@/lib/platform/browser-router";
import type { Recording } from "@/types/recording";

/**
 * What the source of the open recording says about it. It is read when the
 * source tab shows, and again after a re-pull; answers for another recording
 * or an older request are dropped.
 */
export function useSourceReport({
    recording,
    initialRecordingId,
    active,
    syncBusy,
    router,
    language,
    t,
}: {
    recording: Recording | null;
    initialRecordingId: string | null;
    /** Whether the source tab is shown. */
    active: boolean;
    syncBusy: boolean;
    router: ReturnType<typeof useBrowserRouteController>;
    language: UiLanguage;
    t: Translator;
}) {
    const selectedRecordingId = recording?.id ?? null;
    const selectedRecordingHasSource = Boolean(recording?.sourceProvider);
    const [sourceReport, setSourceReport] = useState<SourceReportSnapshot>({
        recordingId: initialRecordingId,
        state: "idle",
        data: null,
        error: "",
    });
    const sourceReportRequestRef = useRef<{
        controller: AbortController;
        id: number;
        recordingId: string;
    } | null>(null);
    const sourceReportRequestIdRef = useRef(0);

    const abandonRequest = () => {
        sourceReportRequestRef.current?.controller.abort();
        sourceReportRequestRef.current = null;
        sourceReportRequestIdRef.current += 1;
    };
    const reset = (recordingId: string | null) => {
        abandonRequest();
        setSourceReport({
            recordingId,
            state: "idle",
            data: null,
            error: "",
        });
    };
    // Before the load below, so that it starts from the reset.
    const selectedRecordingIdRef = useRecordingChange(
        recording,
        initialRecordingId,
        (next) => reset(next.id),
        () => reset(null),
    );

    const handleRepulledSourceReport = useCallback(
        (report: SourceReportData) => {
            setSourceReport({
                recordingId: selectedRecordingIdRef.current,
                state: "loaded",
                data: report,
                error: "",
            });
            refreshBrowserRoute(router);
        },
        [router, selectedRecordingIdRef],
    );
    const {
        state: sourceRepullState,
        failureReason: sourceRepullFailureReason,
        failureMessage: sourceRepullFailureMessage,
        run: runSourceRepull,
        resume: resumeSourceRepull,
    } = useSourceRepull<SourceReportData>({
        recordingId: selectedRecordingHasSource ? selectedRecordingId : null,
        onReport: handleRepulledSourceReport,
    });

    const loadSourceReport = useCallback(async () => {
        if (!selectedRecordingId || !selectedRecordingHasSource) {
            setSourceReport({
                recordingId: selectedRecordingId,
                state: "idle",
                data: null,
                error: "",
            });
            return;
        }

        sourceReportRequestRef.current?.controller.abort();
        const requestId = sourceReportRequestIdRef.current + 1;
        sourceReportRequestIdRef.current = requestId;
        const controller = new AbortController();
        sourceReportRequestRef.current = {
            controller,
            id: requestId,
            recordingId: selectedRecordingId,
        };

        setSourceReport({
            recordingId: selectedRecordingId,
            state: "loading",
            data: null,
            error: "",
        });

        try {
            const response = await fetch(
                `/api/recordings/${selectedRecordingId}/source-report`,
                { cache: "no-store", signal: controller.signal },
            );
            const payload = (await response.json().catch(() => ({}))) as
                | (SourceReportData & { error?: string })
                | { error?: string };

            if (
                controller.signal.aborted ||
                sourceReportRequestRef.current?.id !== requestId ||
                selectedRecordingIdRef.current !== selectedRecordingId
            ) {
                return;
            }

            if (!response.ok) {
                setSourceReport({
                    recordingId: selectedRecordingId,
                    state: "error",
                    data: null,
                    error: payload.error ?? t("sourceReport.failedFetch"),
                });
                return;
            }

            const report = payload as SourceReportData;
            setSourceReport({
                recordingId: selectedRecordingId,
                state: "loaded",
                data: report,
                error: "",
            });
            resumeSourceRepull(report.repull);
        } catch (error) {
            if (
                controller.signal.aborted ||
                sourceReportRequestRef.current?.id !== requestId ||
                selectedRecordingIdRef.current !== selectedRecordingId
            ) {
                return;
            }

            if (error instanceof DOMException && error.name === "AbortError") {
                return;
            }

            setSourceReport({
                recordingId: selectedRecordingId,
                state: "error",
                data: null,
                error: t("sourceReport.failedFetch"),
            });
        } finally {
            if (sourceReportRequestRef.current?.id === requestId) {
                sourceReportRequestRef.current = null;
            }
        }
    }, [
        resumeSourceRepull,
        selectedRecordingHasSource,
        selectedRecordingId,
        selectedRecordingIdRef,
        t,
    ]);

    useEffect(() => {
        if (
            !active ||
            !selectedRecordingId ||
            !selectedRecordingHasSource ||
            (sourceReport.recordingId === selectedRecordingId &&
                sourceReport.state !== "idle")
        ) {
            return;
        }

        void loadSourceReport();
    }, [
        active,
        loadSourceReport,
        selectedRecordingId,
        selectedRecordingHasSource,
        sourceReport.recordingId,
        sourceReport.state,
    ]);

    const view = buildSourceReportView({
        state:
            sourceReport.recordingId === selectedRecordingId
                ? sourceReport.state
                : "idle",
        data:
            sourceReport.recordingId === selectedRecordingId
                ? sourceReport.data
                : null,
        recording,
        language,
        t,
    });
    const repullDisabled =
        sourceRepullState === "loading" || syncBusy || !view.repullAvailable;

    const openSource = useCallback(() => {
        if (!view.openUrl) {
            toast.error(t("sourceReport.openSourceUnavailable"));
            return;
        }

        window.open(view.openUrl, "_blank", "noopener,noreferrer");
    }, [view.openUrl, t]);

    const repull = useCallback(async () => {
        if (!selectedRecordingId || repullDisabled) {
            if (!view.repullAvailable) {
                toast.error(t("sourceReport.repullUnavailable"));
            }
            return;
        }

        await runSourceRepull();
    }, [
        runSourceRepull,
        selectedRecordingId,
        view.repullAvailable,
        repullDisabled,
        t,
    ]);

    return {
        view,
        load: loadSourceReport,
        openSource,
        repull,
        repullState: {
            disabled: repullDisabled,
            loading: sourceRepullState === "loading",
            failure: sourceRepullFailureMessage
                ? {
                      message: sourceRepullFailureMessage,
                      reason: sourceRepullFailureReason,
                  }
                : null,
        },
    };
}
