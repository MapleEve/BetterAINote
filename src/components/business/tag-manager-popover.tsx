"use client";

import { type ReactNode, type Ref, useRef } from "react";

import {
    Popover,
    PopoverAnchor,
    PopoverContent,
} from "@/components/ui/popover";
import styles from "./overlay-size.module.css";

/** Places the tag manager under the tags of a recording. */
export function TagManagerPopover({
    children,
    isInsideOpener,
    isLocked,
    labelledBy,
    nameInputRef,
    onClose,
    onEscape,
    open,
}: {
    children: ReactNode;
    /** The opener toggles the popover itself. */
    isInsideOpener: (target: Element) => boolean;
    /** Keeps the popover open, for example while a save is running. */
    isLocked: () => boolean;
    labelledBy: string;
    nameInputRef: Ref<HTMLInputElement> & { current: HTMLInputElement | null };
    /** `restoreFocus` is false when the user went on to something else. */
    onClose: (restoreFocus: boolean) => void;
    /** Returns true when a step inside the popover used the key. */
    onEscape: () => boolean;
    open: boolean;
}) {
    const outsideRef = useRef(false);
    return (
        <Popover
            modal={false}
            onOpenChange={(next) => {
                if (next) return;
                onClose(!outsideRef.current);
            }}
            open={open}
        >
            <PopoverAnchor asChild>
                <span
                    aria-hidden="true"
                    className="block size-0"
                    data-part="recording-tag-manager-anchor"
                />
            </PopoverAnchor>
            <PopoverContent
                align="start"
                aria-labelledby={labelledBy}
                className={styles.tags}
                collisionPadding={12}
                data-control="recording-tag-manager-popover"
                onCloseAutoFocus={(event) => event.preventDefault()}
                onEscapeKeyDown={(event) => {
                    outsideRef.current = false;
                    if (event.isComposing || onEscape()) event.preventDefault();
                }}
                onInteractOutside={(event) => {
                    const target = event.target;
                    outsideRef.current = true;
                    if (
                        isLocked() ||
                        (target instanceof Element && isInsideOpener(target))
                    ) {
                        event.preventDefault();
                    }
                }}
                onOpenAutoFocus={(event) => {
                    event.preventDefault();
                    outsideRef.current = false;
                    nameInputRef.current?.focus();
                }}
                padding="none"
                side="bottom"
                sideOffset={8}
            >
                {children}
            </PopoverContent>
        </Popover>
    );
}
