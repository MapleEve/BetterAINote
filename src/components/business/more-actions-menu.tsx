"use client";

import { EllipsisVertical, RotateCcw, Trash2 } from "lucide-react";
import type { Ref } from "react";
import { PencilGlyph, SparkleGlyph } from "@/components/icons/glyphs";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuShortcut,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { IconButton } from "@/components/ui/icon-button";

export type MoreActionsMenuProps = {
    deleteLocal: { available: boolean; hint?: string; onRun: () => void };
    labels: {
        aiRename: string;
        deleteLocal: string;
        open: string;
        rename: string;
        retranscribe: string;
    };
    onAiRename: () => void;
    onOpenChange: (open: boolean) => void;
    onRename: () => void;
    open: boolean;
    /** Left out when the recording cannot be transcribed again. */
    retranscribe?: { disabled: boolean; onRun: () => void } | null;
    triggerRef?: Ref<HTMLButtonElement>;
};

/** Everything that can be done to one recording. */
export function MoreActionsMenu({
    deleteLocal,
    labels,
    onAiRename,
    onOpenChange,
    onRename,
    open,
    retranscribe,
    triggerRef,
}: MoreActionsMenuProps) {
    return (
        <DropdownMenu modal={false} onOpenChange={onOpenChange} open={open}>
            <DropdownMenuTrigger asChild>
                <IconButton
                    aria-label={labels.open}
                    data-control="recording-more-actions"
                    ref={triggerRef}
                >
                    <EllipsisVertical aria-hidden="true" />
                </IconButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent
                align="end"
                aria-label={labels.open}
                data-menu="recording-more-actions"
            >
                <DropdownMenuItem data-menu-item="rename" onSelect={onRename}>
                    <PencilGlyph />
                    {labels.rename}
                </DropdownMenuItem>
                <DropdownMenuItem
                    data-menu-item="ai-rename"
                    onSelect={onAiRename}
                >
                    <SparkleGlyph />
                    {labels.aiRename}
                </DropdownMenuItem>
                {retranscribe ? (
                    <DropdownMenuItem
                        data-menu-item="retranscribe"
                        disabled={retranscribe.disabled}
                        onSelect={retranscribe.onRun}
                    >
                        <RotateCcw aria-hidden="true" />
                        {labels.retranscribe}
                    </DropdownMenuItem>
                ) : null}
                <DropdownMenuSeparator />
                <DropdownMenuItem
                    data-menu-item="delete-local"
                    disabled={!deleteLocal.available}
                    onSelect={deleteLocal.onRun}
                    variant="destructive"
                >
                    <Trash2 aria-hidden="true" />
                    {labels.deleteLocal}
                    {deleteLocal.hint ? (
                        <DropdownMenuShortcut data-menu-hint="">
                            {deleteLocal.hint}
                        </DropdownMenuShortcut>
                    ) : null}
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
