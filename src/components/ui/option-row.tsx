"use client";

import * as ToggleGroupPrimitive from "@radix-ui/react-toggle-group";
import type * as React from "react";

import { cn } from "@/lib/utils";
import styles from "./option-row.module.css";

export type OptionRowGroupProps = Omit<
    React.ComponentProps<"div">,
    "defaultValue" | "dir" | "onChange"
> & {
    disabled?: boolean;
    /** Called with an empty string when the chosen row is pressed again. */
    onValueChange: (value: string) => void;
    value: string;
};

/** A column of one-line options where at most one is chosen. */
export function OptionRowGroup({ className, ...props }: OptionRowGroupProps) {
    return (
        <ToggleGroupPrimitive.Root
            data-slot="option-row-group"
            className={cn(styles.group, className)}
            orientation="vertical"
            type="single"
            {...props}
        />
    );
}

export function OptionRow({
    children,
    className,
    media,
    ...props
}: Omit<React.ComponentProps<typeof ToggleGroupPrimitive.Item>, "asChild"> & {
    media?: React.ReactNode;
}) {
    return (
        <ToggleGroupPrimitive.Item
            data-slot="option-row"
            className={cn(styles.row, className)}
            {...props}
        >
            {media}
            <span>{children}</span>
        </ToggleGroupPrimitive.Item>
    );
}
