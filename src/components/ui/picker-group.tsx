"use client";

import * as ToggleGroupPrimitive from "@radix-ui/react-toggle-group";
import type * as React from "react";

import { cn } from "@/lib/utils";
import styles from "./picker-group.module.css";

export type PickerGroupProps<T extends string> = Omit<
    React.ComponentProps<"div">,
    "children" | "defaultValue" | "dir" | "onChange"
> & {
    disabled?: boolean;
    /** `color` paints a swatch, `icon` fills a tile. */
    items: {
        className?: string;
        color?: string;
        icon?: React.ReactNode;
        label: string;
        value: T;
    }[];
    onValueChange: (value: T) => void;
    /** `wrap` flows inline, `grid` aligns six icon tiles per row. */
    layout?: "wrap" | "grid";
    /** `sm` sits in a form row, `md` in a card of its own. */
    size?: "md" | "sm";
    value: T;
};

/** Small colour swatches or icon tiles where exactly one is chosen. */
export function PickerGroup<T extends string>({
    className,
    disabled,
    items,
    layout = "wrap",
    onValueChange,
    size = "sm",
    value,
    ...props
}: PickerGroupProps<T>) {
    return (
        <ToggleGroupPrimitive.Root
            data-slot="picker-group"
            className={cn(
                styles.group,
                styles[layout],
                size === "md" && styles.md,
                className,
            )}
            disabled={disabled}
            onValueChange={(next) => {
                if (next) onValueChange(next as T);
            }}
            type="single"
            value={value}
            {...props}
        >
            {items.map((item) => (
                <ToggleGroupPrimitive.Item
                    aria-label={item.label}
                    className={cn(
                        item.color ? styles.swatch : styles.tile,
                        item.className,
                    )}
                    data-value={item.value}
                    key={item.value}
                    style={
                        item.color
                            ? ({
                                  "--swatch": item.color,
                              } as React.CSSProperties)
                            : undefined
                    }
                    value={item.value}
                >
                    {item.icon}
                </ToggleGroupPrimitive.Item>
            ))}
        </ToggleGroupPrimitive.Root>
    );
}
