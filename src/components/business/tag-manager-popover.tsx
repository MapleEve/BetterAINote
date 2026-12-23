"use client";

import type { ReactNode, RefObject } from "react";

import {
    Popover,
    PopoverAnchor,
    PopoverContent,
} from "@/components/ui/popover";
import {
    type PopoverDismissal,
    popoverDismissal,
} from "@/components/ui/popover-dismissal";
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
}: PopoverDismissal & {
    children: ReactNode;
    labelledBy: string;
    nameInputRef: RefObject<HTMLInputElement | null>;
}) {
    return (
        <Popover modal={false} open={open}>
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
                {...popoverDismissal({
                    isInsideOpener,
                    isLocked,
                    onClose,
                    onEscape,
                    open,
                })}
                onOpenAutoFocus={(event) => {
                    event.preventDefault();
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
