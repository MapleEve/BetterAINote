"use client";

import {
    AlertCircle,
    Copy,
    FileText,
    Languages,
    RefreshCw,
    Sparkles,
    X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useLanguage } from "@/components/language-provider";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle,
} from "@/components/ui/card";
import { useConfirmDialog } from "@/components/ui/confirm-dialog";
import {
    Empty,
    EmptyContent,
    EmptyDescription,
    EmptyHeader,
    EmptyMedia,
    EmptyTitle,
} from "@/components/ui/empty";
import { FieldDescription } from "@/components/ui/field";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";
import { SpeakerLabelEditor } from "@/features/recordings/components/speaker-label-editor";
import { writeBrowserClipboardText } from "@/lib/platform/clipboard";
import {
    getTranscriptionFailureText,
    getTranscriptionJobDisplayState,
    isActiveTranscriptionJob,
} from "@/lib/transcription/job-display";
import type { TranscriptionStateResponse } from "@/lib/transcription/job-state";

interface TranscriptionSectionProps {
    recordingId: string;
    canTranscribe?: boolean;
    transcribeUnavailableReason?: string | null;
    snapshot?: TranscriptionStateResponse;
    isSubmitting?: boolean;
    onTranscribe?: (force: boolean) => void | Promise<void>;
    initialTranscription?: string;
    initialLanguage?: string;
    initialType?: string;
    initialSpeakerMap?: Record<string, string> | null;
    initialJobStatus?: string;
    initialJobRemoteStatus?: string | null;
    initialJobError?: string | null;
    showSpeakerReview?: boolean;
}

const RECORDING_TRANSCRIPTION_META_BADGE_VARIANT = {
    attribute: "outline",
    measure: "secondary",
} as const;

function applySpeakerMap(
    text: string,
    speakerMap: Record<string, string> | null | undefined,
): string {
    if (!speakerMap || Object.keys(speakerMap).length === 0) return text;

    let result = text;
    const entries = Object.entries(speakerMap).sort(
        ([a], [b]) => b.length - a.length,
    );

    for (const [label, name] of entries) {
        if (!name.trim()) continue;
        const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        result = result.replace(new RegExp(escaped, "gi"), name);
    }

    return result;
}

export function TranscriptionSection({
    recordingId,
    canTranscribe = true,
    transcribeUnavailableReason,
    snapshot,
    isSubmitting = false,
    onTranscribe,
    initialTranscription,
    initialLanguage,
    initialType,
    initialSpeakerMap,
    initialJobStatus,
    initialJobRemoteStatus,
    showSpeakerReview = true,
}: TranscriptionSectionProps) {
    const { language: uiLanguage, t } = useLanguage();
    const confirm = useConfirmDialog();
    const transcription =
        snapshot?.transcript?.text ?? initialTranscription ?? "";
    const language =
        snapshot?.transcript?.detectedLanguage ?? initialLanguage ?? undefined;
    const transcriptionType =
        snapshot?.transcript?.transcriptionType ?? initialType ?? undefined;
    const jobStatus = snapshot?.job?.status ?? initialJobStatus ?? null;
    const jobRemoteStatus =
        snapshot?.job?.remoteStatus ?? initialJobRemoteStatus ?? null;
    const [dismissedFailedJob, setDismissedFailedJob] = useState(false);
    const jobError =
        jobStatus === "failed" && !dismissedFailedJob
            ? getTranscriptionFailureText(
                  t,
                  snapshot?.job?.failureReason,
                  Boolean(transcription.trim()),
              )
            : null;
    const isTranscribing =
        isSubmitting ||
        isActiveTranscriptionJob({
            status: jobStatus,
            remoteStatus: jobRemoteStatus,
        });
    const [liveSpeakerMap, setLiveSpeakerMap] = useState(
        snapshot?.transcript?.speakerMap ?? initialSpeakerMap ?? null,
    );
    const [isCopyingTranscript, setIsCopyingTranscript] = useState(false);

    // biome-ignore lint/correctness/useExhaustiveDependencies: a dismissed failure must not hide another recording's failure.
    useEffect(() => {
        setDismissedFailedJob(false);
    }, [jobStatus, recordingId]);

    useEffect(() => {
        setLiveSpeakerMap(
            snapshot?.transcript?.speakerMap ?? initialSpeakerMap ?? null,
        );
    }, [initialSpeakerMap, snapshot?.transcript?.speakerMap]);

    const handleTranscribe = useCallback(
        async (force = false) => {
            if (!canTranscribe) {
                toast.error(
                    transcribeUnavailableReason ??
                        t("transcription.failedToLoad"),
                );
                return;
            }

            try {
                await onTranscribe?.(force);
            } catch {
                toast.error(t("transcription.failedToLoad"));
            }
        },
        [canTranscribe, onTranscribe, t, transcribeUnavailableReason],
    );

    const handleConfirmRetranscribe = useCallback(async () => {
        if (!canTranscribe) return;
        const confirmed = await confirm({
            title: t("transcription.retranscribeConfirmTitle"),
            description: t("transcription.retranscribeConfirmDescription"),
            surface: "recording-retranscribe",
            details: [
                t("transcription.retranscribeConfirmDetailTranscript"),
                t("transcription.retranscribeConfirmDetailSpeakers"),
                t("transcription.retranscribeConfirmDetailSource"),
            ],
            confirmLabel: t("transcription.retranscribeConfirmLabel"),
            cancelLabel: t("common.cancel"),
        });
        if (!confirmed) return;
        void handleTranscribe(true);
    }, [canTranscribe, confirm, handleTranscribe, t]);

    const wordCount = useMemo(() => {
        const trimmed = transcription.trim();
        return trimmed ? trimmed.split(/\s+/).length : 0;
    }, [transcription]);
    const displayText = useMemo(
        () => applySpeakerMap(transcription, liveSpeakerMap),
        [liveSpeakerMap, transcription],
    );
    const handleCopyTranscript = useCallback(async () => {
        if (!displayText.trim()) {
            toast.error(t("transcription.noTranscript"));
            return;
        }

        setIsCopyingTranscript(true);
        try {
            await writeBrowserClipboardText(displayText);
            toast.success(t("transcription.transcriptCopied"));
        } catch {
            toast.error(t("transcription.copyTranscriptFailed"));
        } finally {
            setIsCopyingTranscript(false);
        }
    }, [displayText, t]);
    const jobDisplayState = getTranscriptionJobDisplayState({
        status: jobStatus,
        remoteStatus: jobRemoteStatus,
    });
    const transcriptionState = isTranscribing
        ? "loading"
        : jobError
          ? "failed"
          : transcription.trim()
            ? "ready"
            : "empty";

    return (
        <Card
            hasNoPadding
            role="region"
            aria-labelledby="recording-transcription-title"
            className="min-h-0 flex-1 gap-0"
            data-control="recording-transcription"
            data-state={transcriptionState}
        >
            <CardHeader className="flex flex-row items-center gap-3 px-3.5 py-3">
                <div className="flex min-w-0 items-center gap-3">
                    <FileText
                        className="size-4 flex-none text-muted-foreground"
                        aria-hidden="true"
                    />
                    <div className="flex min-w-0 flex-col gap-[3px]">
                        <CardTitle className="min-w-0">
                            <h2
                                id="recording-transcription-title"
                                className="m-0 truncate text-xl"
                            >
                                {t("transcription.localTitle")}
                            </h2>
                        </CardTitle>
                        <CardDescription className="text-xs leading-normal font-medium">
                            {t("transcription.localDescription")}
                        </CardDescription>
                        {!canTranscribe && (
                            <FieldDescription className="text-xs leading-normal font-medium">
                                {transcribeUnavailableReason ??
                                    (uiLanguage === "zh-CN"
                                        ? "这个数据源没有可下载到本地的音频文件，当前只能查看来源逐字稿或报告。"
                                        : "This source does not provide downloadable local audio. You can only review the source transcript or report for now.")}
                            </FieldDescription>
                        )}
                    </div>
                </div>
            </CardHeader>
            <Separator />
            <CardContent className="min-h-0 flex-1 overflow-y-auto px-5 pt-4 pb-6">
                {isTranscribing ? (
                    <Alert className="mb-3" data-state="loading">
                        <Spinner aria-hidden="true" />
                        <div>
                            <AlertTitle className="line-clamp-none overflow-visible">
                                {jobDisplayState
                                    ? t(`transcription.${jobDisplayState}`)
                                    : t("transcription.processing")}
                            </AlertTitle>
                        </div>
                    </Alert>
                ) : null}

                {!!jobError &&
                    !isActiveTranscriptionJob({
                        status: jobStatus,
                        remoteStatus: jobRemoteStatus,
                    }) && (
                        <Alert
                            variant="statusError"
                            className="mb-3"
                            data-state="failed"
                        >
                            <AlertCircle aria-hidden="true" />
                            <div>
                                <AlertTitle className="line-clamp-none overflow-visible">
                                    {jobError}
                                </AlertTitle>
                                <AlertDescription className="mt-2 flex flex-row flex-wrap items-center gap-2">
                                    <Button
                                        type="button"
                                        size="sm"
                                        variant="outline"
                                        data-control="recording-transcript-retry"
                                        onClick={() =>
                                            void handleTranscribe(true)
                                        }
                                        disabled={
                                            !canTranscribe || isTranscribing
                                        }
                                        title={
                                            !canTranscribe
                                                ? (transcribeUnavailableReason ??
                                                  undefined)
                                                : undefined
                                        }
                                    >
                                        <RefreshCw
                                            aria-hidden="true"
                                            data-icon="inline-start"
                                        />
                                        {t("common.retry")}
                                    </Button>
                                    <Button
                                        type="button"
                                        size="icon-sm"
                                        variant="ghost"
                                        data-control="recording-transcript-dismiss-error"
                                        aria-label={
                                            uiLanguage === "zh-CN"
                                                ? "收起转写错误"
                                                : "Dismiss transcription error"
                                        }
                                        onClick={() =>
                                            setDismissedFailedJob(true)
                                        }
                                    >
                                        <X aria-hidden="true" />
                                    </Button>
                                </AlertDescription>
                            </div>
                        </Alert>
                    )}

                {transcription ? (
                    <>
                        <section
                            className="flex flex-col gap-2"
                            data-state="ready"
                        >
                            <header className="flex items-start justify-between gap-3 max-[860px]:flex-col">
                                <div>
                                    <h3 className="m-0 font-sans text-[12.5px] font-semibold text-foreground">
                                        {t("transcription.outputTitle")}
                                    </h3>
                                    <p className="mt-0.5 mb-0 font-sans text-[11.5px] font-medium leading-[1.45] text-muted-foreground max-[860px]:[overflow-wrap:anywhere]">
                                        {t("transcription.outputDescription")}
                                    </p>
                                </div>
                                <div className="inline-flex min-w-0 flex-wrap items-center justify-end gap-2 max-[860px]:justify-start">
                                    <Button
                                        onClick={handleCopyTranscript}
                                        size="sm"
                                        variant="outline"
                                        data-control="recording-transcript-copy"
                                        disabled={
                                            isCopyingTranscript ||
                                            !displayText.trim()
                                        }
                                        aria-busy={isCopyingTranscript}
                                    >
                                        <Copy
                                            aria-hidden="true"
                                            data-icon="inline-start"
                                        />
                                        {isCopyingTranscript
                                            ? t("common.copying")
                                            : t("transcription.copyTranscript")}
                                    </Button>
                                    <Button
                                        onClick={handleConfirmRetranscribe}
                                        size="sm"
                                        variant="destructive"
                                        data-control="recording-transcript-retranscribe"
                                        disabled={
                                            !canTranscribe || isTranscribing
                                        }
                                        aria-busy={isTranscribing}
                                        title={
                                            !canTranscribe
                                                ? (transcribeUnavailableReason ??
                                                  undefined)
                                                : t(
                                                      "transcription.retranscribeConfirm",
                                                  )
                                        }
                                    >
                                        <RefreshCw
                                            aria-hidden="true"
                                            data-icon="inline-start"
                                        />
                                        {t("transcription.retranscribe")}
                                    </Button>
                                </div>
                            </header>
                            <div className="pt-[10px]">
                                <p className="m-0 font-sans text-[14.5px] leading-[1.65] text-foreground [text-wrap:pretty] max-[860px]:[overflow-wrap:anywhere]">
                                    {displayText}
                                </p>
                            </div>
                            <Separator />
                            <div className="mb-1.5 flex flex-wrap items-center gap-2.5 pt-2">
                                {language ? (
                                    <Badge
                                        variant={
                                            RECORDING_TRANSCRIPTION_META_BADGE_VARIANT.attribute
                                        }
                                    >
                                        <Languages aria-hidden="true" />
                                        <span>
                                            {t("transcription.languagePrefix")}:{" "}
                                            {language}
                                        </span>
                                    </Badge>
                                ) : null}
                                {transcriptionType ? (
                                    <Badge
                                        variant={
                                            RECORDING_TRANSCRIPTION_META_BADGE_VARIANT.attribute
                                        }
                                    >
                                        {t("transcription.sourcePrefix")}:{" "}
                                        {transcriptionType}
                                    </Badge>
                                ) : null}
                                <Badge
                                    variant={
                                        RECORDING_TRANSCRIPTION_META_BADGE_VARIANT.measure
                                    }
                                >
                                    {wordCount} {t("transcription.words")}
                                </Badge>
                                <Badge
                                    variant={
                                        RECORDING_TRANSCRIPTION_META_BADGE_VARIANT.measure
                                    }
                                >
                                    {transcription.length}{" "}
                                    {t("transcription.characters")}
                                </Badge>
                            </div>
                        </section>
                        {showSpeakerReview ? (
                            <>
                                <Separator className="my-2" />
                                <section className="flex flex-col gap-2">
                                    <header className="flex items-start justify-between gap-3 max-[860px]:flex-col">
                                        <div>
                                            <h3 className="m-0 font-sans text-[12.5px] font-semibold text-foreground">
                                                {t("speakerReview.title")}
                                            </h3>
                                            <p className="mt-0.5 mb-0 font-sans text-[11.5px] font-medium leading-[1.45] text-muted-foreground max-[860px]:[overflow-wrap:anywhere]">
                                                {t("speakerReview.description")}
                                            </p>
                                        </div>
                                    </header>
                                    <SpeakerLabelEditor
                                        recordingId={recordingId}
                                        speakerMap={liveSpeakerMap}
                                        onSpeakerMapChanged={setLiveSpeakerMap}
                                    />
                                </section>
                            </>
                        ) : null}
                    </>
                ) : (
                    <Empty className="mt-4" data-state="empty">
                        <EmptyHeader>
                            <EmptyMedia variant="icon">
                                <FileText aria-hidden="true" />
                            </EmptyMedia>
                            <EmptyTitle>
                                {t("transcription.noTranscript")}
                            </EmptyTitle>
                            <EmptyDescription>
                                {t("transcription.noTranscriptDescription")}
                            </EmptyDescription>
                        </EmptyHeader>
                        <EmptyContent>
                            <Button
                                onClick={() =>
                                    handleTranscribe(jobStatus === "failed")
                                }
                                size="sm"
                                variant="default"
                                data-control="recording-transcript-transcribe"
                                disabled={!canTranscribe || isTranscribing}
                                title={
                                    !canTranscribe
                                        ? (transcribeUnavailableReason ??
                                          undefined)
                                        : undefined
                                }
                            >
                                <Sparkles
                                    aria-hidden="true"
                                    data-icon="inline-start"
                                />
                                {t("transcription.transcribe")}
                            </Button>
                        </EmptyContent>
                    </Empty>
                )}
            </CardContent>
        </Card>
    );
}
