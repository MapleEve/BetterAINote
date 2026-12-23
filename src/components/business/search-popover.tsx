"use client";

import type { ReactNode, RefObject } from "react";

import {
    Popover,
    PopoverAnchor,
    PopoverContent,
} from "@/components/ui/popover";
import { popoverDismissal } from "@/components/ui/popover-dismissal";
import { useHeldValue } from "@/components/ui/use-held-value";
import styles from "./overlay-size.module.css";
import { SearchPanel, type SearchPanelProps } from "./search-panel";

/**
 * Search below the title bar. The caller owns what is open and where the focus
 * goes; this places the panel next to its trigger and tells how it was left.
 */
export function SearchPopover<Scope extends string>({
    anchorRef,
    id,
    label,
    onClose,
    open,
    trigger,
    ...panel
}: SearchPanelProps<Scope> & {
    anchorRef: RefObject<HTMLDivElement | null>;
    id: string;
    label: string;
    onClose: (restoreFocus: boolean) => void;
    open: boolean;
    trigger: ReactNode;
}) {
    const shown = useHeldValue(open, panel);
    return (
        <Popover modal={false} open={open}>
            <PopoverAnchor asChild>
                <div
                    className="relative inline-flex"
                    data-no-drag=""
                    ref={anchorRef}
                >
                    {trigger}
                </div>
            </PopoverAnchor>
            <PopoverContent
                align="end"
                aria-label={label}
                className={styles.search}
                collisionPadding={16}
                data-panel="library-search"
                data-search-state={shown.state}
                id={id}
                {...popoverDismissal({
                    isInsideOpener: (target) =>
                        anchorRef.current?.contains(target) ?? false,
                    onClose,
                    open,
                })}
                onOpenAutoFocus={(event) => event.preventDefault()}
                padding="none"
                sideOffset={8}
            >
                <SearchPanel {...shown} />
            </PopoverContent>
        </Popover>
    );
}
