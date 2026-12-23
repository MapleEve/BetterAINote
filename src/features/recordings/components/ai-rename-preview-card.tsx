"use client";

import type { AiRenamePanelState } from "@/components/business/ai-rename-panel";
import { AiRenamePopover } from "@/components/business/ai-rename-popover";
import { useLanguage } from "@/components/language-provider";

interface AiRenamePreviewCardProps {
    title: string;
    bodyLabel?: string;
    closeLabel?: string;
    filename?: string | null;
    hint?: string | null;
    originalFilename?: string | null;
    applyLabel?: string;
    cancelLabel?: string;
    isApplying: boolean;
    isRegenerating: boolean;
    message?: string | null;
    onApply?: () => void;
    onCancel?: () => void;
    onRegenerate?: () => void;
    open?: boolean;
    regenerateLabel?: string;
    subtitle?: string;
    state?: AiRenamePanelState;
}

export function AiRenamePreviewCard({
    applyLabel,
    bodyLabel,
    cancelLabel,
    closeLabel,
    filename,
    hint,
    isApplying,
    isRegenerating,
    message,
    onApply,
    onCancel,
    onRegenerate,
    open = true,
    originalFilename,
    regenerateLabel,
    state = "preview",
    subtitle,
    title,
}: AiRenamePreviewCardProps) {
    const { t } = useLanguage();
    const leaveLabel = closeLabel ?? cancelLabel;
    return (
        <AiRenamePopover
            apply={
                onApply && applyLabel
                    ? { busy: isApplying, label: applyLabel, onRun: onApply }
                    : null
            }
            cancel={
                onCancel && cancelLabel
                    ? { label: cancelLabel, onRun: onCancel }
                    : null
            }
            close={
                onCancel && leaveLabel
                    ? { label: leaveLabel, onRun: onCancel }
                    : null
            }
            hint={hint}
            label={
                state === "review"
                    ? t("recordingDetail.ai.reviewState")
                    : (bodyLabel ?? title)
            }
            message={message}
            open={open}
            regenerate={
                onRegenerate && regenerateLabel
                    ? {
                          busy: isRegenerating,
                          label: regenerateLabel,
                          onRun: onRegenerate,
                      }
                    : null
            }
            review={{
                newLabel: t("recordingDetail.ai.newTitle"),
                oldLabel: t("recordingDetail.ai.originalTitle"),
                oldTitle: originalFilename,
            }}
            state={state}
            subtitle={subtitle}
            suggestion={filename}
            title={title}
        />
    );
}
