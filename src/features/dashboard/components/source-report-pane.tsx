"use client";

import { CopyButton } from "@/components/business/copy-button";
import { useLanguage } from "@/components/language-provider";
import { SourceReportView } from "@/features/dashboard/components/source-report-view";
import type { SourceReportViewModel } from "@/features/dashboard/source-report-data";
import type { DashboardCopyAction } from "@/features/dashboard/use-copy-actions";
import { formatRecordingDuration } from "@/lib/format-date";
import type { Recording } from "@/types/recording";

/** The copy buttons of the detail pane: one at a time, with their outcome. */
export type CopyActions = {
    copyingAction: DashboardCopyAction | null;
    copyFeedbackFor: (action: DashboardCopyAction) => "ok" | "err" | null;
    copyLocalTranscript: () => Promise<void>;
    copySourceMaterial: (
        kind: "source-transcript" | "source-report",
    ) => Promise<void>;
};

/** The report of the open recording's source and what may be done with it. */
export type SourceReport = {
    view: SourceReportViewModel;
    load: () => Promise<void>;
    openSource: () => void;
    repull: () => Promise<void>;
    repullState: {
        disabled: boolean;
        loading: boolean;
        failure: { message: string; reason: string | null } | null;
    };
};

/** The two copy buttons of the source tab. */
export function SourceCopyActions({
    copy,
    view,
}: {
    copy: CopyActions;
    view: SourceReportViewModel;
}) {
    const { t } = useLanguage();
    return (
        <>
            <CopyButton
                busy={copy.copyingAction === "source-transcript"}
                data-testid="source-report-copy-source-transcript"
                disabled={
                    copy.copyingAction === "source-transcript" ||
                    view.transcriptCopyState !== "ready"
                }
                failedLabel={t("common.copyFailedShort")}
                feedback={copy.copyFeedbackFor("source-transcript")}
                onClick={() =>
                    void copy.copySourceMaterial("source-transcript")
                }
                successLabel={t("common.copied")}
            >
                {t("sourceReport.copySourceTranscript")}
            </CopyButton>
            <CopyButton
                busy={copy.copyingAction === "source-report"}
                data-testid="source-report-copy-source-report"
                disabled={
                    copy.copyingAction === "source-report" ||
                    view.copyState !== "ready"
                }
                failedLabel={t("common.copyFailedShort")}
                feedback={copy.copyFeedbackFor("source-report")}
                onClick={() => void copy.copySourceMaterial("source-report")}
                successLabel={t("common.copied")}
            >
                {t("sourceReport.copySourceReport")}
            </CopyButton>
        </>
    );
}

export type SourceReportPaneProps = {
    recording: Recording;
    hidden: boolean;
    report: SourceReport;
    onViewLog: () => void;
};

/** What the source says about the open recording. */
export function SourceReportPane({
    recording,
    hidden,
    report: { view, load, openSource, repull, repullState },
    onViewLog,
}: SourceReportPaneProps) {
    return (
        <SourceReportView
            durationLabel={formatRecordingDuration(recording.duration)}
            hasAudio={recording.hasAudio}
            hidden={hidden}
            language={view.metadata.language}
            onOpenSource={openSource}
            onRefresh={() => void load()}
            onRepull={() => void repull()}
            onViewLog={onViewLog}
            openAvailable={Boolean(view.openUrl)}
            openLabel={view.openLabel}
            provider={view.provider}
            readable={view.metadata.readable}
            recordedAt={view.metadata.recordedAt}
            repull={{ available: view.repullAvailable, ...repullState }}
            segmentCount={view.segmentCount}
            segments={view.segments}
            state={view.state}
            subState={view.subState}
            summaryAvailable={view.summaryAvailable}
            summaryLines={view.summaryLines}
            summaryStatus={view.summaryStatus}
            syncStatus={view.syncStatus}
            title={view.metadata.title}
            transcriptAvailable={view.transcriptAvailable}
            transcriptStatus={view.transcriptStatus}
            updatedAt={view.metadata.updatedAt}
        />
    );
}
