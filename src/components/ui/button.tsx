import { Slot, Slottable } from "@radix-ui/react-slot";
import type * as React from "react";

import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import styles from "./button.module.css";

export type ButtonVariant =
    | "primary"
    | "neutral"
    | "glass"
    | "ghost"
    | "danger"
    | "ghost-danger"
    | "link";
/** `field` lines up with a compact input next to it. */
export type ButtonSize = "md" | "sm" | "field";
export type ButtonStatus = "idle" | "loading" | "success" | "error";

export type ButtonProps = React.ComponentProps<"button"> & {
    asChild?: boolean;
    /** Fills the width of its container. */
    block?: boolean;
    /** Monospace label for short numeric values such as playback speed. */
    mono?: boolean;
    /** `sm` keeps the icon behind a short label, as in a popover footer. */
    iconSize?: "md" | "sm";
    size?: ButtonSize;
    status?: ButtonStatus;
    variant?: ButtonVariant;
};

export function Button({
    asChild = false,
    block = false,
    children,
    className,
    iconSize = "md",
    mono = false,
    size = "md",
    status = "idle",
    variant = "primary",
    ...props
}: ButtonProps) {
    const Comp = asChild ? Slot : "button";
    return (
        <Comp
            data-slot="button"
            data-variant={variant}
            data-size={size}
            data-status={status === "idle" ? undefined : status}
            aria-busy={status === "loading" ? true : undefined}
            className={cn(
                styles.button,
                styles[variant],
                size !== "md" && styles[size],
                block && styles.block,
                iconSize === "sm" && styles.smallIcon,
                mono && styles.mono,
                status === "success" && styles.success,
                status === "error" && styles.error,
                className,
            )}
            {...props}
        >
            {status === "loading" ? (
                <Spinner aria-hidden="true" size="sm" />
            ) : null}
            <Slottable>{children}</Slottable>
        </Comp>
    );
}
