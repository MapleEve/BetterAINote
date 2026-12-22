import { ChevronDown } from "lucide-react";
import type * as React from "react";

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
}: Omit<React.ComponentProps<"div">, "children" | "onChange"> & {
    onOpenChange: (open: boolean) => void;
    onValueChange: (value: T) => void;
    open: boolean;
    options: readonly TagSelectorOption<T>[];
    value: T;
}) {
    const selected =
        options.find((option) => option.value === value) ?? options[0];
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
                type="button"
            >
                <span className={styles.label}>{selected?.label}</span>
                <span className={styles.count}>{selected?.count ?? 0}</span>
                <ChevronDown aria-hidden="true" className={styles.caret} />
            </button>
            <div
                className={styles.list}
                data-list="recording-list-tag-filter-list"
                hidden={!open}
                role="listbox"
            >
                {options.map((option) => (
                    <button
                        aria-selected={option.value === value}
                        className={styles.option}
                        data-control="recording-list-tag-filter"
                        data-filter={option.value}
                        data-state={
                            option.value === value ? "selected" : "idle"
                        }
                        key={option.value}
                        onClick={() => {
                            onValueChange(option.value);
                            onOpenChange(false);
                        }}
                        role="option"
                        type="button"
                    >
                        <span className={styles.label}>{option.label}</span>
                        <span className={styles.count}>{option.count}</span>
                    </button>
                ))}
            </div>
        </div>
    );
}
