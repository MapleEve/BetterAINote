"use client";

import type { ReactNode, Ref } from "react";

import {
    Popover,
    PopoverAnchor,
    PopoverContent,
} from "@/components/ui/popover";
import { useHeldValue } from "@/components/ui/use-held-value";
import styles from "./overlay-size.module.css";
import { SearchPanel, type SearchPanelProps } from "./search-panel";

/**
 * Search below the title bar. The caller owns opening, closing and focus; this
 * only places the panel next to its trigger and animates it.
 */
export function SearchPopover<Scope extends string>({
    anchorRef,
    contentRef,
    id,
    label,
    open,
    trigger,
    ...panel
}: SearchPanelProps<Scope> & {
    anchorRef: Ref<HTMLDivElement>;
    contentRef: Ref<HTMLDivElement>;
    id: string;
    label: string;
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
                onCloseAutoFocus={(event) => event.preventDefault()}
                onOpenAutoFocus={(event) => event.preventDefault()}
                padding="none"
                ref={contentRef}
                sideOffset={8}
            >
                <SearchPanel {...shown} />
            </PopoverContent>
        </Popover>
    );
}
