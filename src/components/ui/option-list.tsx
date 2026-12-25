"use client";

import type * as React from "react";

import { cn } from "@/lib/utils";
import styles from "./option-list.module.css";

const OPTION_ITEM_SELECTOR = '[data-slot="option-list-item"]:not([disabled])';

/** Focuses an option inside an OptionList by position or relative step. */
export function focusOptionListItem(
    container: HTMLElement | null,
    target: "first" | "last" | "selected",
) {
    if (!container) return false;
    const items = Array.from(
        container.querySelectorAll<HTMLElement>(OPTION_ITEM_SELECTOR),
    );
    if (items.length === 0) return false;
    const element =
        target === "last"
            ? items.at(-1)
            : target === "selected"
              ? (items.find(
                    (item) => item.getAttribute("aria-selected") === "true",
                ) ?? items[0])
              : items[0];
    element?.focus({ preventScroll: true });
    return Boolean(element);
}

export type OptionListProps = Omit<React.ComponentProps<"div">, "role"> & {
    /** Called when Escape is pressed while focus is inside the list. */
    onEscape?: () => void;
    /** `floating` drops below a trigger; `inline` sits inside a form or row. */
    surface?: "floating" | "inline";
};

/** Selectable option list with arrow, Home/End and Escape keyboard navigation. */
export function OptionList({
    className,
    onEscape,
    onKeyDown,
    surface = "floating",
    ...props
}: OptionListProps) {
    return (
        <div
            className={cn(styles.list, styles[surface], className)}
            data-slot="option-list"
            data-surface={surface}
            onKeyDown={(event) => {
                onKeyDown?.(event);
                if (event.defaultPrevented) return;
                if (event.key === "Escape") {
                    if (onEscape) {
                        event.preventDefault();
                        event.stopPropagation();
                        onEscape();
                    }
                    return;
                }
                if (
                    event.key !== "ArrowDown" &&
                    event.key !== "ArrowUp" &&
                    event.key !== "Home" &&
                    event.key !== "End"
                ) {
                    return;
                }
                const items = Array.from(
                    event.currentTarget.querySelectorAll<HTMLElement>(
                        OPTION_ITEM_SELECTOR,
                    ),
                );
                if (items.length === 0) return;
                event.preventDefault();
                const targetEl = event.target as HTMLElement | null;
                const activeItem =
                    typeof targetEl?.closest === "function"
                        ? targetEl.closest<HTMLElement>(OPTION_ITEM_SELECTOR)
                        : targetEl;
                const currentIndex = activeItem
                    ? items.indexOf(activeItem)
                    : -1;
                let nextIndex: number;
                if (event.key === "Home") {
                    nextIndex = 0;
                } else if (event.key === "End") {
                    nextIndex = items.length - 1;
                } else if (event.key === "ArrowDown") {
                    nextIndex =
                        currentIndex < 0
                            ? 0
                            : (currentIndex + 1) % items.length;
                } else {
                    nextIndex =
                        currentIndex < 0
                            ? items.length - 1
                            : (currentIndex - 1 + items.length) % items.length;
                }
                items[nextIndex]?.focus({ preventScroll: true });
            }}
            role="listbox"
            {...props}
        />
    );
}

export type OptionListItemProps = Omit<
    React.ComponentProps<"button">,
    "role" | "type"
> & {
    leading?: React.ReactNode;
    selected?: boolean;
    trailing?: React.ReactNode;
};

export function OptionListItem({
    children,
    className,
    leading,
    selected,
    trailing,
    ...props
}: OptionListItemProps) {
    return (
        <button
            aria-selected={selected}
            className={cn(styles.item, className)}
            data-slot="option-list-item"
            role="option"
            type="button"
            {...props}
        >
            {leading}
            <span className={styles.label}>{children}</span>
            {trailing !== undefined && trailing !== null ? (
                <span className={styles.meta}>{trailing}</span>
            ) : null}
        </button>
    );
}

/** Empty placeholder matching OptionList's surface without listbox semantics. */
export function OptionListEmpty({
    className,
    surface = "inline",
    ...props
}: React.ComponentProps<"div"> & { surface?: "floating" | "inline" }) {
    return (
        <div
            className={cn(styles.list, styles[surface], className)}
            data-slot="option-list-empty"
            data-surface={surface}
            {...props}
        />
    );
}
