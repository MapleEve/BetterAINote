import type * as React from "react";

import { cn } from "@/lib/utils";
import styles from "./spinner.module.css";

export function Spinner({
    className,
    size = "md",
    tone = "current",
    ...props
}: React.ComponentProps<"span"> & {
    /** `line` is the thin one inside a banner icon. */ size?:
        | "md"
        | "sm"
        | "xs"
        | "line";
    /** `accent` shows a faint full ring behind the moving part. */
    tone?: "current" | "accent";
}) {
    return (
        <span
            data-slot="spinner"
            className={cn(
                styles.spinner,
                size !== "md" && styles[size],
                tone === "accent" && styles.accent,
                className,
            )}
            {...props}
        />
    );
}
