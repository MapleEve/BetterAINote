"use client";

import { ChevronDown } from "lucide-react";
import { type ComponentProps, useEffect, useRef } from "react";

import {
    focusOptionListItem,
    OptionList,
    OptionListItem,
} from "@/components/ui/option-list";
import { cn } from "@/lib/utils";
import styles from "./tag-selector.module.css";

export type TagSelectorOption<T extends string> = {
    count: number;
    label: string;
    value: T;
};

export function TagSelector<T extends string>({
    className,
    onOpenChange,
    onValueChange,
    open,
    options,
    value,
    ...props
}: Omit<ComponentProps<"div">, "children" | "onChange"> & {
    onOpenChange: (open: boolean) => void;
    onValueChange: (value: T) => void;
    open: boolean;
    options: readonly TagSelectorOption<T>[];
    value: T;
}) {
    const triggerRef = useRef<HTMLButtonElement | null>(null);
    const listRef = useRef<HTMLDivElement | null>(null);
    const pendingFocusRef = useRef<"selected" | "last" | null>(null);
    const selected =
        options.find((option) => option.value === value) ?? options[0];

    useEffect(() => {
        if (!open || !pendingFocusRef.current) return;
        const target = pendingFocusRef.current;
        pendingFocusRef.current = null;
        focusOptionListItem(listRef.current, target);
    }, [open]);

    function closeAndFocusTrigger() {
        onOpenChange(false);
        triggerRef.current?.focus({ preventScroll: true });
    }

    return (
        <div
            data-slot="tag-selector"
            data-list-filter-row="tags"
            data-panel="recording-list-tag-filter"
            className={cn(styles.selector, className)}
            {...props}
        >
            <button
                aria-expanded={open}
                aria-haspopup="listbox"
                className={styles.trigger}
                data-control="recording-list-tag-filter-trigger"
                onClick={() => onOpenChange(!open)}
                onKeyDown={(event) => {
                    if (event.key === "ArrowDown") {
                        event.preventDefault();
                        if (open) {
                            focusOptionListItem(listRef.current, "selected");
                        } else {
                            pendingFocusRef.current = "selected";
                            onOpenChange(true);
                        }
                    } else if (event.key === "ArrowUp") {
                        event.preventDefault();
                        if (open) {
                            focusOptionListItem(listRef.current, "last");
                        } else {
                            pendingFocusRef.current = "last";
                            onOpenChange(true);
                        }
                    } else if (event.key === "Escape" && open) {
                        event.preventDefault();
                        onOpenChange(false);
                    }
                }}
                ref={triggerRef}
                type="button"
            >
                <span className={styles.label}>{selected?.label}</span>
                <span className={styles.count}>{selected?.count ?? 0}</span>
                <ChevronDown aria-hidden="true" className={styles.caret} />
            </button>
            <OptionList
                aria-label={selected?.label}
                data-list="recording-list-tag-filter-list"
                hidden={!open}
                onEscape={closeAndFocusTrigger}
                ref={listRef}
                surface="floating"
            >
                {options.map((option) => (
                    <OptionListItem
                        data-control="recording-list-tag-filter"
                        data-filter={option.value}
                        data-state={
                            option.value === value ? "selected" : "idle"
                        }
                        key={option.value}
                        onClick={() => {
                            onValueChange(option.value);
                            closeAndFocusTrigger();
                        }}
                        selected={option.value === value}
                        trailing={option.count}
                    >
                        {option.label}
                    </OptionListItem>
                ))}
            </OptionList>
        </div>
    );
}
