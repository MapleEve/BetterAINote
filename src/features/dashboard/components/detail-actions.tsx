"use client";

import type { ReactNode, Ref } from "react";
import { MoreActionsMenu } from "@/components/business/more-actions-menu";
import { PencilGlyph, SparkleGlyph } from "@/components/icons/glyphs";
import { useLanguage } from "@/components/language-provider";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";

export type DetailActionsProps = {
    aiRename: {
        onRun: () => void;
        open: boolean;
        panel: ReactNode;
        unavailableReason?: string;
    };
    deleteLocal: { available: boolean; hint?: string; onRun: () => void };
    menuOpen: boolean;
    menuTriggerRef: Ref<HTMLButtonElement>;
    onMenuOpenChange: (open: boolean) => void;
    onRename: () => void;
    renameTriggerRef: Ref<HTMLButtonElement>;
    /** Left out when the recording cannot be transcribed again. */
    retranscribe?: { disabled: boolean; onRun: () => void } | null;
};

export function DetailActions({
    aiRename,
    deleteLocal,
    menuOpen,
    menuTriggerRef,
    onMenuOpenChange,
    onRename,
    renameTriggerRef,
    retranscribe,
}: DetailActionsProps) {
    const { t } = useLanguage();
    return (
        <>
            <IconButton
                aria-label={t("recordingDetail.rename.action")}
                data-control="rename-recording-title"
                onClick={onRename}
                ref={renameTriggerRef}
                title={t("recordingDetail.rename.action")}
            >
                <PencilGlyph />
            </IconButton>
            <div className="relative inline-flex">
                <Button
                    aria-expanded={aiRename.open}
                    aria-haspopup="dialog"
                    data-control="ai-rename"
                    onClick={aiRename.onRun}
                    title={aiRename.unavailableReason || undefined}
                    type="button"
                    variant="glass"
                >
                    <SparkleGlyph />
                    {t("recordingDetail.shell.aiRename")}
                </Button>
                {aiRename.open ? aiRename.panel : null}
            </div>
            <MoreActionsMenu
                deleteLocal={deleteLocal}
                labels={{
                    aiRename: t("recordingDetail.shell.aiRename"),
                    deleteLocal: t("recordingDetail.shell.deleteLocal"),
                    open: t("recordingDetail.shell.moreActions"),
                    rename: t("recordingDetail.rename.action"),
                    retranscribe: t("recordingDetail.shell.retranscribe"),
                }}
                onAiRename={aiRename.onRun}
                onOpenChange={onMenuOpenChange}
                onRename={onRename}
                open={menuOpen}
                retranscribe={retranscribe}
                triggerRef={menuTriggerRef}
            />
        </>
    );
}
