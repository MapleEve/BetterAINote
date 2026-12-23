"use client";

import { useEffect, useId, useRef } from "react";

import {
    Popover,
    PopoverAnchor,
    PopoverContent,
} from "@/components/ui/popover";
import { popoverDismissal } from "@/components/ui/popover-dismissal";
import { useHeldValue } from "@/components/ui/use-held-value";
import { AiRenamePanel, type AiRenamePanelProps } from "./ai-rename-panel";
import styles from "./overlay-size.module.css";

/**
 * Title suggestion below its button. Place it next to the button, inside the
 * same positioned element: that button gets the focus back.
 */
export function AiRenamePopover({
    onClose,
    open,
    ...panel
}: Omit<AiRenamePanelProps, "onClose" | "subtitleId" | "titleId"> & {
    /** `restoreFocus` is false when the user went on to something else. */
    onClose: (restoreFocus: boolean) => void;
    open: boolean;
}) {
    const titleId = useId();
    const subtitleId = useId();
    const anchorRef = useRef<HTMLSpanElement | null>(null);
    const contentRef = useRef<HTMLDivElement | null>(null);
    const leftByPressRef = useRef(false);
    const wasSavingRef = useRef(false);
    if (open) wasSavingRef.current = panel.apply.busy;
    const shown = useHeldValue(open, panel);
    const close = (restoreFocus: boolean) => {
        leftByPressRef.current = !restoreFocus;
        onClose(restoreFocus);
    };

    useEffect(() => {
        if (open) {
            leftByPressRef.current = false;
            return;
        }
        // The panel is still there, fading out, and would take the focus along.
        // Saving disables the pressed button, which leaves the focus nowhere.
        const focused = document.activeElement;
        const isLost = wasSavingRef.current && focused === document.body;
        if (
            !leftByPressRef.current &&
            (isLost || contentRef.current?.contains(focused))
        ) {
            anchorRef.current?.parentElement
                ?.querySelector("button")
                ?.focus({ preventScroll: true });
        }
    }, [open]);

    return (
        <Popover modal={false} open={open}>
            <PopoverAnchor asChild>
                <span
                    aria-hidden="true"
                    className="absolute right-0 bottom-0 size-0"
                    ref={anchorRef}
                />
            </PopoverAnchor>
            <PopoverContent
                align="end"
                aria-describedby={shown.subtitle ? subtitleId : undefined}
                aria-labelledby={titleId}
                className={styles.title}
                collisionPadding={16}
                data-control="ai-rename-preview"
                data-preview-state={shown.state}
                {...popoverDismissal({
                    isInsideOpener: (target) =>
                        anchorRef.current?.parentElement?.contains(target) ??
                        false,
                    isLocked: () => panel.apply.busy,
                    onClose: close,
                    open,
                })}
                onOpenAutoFocus={(event) => {
                    event.preventDefault();
                    if (event.currentTarget instanceof HTMLElement) {
                        event.currentTarget.focus({ preventScroll: true });
                    }
                }}
                padding="none"
                ref={contentRef}
                sideOffset={8}
                surface="card"
            >
                <AiRenamePanel
                    {...shown}
                    onClose={() => close(true)}
                    subtitleId={subtitleId}
                    titleId={titleId}
                />
            </PopoverContent>
        </Popover>
    );
}
