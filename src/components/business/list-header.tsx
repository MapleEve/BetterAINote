import type * as React from "react";
import { cn } from "@/lib/utils";
import styles from "./list-header.module.css";

/** Title of the library column with the number of matches. */
export function ListTitle({
    children,
    count,
}: {
    children: React.ReactNode;
    count: React.ReactNode;
}) {
    return (
        <div className="flex items-center gap-2.5">
            <h2 className={styles.title}>{children}</h2>
            <span
                className={styles.count}
                data-part="dashboard-recording-list-count"
            >
                {count}
            </span>
        </div>
    );
}

/** Names the current grouping next to the control that switches it. */
export function ListModeBar({
    children,
    count,
    label,
}: {
    children: React.ReactNode;
    count: React.ReactNode;
    label: string;
}) {
    return (
        <div
            className={cn(
                styles.bar,
                "mt-2 flex min-w-0 items-center justify-between gap-2.5",
            )}
            data-panel="dashboard-recording-list-mode"
        >
            <div className="flex shrink-0 items-center gap-1.5 whitespace-nowrap">
                <span className={styles.mode}>{label}</span>
                <span className={styles.modeCount}>{count}</span>
            </div>
            {children}
        </div>
    );
}
