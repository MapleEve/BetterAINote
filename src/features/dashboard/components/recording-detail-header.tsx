"use client";

import { X } from "lucide-react";
import type { Ref } from "react";
import { DetailHeader } from "@/components/business/detail-header";
import { RenameEditor } from "@/components/business/rename-editor";
import { useLanguage } from "@/components/language-provider";
import { IconButton } from "@/components/ui/icon-button";
import { DetailActions } from "@/features/dashboard/components/detail-actions";
import type { AiRenameState } from "@/features/recordings/ai-rename-flow";
import { AiRenamePreview } from "@/features/recordings/components/ai-rename-preview";
import type { Recording } from "@/types/recording";

/** The title being edited, and the button the focus goes back to. */
type TitleEditor = {
    editing: boolean;
    draft: string;
    saving: boolean;
    error: string | null;
    triggerRef: Ref<HTMLButtonElement>;
    onCancel: () => void;
    onChange: (value: string) => void;
    onSubmit: () => void;
};

/** The suggested title and the button that asks for it. */
type TitlePreview = {
    open: boolean;
    state: AiRenameState;
    suggestion: string;
    failure: string;
    applying: boolean;
    unavailableReason: string;
    onPress: () => void;
    onApply: () => void;
    onClose: () => void;
    onRegenerate: () => void;
};

export type RecordingDetailHeaderProps = {
    recording: Recording;
    back: { ref: Ref<HTMLButtonElement>; onBack: () => void };
    rename: TitleEditor;
    ai: TitlePreview;
    menu: {
        open: boolean;
        triggerRef: Ref<HTMLButtonElement>;
        onOpenChange: (open: boolean) => void;
    };
    onStartRename: () => void;
    /** Whether a run is queued or running already. */
    retranscribeBusy: boolean;
    onRetranscribe: () => void;
    localDelete: { available: boolean; onRun: () => void };
};

/** The title of the open recording, its editor and its actions. */
export function RecordingDetailHeader({
    recording,
    back,
    rename,
    ai,
    menu,
    onStartRename,
    retranscribeBusy,
    onRetranscribe,
    localDelete,
}: RecordingDetailHeaderProps) {
    const { t } = useLanguage();
    const backButton = (
        <IconButton
            aria-label={t("recordingDetail.shell.backToList")}
            className="hidden max-[861px]:inline-flex"
            data-control="dashboard-detail-back"
            onClick={back.onBack}
            ref={back.ref}
        >
            <X aria-hidden="true" />
        </IconButton>
    );
    if (rename.editing) {
        return (
            <RenameEditor
                error={rename.error}
                labels={{
                    cancel: t("common.cancel"),
                    input: t("recordingDetail.rename.titleLabel"),
                    retry: t("common.retry"),
                    save: t("common.save"),
                    saving: t("recordingDetail.rename.saving"),
                }}
                leading={backButton}
                onCancel={rename.onCancel}
                onChange={rename.onChange}
                onSubmit={rename.onSubmit}
                saving={rename.saving}
                value={rename.draft}
            />
        );
    }
    // Not offered once the source has deleted its original.
    const retranscribable =
        !recording.sourceProvider || !recording.upstreamDeleted;
    return (
        <DetailHeader
            actions={
                <DetailActions
                    aiRename={{
                        onRun: ai.onPress,
                        open: ai.open,
                        panel: (
                            <AiRenamePreview
                                applying={ai.applying}
                                failure={ai.failure}
                                onApply={ai.onApply}
                                onClose={ai.onClose}
                                onRegenerate={ai.onRegenerate}
                                open={ai.open}
                                originalTitle={recording.filename}
                                state={ai.state}
                                suggestion={ai.suggestion}
                            />
                        ),
                        unavailableReason: ai.unavailableReason,
                    }}
                    deleteLocal={{
                        available: localDelete.available,
                        hint: recording.sourceProvider
                            ? t(
                                  recording.upstreamDeleted
                                      ? "recordingDetail.shell.upstreamDeleted"
                                      : "recordingDetail.shell.sourceOwnsOriginal",
                              )
                            : undefined,
                        onRun: localDelete.onRun,
                    }}
                    menuOpen={menu.open}
                    menuTriggerRef={menu.triggerRef}
                    onMenuOpenChange={menu.onOpenChange}
                    onRename={onStartRename}
                    renameTriggerRef={rename.triggerRef}
                    retranscribe={
                        retranscribable
                            ? {
                                  disabled: retranscribeBusy,
                                  onRun: onRetranscribe,
                              }
                            : null
                    }
                />
            }
            data-panel="dashboard-detail-header"
            leading={backButton}
            localBadge={
                localDelete.available
                    ? {
                          description: t("recordingDetail.shell.localCopyOnly"),
                          label: t("recordingDetail.shell.localCopy"),
                      }
                    : null
            }
            title={recording.filename}
        />
    );
}
