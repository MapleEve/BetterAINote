"use client";

import * as ToggleGroupPrimitive from "@radix-ui/react-toggle-group";
import type * as React from "react";

import { cn } from "@/lib/utils";
import styles from "./segmented-control.module.css";

export type SegmentedControlProps<T extends string> = Omit<
    React.ComponentProps<"div">,
    "children" | "defaultValue" | "dir" | "onChange"
> & {
    disabled?: boolean;
    onValueChange: (value: T) => void;
    options: ReadonlyArray<{ label: React.ReactNode; value: T }>;
    value: T;
};

/** Picks one of a few values of a setting; `SegmentedTabs` switches views. */
export function SegmentedControl<T extends string>({
    className,
    disabled,
    onValueChange,
    options,
    value,
    ...props
}: SegmentedControlProps<T>) {
    return (
        <ToggleGroupPrimitive.Root
            data-slot="segmented-control"
            className={cn(styles.group, className)}
            aria-disabled={disabled || undefined}
            disabled={disabled}
            type="single"
            value={value}
            onValueChange={(next) => {
                if (next) onValueChange(next as T);
            }}
            {...props}
        >
            {options.map((option) => (
                <ToggleGroupPrimitive.Item
                    key={option.value}
                    data-slot="segmented-control-item"
                    className={styles.item}
                    value={option.value}
                >
                    {option.label}
                </ToggleGroupPrimitive.Item>
            ))}
        </ToggleGroupPrimitive.Root>
    );
}
