"use client";

import { CircleAlert, Globe, MessageSquareText } from "lucide-react";
import type { ReactNode } from "react";
import { CopyButton } from "@/components/business/copy-button";
import { RetranscribeBanner } from "@/components/business/retranscribe-banner";
import { speakerToneAt } from "@/components/business/speaker-avatar";
import {
    TranscriptSkeleton,
    TranscriptTurn,
} from "@/components/business/transcript-turn";
import { useLanguage } from "@/components/language-provider";
import { Badge } from "@/components/ui/badge";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Panel, PanelHeader, PanelScroll } from "@/components/ui/panel";
import {
    type SegmentedTabItem,
    SegmentedTabs,
} from "@/components/ui/segmented-tabs";
import { isRetxActive } from "@/features/dashboard/retranscription-state";
import {
    SpeakerLabelEditor,
    type SpeakerLabelEditorProps,
} from "@/features/recordings/components/speaker-label-editor";
import { translate, type UiLanguage } from "@/lib/i18n";
import type { Recording } from "@/types/recording";

export type TranscriptionPanelTab = "transcript" | "speakers" | "source";

export type TranscriptionPanelTurn = {
    id?: string | number;
    text: string;
    speakerName?: string | null;
    startMs?: number | null;
    endMs?: number | null;
};

export type TranscriptionPanelLocalCopyState =
    | "ready"
    | "missing"
    | "loading"
    | "error";

export type TranscriptionPanelLocalCopyFeedback = "ok" | "err" | null;

export type TranscriptionPanelRetranscriptionState =
    | "idle"
    | "queued"
    | "running"
    | "failed"
    | "completed"
    | "unavailable";

type TranscriptionPanelAction = () => void | Promise<void>;

export type TranscriptionPanelRetranscription = {
    state: TranscriptionPanelRetranscriptionState;
    title: ReactNode;
    description: ReactNode;
    disabled?: boolean;
    disabledReason?: string;
    refreshedLabel?: ReactNode;
    onRequest: TranscriptionPanelAction;
    onRetry: TranscriptionPanelAction;
    onDismiss: () => void;
};

export type TranscriptionPanelProps = {
    recording: Pick<Recording, "audioUrl" | "id"> | null;
    activeTab: TranscriptionPanelTab;
    onActiveTabChange: (tab: TranscriptionPanelTab) => void;
    disabledTabs?: readonly TranscriptionPanelTab[];
    /** False when the saved transcript comes from an engine without speaker diarization. */
    supportsSpeakers?: boolean;
    turns: readonly TranscriptionPanelTurn[];
    isTranscriptLoading: boolean;
    transcriptError?: string | null;
    onRetryTranscript: TranscriptionPanelAction;
    transcriptLanguage?: string | null;
    localCopyState: TranscriptionPanelLocalCopyState;
    isCopyingLocal?: boolean;
    localCopyFeedback: TranscriptionPanelLocalCopyFeedback;
    onCopyLocal: TranscriptionPanelAction;
    retranscription: TranscriptionPanelRetranscription;
    onSpeakersChanged?: SpeakerLabelEditorProps["onSpeakersChanged"];
    sourceActions: ReactNode;
    sourcePane: ReactNode;
};

function formatTimestamp(valueMs: number | null | undefined) {
    if (valueMs == null || !Number.isFinite(valueMs)) {
        return null;
    }

    const totalSeconds = Math.max(0, Math.floor(valueMs / 1000));
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    const timestamp =
        hours > 0
            ? `${hours}:${minutes.toString().padStart(2, "0")}:${seconds
                  .toString()
                  .padStart(2, "0")}`
            : `${minutes}:${seconds.toString().padStart(2, "0")}`;
    const parts = timestamp.split(":");

    return parts.length === 2
        ? `${parts[0].padStart(2, "0")}:${parts[1]}`
        : timestamp;
}

function formatTurnTimestamp(
    startMs: number | null | undefined,
    endMs: number | null | undefined,
) {
    const start = formatTimestamp(startMs);
    const end = formatTimestamp(endMs);
    if (start && end && start !== end) {
        return `${start} – ${end}`;
    }
    return start ?? end;
}

function transcriptLanguageLabel(
    detectedLanguage: string | null | undefined,
    language: UiLanguage,
) {
    const normalized = detectedLanguage?.trim().toLowerCase();
    if (!normalized) {
        return translate(language, "transcriptionPanel.autoDetect");
    }
    if (normalized === "zh" || normalized.startsWith("zh-")) {
        return translate(language, "transcriptionPanel.chineseAuto");
    }
    if (normalized === "en" || normalized.startsWith("en-")) {
        return translate(language, "transcriptionPanel.englishAuto");
    }
    return translate(language, "transcriptionPanel.detectedAuto", {
        language: detectedLanguage ?? "",
    });
}

export function TranscriptionPanel({
    recording,
    activeTab,
    onActiveTabChange,
    disabledTabs = [],
    supportsSpeakers = true,
    turns,
    isTranscriptLoading,
    transcriptError,
    onRetryTranscript,
    transcriptLanguage,
    localCopyState,
    isCopyingLocal = false,
    localCopyFeedback,
    onCopyLocal,
    retranscription,
    onSpeakersChanged,
    sourceActions,
    sourcePane,
}: TranscriptionPanelProps) {
    const { language, t } = useLanguage();
    const localCopyDisabled = isCopyingLocal || localCopyState !== "ready";
    const retranscriptionDisabled =
        Boolean(retranscription.disabled) || !recording || !recording.audioUrl;
    const transcriptState = isTranscriptLoading
        ? "loading"
        : transcriptError && turns.length === 0
          ? "error"
          : turns.length
            ? "ready"
            : "empty";
    const effectiveTab: TranscriptionPanelTab =
        !supportsSpeakers && activeTab === "speakers"
            ? "transcript"
            : activeTab;
    const tabs: SegmentedTabItem<TranscriptionPanelTab>[] = [
        {
            value: "transcript",
            label: t("transcriptionPanel.tabs.transcript"),
            disabled: disabledTabs.includes("transcript"),
        },
        ...(supportsSpeakers
            ? [
                  {
                      value: "speakers" as const,
                      label: t("transcriptionPanel.tabs.speakers"),
                      disabled: disabledTabs.includes("speakers"),
                  },
              ]
            : []),
        {
            value: "source",
            label: t("transcriptionPanel.tabs.source"),
            tabKey: "source-report",
            disabled: disabledTabs.includes("source"),
        },
    ];

    const speakerNames = turns.map(
        (turn, index) =>
            turn.speakerName ||
            t("transcriptionPanel.fallbackSpeaker", { index: index + 1 }),
    );
    const speakerOrder = [...new Set(speakerNames)];
    const bannerState =
        retranscription.state === "idle" ||
        retranscription.state === "unavailable"
            ? null
            : retranscription.state;

    const emptyDescriptionKey = isRetxActive(retranscription.state)
        ? "transcriptionPanel.transcriptEmptyDescription"
        : retranscriptionDisabled || retranscription.state === "unavailable"
          ? "transcriptionPanel.transcriptUnavailableDescription"
          : "transcriptionPanel.transcriptIdleDescription";

    return (
        <Panel
            aria-label={t("transcriptionPanel.regionLabel")}
            className="flex-1"
            data-panel="dashboard-transcript-shell"
        >
            <PanelHeader
                className="flex flex-wrap items-center gap-x-3 gap-y-1.5"
                data-part="dashboard-transcript-header"
            >
                <SegmentedTabs
                    aria-label={t("transcriptionPanel.tabsLabel")}
                    data-control="segmented-tabs"
                    getItemProps={(item) => ({
                        id: `dashboard-transcription-tab-${item.value}`,
                        "aria-controls": `dashboard-transcription-pane-${item.value}`,
                    })}
                    items={tabs}
                    onValueChange={onActiveTabChange}
                    value={effectiveTab}
                />
                <div
                    className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-2"
                    data-part="dashboard-transcript-actions"
                >
                    {transcriptLanguage ? (
                        <Badge
                            data-part="dashboard-transcript-language"
                            size="lg"
                            tone="info"
                        >
                            <Globe aria-hidden="true" />
                            {transcriptLanguageLabel(
                                transcriptLanguage,
                                language,
                            )}
                        </Badge>
                    ) : null}
                    {effectiveTab === "transcript" &&
                    retranscription.state === "unavailable" ? (
                        <Badge data-part="dashboard-retranscription-disabled-hint">
                            {retranscription.disabledReason ??
                                t("recordingDetail.retx.unavailable")}
                        </Badge>
                    ) : null}
                    <CopyButton
                        aria-label={t("transcription.copyTranscript")}
                        busy={isCopyingLocal}
                        data-control="copy-local-transcript"
                        data-state={localCopyState}
                        disabled={localCopyDisabled}
                        failedLabel={t("common.copyFailedShort")}
                        feedback={localCopyFeedback}
                        hidden={effectiveTab !== "transcript"}
                        onClick={() => void onCopyLocal()}
                        successLabel={t("common.copied")}
                    >
                        {t("transcription.copyTranscript")}
                    </CopyButton>
                    {sourceActions}
                    <Button
                        data-control="retranscribe-recording"
                        data-retx-state={retranscription.state}
                        disabled={retranscriptionDisabled}
                        onClick={() => void retranscription.onRequest()}
                        size="sm"
                        status={
                            isRetxActive(retranscription.state)
                                ? "loading"
                                : "idle"
                        }
                        title={
                            retranscription.state === "unavailable"
                                ? (retranscription.disabledReason ??
                                  t("recordingDetail.retx.unavailable"))
                                : undefined
                        }
                        type="button"
                        variant="ghost"
                    >
                        {t("recordingDetail.retx.idleTitle")}
                    </Button>
                </div>
            </PanelHeader>
            <PanelScroll data-part="dashboard-transcript-body">
                {bannerState ? (
                    <RetranscribeBanner
                        description={retranscription.description}
                        dismissLabel={t("transcriptionPanel.collapse")}
                        onDismiss={retranscription.onDismiss}
                        onRetry={() => void retranscription.onRetry()}
                        retryLabel={t("transcriptionPanel.retryTranscription")}
                        state={bannerState}
                        title={retranscription.title}
                    />
                ) : null}
                {bannerState === "completed" &&
                retranscription.refreshedLabel ? (
                    <Badge
                        aria-live="polite"
                        className="mx-5 mt-4"
                        data-part="dashboard-retranscription-refresh-marker"
                        role="status"
                        tone="ok"
                    >
                        {retranscription.refreshedLabel}
                    </Badge>
                ) : null}
                <section
                    aria-busy={isTranscriptLoading}
                    aria-labelledby="dashboard-transcription-tab-transcript"
                    className="px-5 pt-4 pb-5.5 [&[hidden]]:hidden"
                    data-panel="dashboard-transcript-pane"
                    data-state={transcriptState}
                    data-tab-pane="transcript"
                    hidden={effectiveTab !== "transcript"}
                    id="dashboard-transcription-pane-transcript"
                    role="tabpanel"
                >
                    {transcriptError ? (
                        <Banner
                            actions={
                                <Button
                                    onClick={() => void onRetryTranscript()}
                                    size="sm"
                                    type="button"
                                    variant="ghost"
                                >
                                    {t("transcriptionPanel.retry")}
                                </Button>
                            }
                            className="mb-3"
                            data-panel="dashboard-transcript-error"
                            description={transcriptError}
                            icon={<CircleAlert />}
                            role="alert"
                            title={t("transcriptionPanel.transcriptErrorTitle")}
                            tone="err"
                        />
                    ) : null}
                    {isTranscriptLoading ? (
                        <TranscriptSkeleton
                            label={t("transcriptionPanel.transcriptLoading")}
                        />
                    ) : turns.length ? (
                        <ol className="m-0 list-none p-0">
                            {turns.map((turn, index) => {
                                const speaker = speakerNames[index] ?? "";
                                return (
                                    <TranscriptTurn
                                        key={
                                            turn.id ??
                                            `${recording?.id ?? "recording"}:${index}`
                                        }
                                        speaker={speaker}
                                        text={turn.text}
                                        timeLabel={formatTurnTimestamp(
                                            turn.startMs,
                                            turn.endMs,
                                        )}
                                        tone={speakerToneAt(
                                            speakerOrder.indexOf(speaker),
                                        )}
                                    />
                                );
                            })}
                        </ol>
                    ) : transcriptError ? null : (
                        <EmptyState
                            data-panel="dashboard-transcript-empty"
                            description={t(emptyDescriptionKey)}
                            icon={<MessageSquareText />}
                            title={t("transcriptionPanel.transcriptEmptyTitle")}
                        />
                    )}
                </section>
                <section
                    aria-labelledby="dashboard-transcription-tab-source"
                    className="[&[hidden]]:hidden"
                    data-tab-pane="source"
                    hidden={effectiveTab !== "source"}
                    id="dashboard-transcription-pane-source"
                    role="tabpanel"
                >
                    {sourcePane}
                </section>
                {supportsSpeakers ? (
                    <section
                        aria-labelledby="dashboard-transcription-tab-speakers"
                        className="[&[hidden]]:hidden"
                        data-panel="dashboard-speakers-pane"
                        data-tab-pane="speakers"
                        hidden={effectiveTab !== "speakers"}
                        id="dashboard-transcription-pane-speakers"
                        role="tabpanel"
                    >
                        {effectiveTab !== "speakers" ? null : recording &&
                          turns.length ? (
                            <SpeakerLabelEditor
                                onSpeakersChanged={onSpeakersChanged}
                                recordingId={recording.id}
                                refreshKey={retranscription.state}
                            />
                        ) : (
                            <EmptyState
                                description={t(
                                    "transcriptionPanel.speakerEmptyDescription",
                                )}
                                icon={<MessageSquareText />}
                                title={t(
                                    "transcriptionPanel.speakerEmptyTitle",
                                )}
                            />
                        )}
                    </section>
                ) : null}
            </PanelScroll>
        </Panel>
    );
}
