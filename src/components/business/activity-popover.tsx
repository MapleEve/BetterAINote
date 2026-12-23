"use client";

import type { ReactNode, Ref } from "react";

import {
    Popover,
    PopoverAnchor,
    PopoverContent,
} from "@/components/ui/popover";
import { useHeldValue } from "@/components/ui/use-held-value";
import { ActivityPanel, type ActivityPanelProps } from "./activity-panel";
import styles from "./overlay-size.module.css";

/** Notices below the title bar. The caller owns opening, closing and focus. */
export function ActivityPopover({
    anchorRef,
    contentRef,
    open,
    state,
    trigger,
    ...panel
}: ActivityPanelProps & {
    anchorRef: Ref<HTMLDivElement>;
    contentRef: Ref<HTMLDivElement>;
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
                onCloseAutoFocus={(event) => event.preventDefault()}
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
                <ActivityPanel {...shown} />
            </PopoverContent>
        </Popover>
    );
}
