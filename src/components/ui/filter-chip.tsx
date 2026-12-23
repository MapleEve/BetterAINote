"use client";

import * as ToggleGroupPrimitive from "@radix-ui/react-toggle-group";
import type * as React from "react";

import { cn } from "@/lib/utils";
import styles from "./filter-chip.module.css";

export type FilterChipGroupProps<T extends string> = Omit<
    React.ComponentProps<"div">,
    "defaultValue" | "dir" | "onChange"
> & {
    onValueChange: (value: T) => void;
    value: T;
};

/** A row of chips where exactly one is on. */
export function FilterChipGroup<T extends string>({
    className,
    onValueChange,
    value,
    ...props
}: FilterChipGroupProps<T>) {
    return (
        <ToggleGroupPrimitive.Root
            data-slot="filter-chip-group"
            className={cn(styles.group, className)}
            type="single"
            value={value}
            onValueChange={(next) => {
                if (next) onValueChange(next as T);
            }}
            {...props}
        />
    );
}

export type FilterChipProps = Omit<
    React.ComponentProps<typeof ToggleGroupPrimitive.Item>,
    "asChild"
> & {
    count?: number;
    /** `pill` is the rounded search scope. */
    variant?: "tab" | "pill";
};

export function FilterChip({
    children,
    className,
    count,
    variant = "tab",
    ...props
}: FilterChipProps) {
    return (
        <ToggleGroupPrimitive.Item
            data-slot="filter-chip"
            className={cn(
                styles.chip,
                variant === "pill" && styles.pill,
                className,
            )}
            {...props}
        >
            {children}
            {count === undefined ? null : (
                <span className={styles.count}>{count}</span>
            )}
        </ToggleGroupPrimitive.Item>
    );
}
