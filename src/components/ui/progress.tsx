import type * as React from "react";

import { cn } from "@/lib/utils";
import styles from "./progress.module.css";

export type ProgressProps = Omit<
    React.ComponentProps<"div">,
    "aria-label" | "children"
> & {
    label: string;
    max?: number;
    size?: "md" | "sm" | "xs";
    tone?: "info" | "accent";
    /** Leave it out while the amount is unknown. */
    value?: number;
    /** Spoken instead of the percentage. */
    valueText?: string;
};

export function Progress({
    className,
    label,
    max = 100,
    size = "md",
    tone = "info",
    value,
    valueText,
    ...props
}: ProgressProps) {
    const percent =
        value === undefined || max <= 0
            ? undefined
            : Math.min(100, Math.max(0, (value / max) * 100));
    return (
        <div
            data-slot="progress"
            aria-label={label}
            aria-valuemax={max}
            aria-valuemin={0}
            aria-valuenow={percent === undefined ? undefined : value}
            aria-valuetext={
                valueText ??
                (percent === undefined ? label : `${Math.round(percent)}%`)
            }
            className={cn(
                styles.track,
                size === "sm" && styles.sm,
                size === "xs" && styles.xs,
                tone === "accent" && styles.accent,
                percent === undefined && styles.indeterminate,
                className,
            )}
            data-state={percent === undefined ? "indeterminate" : "determinate"}
            role="progressbar"
            {...props}
        >
            <span
                className={styles.bar}
                style={
                    percent === undefined ? undefined : { width: `${percent}%` }
                }
            />
        </div>
    );
}
