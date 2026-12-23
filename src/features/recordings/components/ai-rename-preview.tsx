"use client";

import { AiRenamePopover } from "@/components/business/ai-rename-popover";
import { useLanguage } from "@/components/language-provider";
import type { AiRenameState } from "@/features/recordings/ai-rename-flow";

export type AiRenamePreviewProps = {
    /** The new title is being saved. */
    applying: boolean;
    /** Why there is no suggestion, for the error and unavailable states. */
    failure?: string | null;
    onApply: () => void;
    /** `restoreFocus` is false when the user went on to something else. */
    onClose: (restoreFocus: boolean) => void;
    onRegenerate: () => void;
    open: boolean;
    originalTitle: string;
    state: AiRenameState;
    suggestion: string;
};

/** The suggested title of a recording, in the words of each state. */
export function AiRenamePreview({
    applying,
    failure,
    onApply,
    onClose,
    onRegenerate,
    open,
    originalTitle,
    state,
    suggestion,
}: AiRenamePreviewProps) {
    const { t } = useLanguage();
    const generating = state === "loading";
    const message = generating
        ? t("recordingDetail.ai.generating")
        : state === "review"
          ? t("recordingDetail.ai.reviewHint")
          : state === "preview"
            ? t("recordingDetail.ai.previewHint")
            : (failure ?? t("recordingDetail.ai.noResult"));
    return (
        <AiRenamePopover
            apply={{
                busy: applying,
                label: t("transcription.aiRenameApply"),
                onRun: onApply,
            }}
            cancelLabel={t("common.cancel")}
            closeLabel={t("transcription.aiRenameClosePreview")}
            hint={
                state === "unavailable" &&
                failure === t("recordingDetail.ai.serviceUnavailable")
                    ? t("recordingDetail.ai.serviceHint")
                    : null
            }
            label={t(
                state === "review"
                    ? "recordingDetail.ai.reviewState"
                    : "transcription.aiRenameSuggestedTitle",
            )}
            message={message}
            onClose={onClose}
            open={open}
            regenerate={{
                busy: generating,
                label: t(
                    generating
                        ? "recordingDetail.ai.generatingShort"
                        : state === "error"
                          ? "common.retry"
                          : "transcription.aiRenameRegenerate",
                ),
                onRun: onRegenerate,
            }}
            review={{
                newLabel: t("recordingDetail.ai.newTitle"),
                oldLabel: t("recordingDetail.ai.originalTitle"),
                oldTitle: originalTitle,
            }}
            state={state}
            subtitle={t("recordingDetail.ai.previewOnly")}
            suggestion={suggestion}
            title={t("transcription.aiRenamePreview")}
        />
    );
}
