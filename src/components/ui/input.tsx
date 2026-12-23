import type * as React from "react";
import { cn } from "@/lib/utils";
import styles from "./input.module.css";

export type InputProps = React.ComponentProps<"input"> & {
    /** Spaces out the dots of a hidden value. */
    masked?: boolean;
    /** `mono` for identifiers and addresses, `sans` for names, `title` for the recording title, `compact` for a popover. */
    variant?: "mono" | "sans" | "title" | "compact";
};

export function Input({
    className,
    masked = false,
    variant = "mono",
    ...props
}: InputProps) {
    return (
        <input
            data-slot="input"
            data-variant={variant}
            className={cn(
                styles.input,
                variant !== "mono" && styles[variant],
                masked && styles.masked,
                className,
            )}
            {...props}
        />
    );
}
