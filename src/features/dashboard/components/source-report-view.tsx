"use client";

import { CircleAlert, FileText } from "lucide-react";
import { SourceMark } from "@/components/business/source-mark";
import {
    SourceReportActionButton,
    SourceReportActions,
    SourceReportEmpty,
    SourceReportMetaList,
    SourceReportMetaRow,
    SourceReportMetricCard,
    SourceReportMetricCards,
    SourceReportMissingNotice,
    SourceReportPane,
    SourceReportRepullError,
    SourceReportSection,
    SourceReportSkeleton,
    SourceReportState,
    SourceReportStatusBadge,
    type SourceReportSubState,
    SourceReportSummary,
    type SourceReportTone,
    SourceTranscriptList,
    SourceTranscriptRow,
} from "@/components/business/source-report";
import { useLanguage } from "@/components/language-provider";

type SourceStatus = { label: string; tone: SourceReportTone };

export type SourceReportViewProps = {
    durationLabel: string;
    hasAudio: boolean;
    hidden: boolean;
    language: string;
    onOpenSource: () => void;
    onRefresh: () => void;
    onRepull: () => void;
    onViewLog: () => void;
    openLabel: string;
    openAvailable: boolean;
    provider: { key: string; name: string; sentenceName: string };
    readable: string;
    recordedAt: string;
    repull: {
        available: boolean;
        disabled: boolean;
        failure: { message: string; reason: string | null } | null;
        loading: boolean;
    };
    segmentCount: number;
    segments: readonly {
        id: string;
        speaker: string;
        text: string;
        time: string;
    }[];
    state: "empty" | "error" | "loaded" | "loading";
    subState: SourceReportSubState;
    summaryAvailable: boolean;
    summaryLines: readonly string[];
    summaryStatus: SourceStatus;
    syncStatus: SourceStatus;
    title: string;
    transcriptAvailable: boolean;
    transcriptStatus: SourceStatus;
    updatedAt: string;
};

export function SourceReportView(props: SourceReportViewProps) {
    return (
        <SourceReportPane
            hidden={props.hidden}
            state={props.state}
            surface="dashboard"
        >
            <SourceReportState
                state={props.state}
                subState={props.state === "loaded" ? props.subState : undefined}
                surface="dashboard"
            >
                <SourceReportContent {...props} />
            </SourceReportState>
        </SourceReportPane>
    );
}

function SourceReportContent(props: SourceReportViewProps) {
    const { t } = useLanguage();
    const { provider, repull } = props;

    if (props.state === "loading") {
        return (
            <SourceReportSkeleton
                description={t("sourceReport.loadingFromSource", {
                    provider: provider.sentenceName,
                })}
                labels={{
                    "segment-count": t("sourceReport.segmentCount"),
                    source: t("recording.source"),
                    "summary-status": t("sourceReport.summaryStatus"),
                    "transcript-status": t("sourceReport.transcriptStatus"),
                }}
                title={t("sourceReport.sourceTranscript")}
            />
        );
    }

    if (props.state === "error") {
        return (
            <SourceReportEmpty
                actions={
                    <>
                        <SourceReportActionButton
                            onClick={props.onRefresh}
                            testId="source-report-refresh"
                            variant="primary"
                        >
                            {t("common.retry")}
                        </SourceReportActionButton>
                        <SourceReportActionButton
                            onClick={props.onViewLog}
                            testId="source-report-activity-log"
                        >
                            {t("sourceReport.viewSyncLog")}
                        </SourceReportActionButton>
                    </>
                }
                description={t("sourceReport.errorDescription", {
                    provider: provider.sentenceName,
                })}
                icon={<CircleAlert />}
                title={t("sourceReport.errorTitle")}
                tone="danger"
            />
        );
    }

    if (props.state === "empty") {
        return (
            <SourceReportEmpty
                actions={
                    <SourceReportActionButton
                        onClick={props.onRefresh}
                        testId="source-report-refresh"
                    >
                        {t("sourceReport.refresh")}
                    </SourceReportActionButton>
                }
                description={t("sourceReport.noLinkedSourceDescription")}
                icon={<FileText />}
                title={t("sourceReport.noLinkedSourceTitle")}
            />
        );
    }

    return (
        <>
            {props.hasAudio ? null : (
                <SourceReportStatusBadge tone="warn">
                    {t("sourceReport.sourceOnlyNoAudio")}
                </SourceReportStatusBadge>
            )}
            <SourceReportMetricCards>
                <SourceReportMetricCard
                    label={t("recording.source")}
                    metric="source"
                >
                    <SourceMark
                        label={provider.name}
                        provider={provider.key}
                        size="chip"
                    />
                    {provider.name}
                </SourceReportMetricCard>
                <SourceReportMetricCard
                    label={t("sourceReport.transcriptStatus")}
                    metric="transcript-status"
                >
                    <SourceReportStatusBadge tone={props.transcriptStatus.tone}>
                        {props.transcriptStatus.label}
                    </SourceReportStatusBadge>
                </SourceReportMetricCard>
                <SourceReportMetricCard
                    label={t("sourceReport.summaryStatus")}
                    metric="summary-status"
                >
                    <SourceReportStatusBadge tone={props.summaryStatus.tone}>
                        {props.summaryStatus.label}
                    </SourceReportStatusBadge>
                </SourceReportMetricCard>
                <SourceReportMetricCard
                    label={t("sourceReport.segmentCount")}
                    metric="segment-count"
                    number
                >
                    {props.segmentCount}
                </SourceReportMetricCard>
            </SourceReportMetricCards>

            <SourceReportSection
                description={t("sourceReport.segmentDuration", {
                    count: props.segmentCount,
                    duration: props.durationLabel,
                })}
                noticeAfter={
                    props.transcriptAvailable ? null : (
                        <SourceReportMissingNotice state="transcript-missing">
                            {t("sourceReport.transcriptMissing")}
                        </SourceReportMissingNotice>
                    )
                }
                section="transcript"
                title={t("sourceReport.sourceTranscript")}
            >
                <SourceTranscriptList hidden={!props.transcriptAvailable}>
                    {props.segments.map((segment) => (
                        <SourceTranscriptRow
                            key={segment.id}
                            speaker={segment.speaker}
                            time={segment.time}
                        >
                            {segment.text}
                        </SourceTranscriptRow>
                    ))}
                </SourceTranscriptList>
            </SourceReportSection>

            {props.summaryLines.length > 0 ? (
                <SourceReportSection
                    description={t("sourceReport.readOnlySummary", {
                        provider: provider.name,
                    })}
                    section="summary"
                    title={t("sourceReport.officialReport")}
                >
                    <SourceReportSummary lines={props.summaryLines} />
                </SourceReportSection>
            ) : null}

            <SourceReportSection
                description={t("sourceReport.publicMetadata", {
                    provider: provider.name,
                })}
                noticeBefore={
                    props.summaryAvailable ? null : (
                        <SourceReportMissingNotice state="summary-missing">
                            {t("sourceReport.summaryMissing")}
                        </SourceReportMissingNotice>
                    )
                }
                section="metadata"
                title={t("sourceReport.sourceInformation")}
            >
                <SourceReportMetaList subState={props.subState}>
                    <SourceReportMetaRow label={t("recording.source")}>
                        {provider.name}
                    </SourceReportMetaRow>
                    <SourceReportMetaRow label={t("sourceReport.status")}>
                        <SourceReportStatusBadge tone={props.syncStatus.tone}>
                            {props.syncStatus.label}
                        </SourceReportStatusBadge>
                    </SourceReportMetaRow>
                    <SourceReportMetaRow
                        label={t("sourceReport.recordedAt")}
                        valueFormat="mono"
                    >
                        {props.recordedAt}
                    </SourceReportMetaRow>
                    <SourceReportMetaRow
                        label={t("sourceReport.updatedAt")}
                        valueFormat="mono"
                    >
                        {props.updatedAt}
                    </SourceReportMetaRow>
                    <SourceReportMetaRow
                        label={t("sourceReport.readableContent")}
                    >
                        {props.readable}
                    </SourceReportMetaRow>
                    <SourceReportMetaRow label={t("sourceReport.sourceTitle")}>
                        {props.title}
                    </SourceReportMetaRow>
                    <SourceReportMetaRow label={t("sourceReport.language")}>
                        {props.language}
                    </SourceReportMetaRow>
                    <SourceReportMetaRow
                        label={t("sourceReport.duration")}
                        valueFormat="mono"
                    >
                        {props.durationLabel}
                    </SourceReportMetaRow>
                </SourceReportMetaList>
                <SourceReportActions>
                    <SourceReportActionButton
                        disabled={!props.openAvailable}
                        onClick={props.onOpenSource}
                        testId="source-report-open-source"
                        title={
                            props.openAvailable
                                ? undefined
                                : t("sourceReport.openSourceUnavailable")
                        }
                    >
                        {props.openLabel}
                    </SourceReportActionButton>
                    <SourceReportActionButton
                        disabled={repull.disabled}
                        onClick={props.onRepull}
                        status={repull.loading ? "loading" : "idle"}
                        testId="source-report-repull"
                        title={
                            repull.available
                                ? undefined
                                : t("sourceReport.repullUnavailable")
                        }
                    >
                        {t(
                            repull.loading
                                ? "sourceReport.repullingSource"
                                : "sourceReport.repullSource",
                        )}
                    </SourceReportActionButton>
                    <SourceReportActionButton
                        onClick={props.onRefresh}
                        testId="source-report-refresh"
                    >
                        {t("sourceReport.refresh")}
                    </SourceReportActionButton>
                    {repull.failure ? (
                        <SourceReportRepullError reason={repull.failure.reason}>
                            {repull.failure.message}
                        </SourceReportRepullError>
                    ) : null}
                </SourceReportActions>
            </SourceReportSection>
        </>
    );
}
