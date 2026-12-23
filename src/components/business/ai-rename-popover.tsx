"use client";

import { useEffect, useId, useRef } from "react";

import {
    Popover,
    PopoverAnchor,
    PopoverContent,
} from "@/components/ui/popover";
import { useHeldValue } from "@/components/ui/use-held-value";
import { AiRenamePanel, type AiRenamePanelProps } from "./ai-rename-panel";
import styles from "./overlay-size.module.css";

/**
 * Title suggestion below its button. Place it next to the button, inside the
 * same positioned element: that button gets the focus back.
 */
export function AiRenamePopover({
    open,
    ...panel
}: Omit<AiRenamePanelProps, "subtitleId" | "titleId"> & { open: boolean }) {
    const titleId = useId();
    const subtitleId = useId();
    const anchorRef = useRef<HTMLSpanElement | null>(null);
    const contentRef = useRef<HTMLDivElement | null>(null);
    const shown = useHeldValue(open, panel);
    const leave = panel.cancel ?? panel.close;
    const dismiss = () => {
        if (!panel.apply?.busy) leave?.onRun();
    };
    const opener = () =>
        anchorRef.current?.parentElement?.querySelector("button") ?? null;

    useEffect(() => {
        if (open) return;
        // The panel is still there, fading out, and would take the focus along.
        if (contentRef.current?.contains(document.activeElement)) {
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
                onCloseAutoFocus={(event) => event.preventDefault()}
                onEscapeKeyDown={(event) => {
                    event.preventDefault();
                    if (event.isComposing || panel.apply?.busy) return;
                    dismiss();
                }}
                // The menu that can open this gives its focus back afterwards.
                onFocusOutside={(event) => event.preventDefault()}
                onOpenAutoFocus={(event) => {
                    event.preventDefault();
                    if (event.currentTarget instanceof HTMLElement) {
                        event.currentTarget.focus({ preventScroll: true });
                    }
                }}
                onPointerDownOutside={(event) => {
                    event.preventDefault();
                    const { target } = event;
                    if (target instanceof Node && opener()?.contains(target)) {
                        return;
                    }
                    dismiss();
                }}
                padding="none"
                ref={contentRef}
                sideOffset={8}
                surface="card"
            >
                <AiRenamePanel
                    {...shown}
                    subtitleId={subtitleId}
                    titleId={titleId}
                />
            </PopoverContent>
        </Popover>
    );
}
