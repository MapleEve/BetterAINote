import type * as React from "react";

import { cn } from "@/lib/utils";
import styles from "./badge.module.css";

export type BadgeTone = "neu" | "ok" | "warn" | "err" | "info";

export type BadgeProps = React.ComponentProps<"span"> & {
    size?: "md" | "lg";
    tone?: BadgeTone;
};

export function Badge({
    className,
    size = "md",
    tone = "neu",
    ...props
}: BadgeProps) {
    return (
        <span
            data-slot="badge"
            data-tone={tone}
            className={cn(
                styles.badge,
                styles[tone],
                size === "lg" && styles.lg,
                className,
            )}
            {...props}
        />
    );
}

/** A badge that reports the state of a recording, a sync or a job. */
export function StatusPill({
    children,
    className,
    tone = "neu",
    ...props
}: BadgeProps) {
    return (
        <Badge
            tone={tone}
            className={cn(tone === "warn" && styles.pulse, className)}
            {...props}
        >
            <span aria-hidden="true" className={styles.dot} />
            <span>{children}</span>
        </Badge>
    );
}
