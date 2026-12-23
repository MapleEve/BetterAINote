import type * as React from "react";
import { cn } from "@/lib/utils";
import styles from "./input.module.css";

export type InputProps = React.ComponentProps<"input"> & {
    /** `mono` for identifiers and addresses, `sans` for names, `title` for the recording title, `compact` for a popover. */
    variant?: "mono" | "sans" | "title" | "compact";
};

export function Input({ className, variant = "mono", ...props }: InputProps) {
    return (
        <input
            data-slot="input"
            data-variant={variant}
            className={cn(
                styles.input,
                variant !== "mono" && styles[variant],
                className,
            )}
            {...props}
        />
    );
}
