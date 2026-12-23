import type * as React from "react";

import { cn } from "@/lib/utils";
import styles from "./count-badge.module.css";

export type CountBadgeTone = "neutral" | "active" | "danger" | "void";

/** Trailing counter of a navigation row; `void` means no match. */
export function CountBadge({
    className,
    tone = "neutral",
    ...props
}: React.ComponentProps<"span"> & { tone?: CountBadgeTone }) {
    return (
        <span
            data-slot="count-badge"
            data-tone={tone}
            className={cn(styles.count, styles[tone], className)}
            {...props}
        />
    );
}
