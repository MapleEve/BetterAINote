"use client";

import { Music } from "lucide-react";
import type { ComponentProps, Ref } from "react";
import { useLanguage } from "@/components/language-provider";
import { EmptyState } from "@/components/ui/empty-state";
import { DetailSheet } from "@/components/ui/panel";
import { Scrim } from "@/components/ui/scrim";
import {
    RecordingDetailHeader,
    type RecordingDetailHeaderProps,
} from "@/features/dashboard/components/recording-detail-header";
import {
    type CopyActions,
    SourceCopyActions,
    SourceReportPane,
    type SourceReportPaneProps,
} from "@/features/dashboard/components/source-report-pane";
import { TranscriptionPanel } from "@/features/dashboard/components/transcription-panel";
import { isRetxActive } from "@/features/dashboard/retranscription-state";
import { RecordingPlayer } from "@/features/recordings/components/recording-player";
import { RecordingTagManager } from "@/features/recordings/components/recording-tag-manager";
import { formatTimeAgo } from "@/lib/format-date";
import type { Recording } from "@/types/recording";

/** Reading the full transcript of a recording. */
type TranscriptContent = {
    isTranscriptLoading: boolean;
    transcriptLoadError: string | null;
    loadRecordingTranscription: (recordingId: string) => Promise<unknown>;
};

/** The banner of a transcription run. */
type Retranscription = {
    state: ComponentProps<
        typeof TranscriptionPanel
    >["retranscription"]["state"];
    title: string;
    description: string;
    completedAt?: string | null;
    onDismiss: (recordingId: string) => void;
    onRequest: () => Promise<void>;
};

type RecordingDetailPaneProps = {
    recording: Recording | null;
    panelRef: Ref<HTMLElement>;
    onClose: () => void;
    header: Omit<RecordingDetailHeaderProps, "recording">;
    player: Omit<
        ComponentProps<typeof RecordingPlayer>,
        "recording" | "tagManagerPanel"
    >;
    tagManager: Omit<ComponentProps<typeof RecordingTagManager>, "recording">;
    transcript: {
        activeTab: ComponentProps<typeof TranscriptionPanel>["activeTab"];
        onActiveTabChange: ComponentProps<
            typeof TranscriptionPanel
        >["onActiveTabChange"];
        onSpeakersChanged: (
            recordingId: string,
            speakerMap: Record<string, string>,
        ) => void;
        supportsSpeakers?: boolean;
        turns: ComponentProps<typeof TranscriptionPanel>["turns"];
        language: ComponentProps<
            typeof TranscriptionPanel
        >["transcriptLanguage"];
        copyState: ComponentProps<typeof TranscriptionPanel>["localCopyState"];
        content: TranscriptContent;
        retranscription: Retranscription;
    };
    source: Omit<SourceReportPaneProps, "recording" | "hidden">;
    copy: CopyActions;
};

/** The open recording; on a narrow page it covers the list. */
export function RecordingDetailPane({
    recording,
    panelRef,
    onClose,
    header,
    player,
    tagManager,
    transcript,
    source,
    copy,
}: RecordingDetailPaneProps) {
    const { language, t } = useLanguage();
    const { content, retranscription } = transcript;
    const retxBusy = isRetxActive(retranscription.state);
    return (
        <>
            <Scrim
                aria-label={t("recordingDetail.shell.closeDetail")}
                className="pointer-events-none z-(--z-sheet-scrim) hidden max-[861px]:group-data-[detail-state=open]/dashboard-workstation:pointer-events-auto max-[861px]:group-data-[detail-state=open]/dashboard-workstation:block"
                data-control="dashboard-detail-scrim"
                onClick={onClose}
            />
            <DetailSheet
                className="max-[861px]:fixed max-[861px]:inset-2 max-[861px]:z-(--z-sheet) max-[861px]:hidden max-[861px]:overflow-y-auto max-[861px]:group-data-[detail-state=open]/dashboard-workstation:flex"
                data-empty={recording ? "false" : "true"}
                data-panel="dashboard-detail"
                ref={panelRef}
                tabIndex={-1}
            >
                {recording ? (
                    <>
                        <RecordingDetailHeader
                            {...header}
                            recording={recording}
                        />

                        <RecordingPlayer
                            {...player}
                            recording={recording}
                            tagManagerPanel={
                                <RecordingTagManager
                                    {...tagManager}
                                    recording={recording}
                                />
                            }
                        />

                        <TranscriptionPanel
                            activeTab={transcript.activeTab}
                            isCopyingLocal={
                                copy.copyingAction === "local-transcript"
                            }
                            isTranscriptLoading={content.isTranscriptLoading}
                            key={recording.id}
                            localCopyFeedback={copy.copyFeedbackFor(
                                "local-transcript",
                            )}
                            localCopyState={transcript.copyState}
                            onActiveTabChange={transcript.onActiveTabChange}
                            onCopyLocal={copy.copyLocalTranscript}
                            onRetryTranscript={async () => {
                                await content.loadRecordingTranscription(
                                    recording.id,
                                );
                            }}
                            onSpeakersChanged={transcript.onSpeakersChanged}
                            recording={recording}
                            supportsSpeakers={transcript.supportsSpeakers}
                            retranscription={{
                                description: retranscription.description,
                                disabled: !recording.audioUrl || retxBusy,
                                disabledReason: t(
                                    "recordingDetail.retx.unavailable",
                                ),
                                onDismiss: () =>
                                    retranscription.onDismiss(recording.id),
                                onRequest: retranscription.onRequest,
                                onRetry: retranscription.onRequest,
                                refreshedLabel: retranscription.completedAt
                                    ? t("transcriptionPanel.refreshedAt", {
                                          time: formatTimeAgo(
                                              retranscription.completedAt,
                                              language,
                                              t(
                                                  "transcriptionPanel.refreshedJustNow",
                                              ),
                                          ),
                                      })
                                    : null,
                                state: retranscription.state,
                                title: retranscription.title,
                            }}
                            sourceActions={
                                transcript.activeTab === "source" ? (
                                    <SourceCopyActions
                                        copy={copy}
                                        view={source.report.view}
                                    />
                                ) : null
                            }
                            sourcePane={
                                <SourceReportPane
                                    {...source}
                                    hidden={transcript.activeTab !== "source"}
                                    recording={recording}
                                />
                            }
                            transcriptError={content.transcriptLoadError}
                            transcriptLanguage={transcript.language}
                            turns={transcript.turns}
                        />
                    </>
                ) : (
                    <EmptyState
                        data-detail-empty=""
                        data-panel="dashboard-detail-empty"
                        description={t("recordingDetail.emptyDescription")}
                        icon={<Music />}
                        title={t("recordingDetail.emptyTitle")}
                        variant="panel"
                    />
                )}
            </DetailSheet>
        </>
    );
}
