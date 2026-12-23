"use client";

import type { ReactNode, Ref, RefObject } from "react";

import {
    Popover,
    PopoverAnchor,
    PopoverContent,
} from "@/components/ui/popover";
import { popoverDismissal } from "@/components/ui/popover-dismissal";
import { useHeldValue } from "@/components/ui/use-held-value";
import { ActivityPanel, type ActivityPanelProps } from "./activity-panel";
import styles from "./overlay-size.module.css";

/**
 * Notices below the title bar. The caller owns what is open and where the focus
 * goes.
 */
export function ActivityPopover({
    anchorRef,
    contentRef,
    onClose,
    open,
    state,
    trigger,
    ...panel
}: Omit<ActivityPanelProps, "onClose"> & {
    anchorRef: RefObject<HTMLDivElement | null>;
    contentRef: Ref<HTMLDivElement>;
    /** A press outside does not restore the focus. */
    onClose: (restoreFocus: boolean) => void;
    open: boolean;
    state: string;
    trigger: ReactNode;
}) {
    const shown = useHeldValue(open, panel);
    return (
        <Popover modal={false} open={open}>
            <PopoverAnchor asChild>
                <div
                    className="relative inline-flex"
                    data-no-drag=""
                    data-part="dashboard-activity-anchor"
                    ref={anchorRef}
                >
                    {trigger}
                </div>
            </PopoverAnchor>
            <PopoverContent
                align="end"
                aria-label={shown.title}
                className={styles.activity}
                collisionPadding={16}
                data-activity-state={state}
                data-panel="dashboard-activity"
                {...popoverDismissal({
                    isInsideOpener: (target) =>
                        anchorRef.current?.contains(target) ?? false,
                    onClose,
                    open,
                })}
                onOpenAutoFocus={(event) => {
                    // The panel itself, so no button looks chosen.
                    event.preventDefault();
                    if (event.currentTarget instanceof HTMLElement) {
                        event.currentTarget.focus({ preventScroll: true });
                    }
                }}
                padding="none"
                ref={contentRef}
                sideOffset={8}
            >
                <ActivityPanel {...shown} onClose={() => onClose(true)} />
            </PopoverContent>
        </Popover>
    );
}
