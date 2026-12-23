import type * as React from "react";

import { StatusPill } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { ProviderCardStatus } from "./provider-card";
import styles from "./provider-detail.module.css";

/** Provider list and detail side by side; each scrolls on its own. */
export function ProviderLayout({
    children,
    className,
    compactNavigation,
    list,
    ...props
}: React.ComponentProps<"div"> & {
    /** Replaces the list when there is no room for it. */
    compactNavigation: React.ReactNode;
    list: React.ReactNode;
}) {
    return (
        <div
            data-slot="provider-layout"
            className={cn(styles.layout, className)}
            {...props}
        >
            <div className={styles.compact}>{compactNavigation}</div>
            {list}
            {children}
        </div>
    );
}

export function ProviderDetailHeader({
    name,
    status,
    summary,
    titleId,
}: {
    name: string;
    status: ProviderCardStatus;
    summary: React.ReactNode;
    titleId?: string;
}) {
    return (
        <header className={styles.header} data-slot="provider-detail-header">
            <div className={styles.text}>
                <h3 className={styles.title} id={titleId}>
                    {name}
                </h3>
                <p className={styles.summary}>{summary}</p>
            </div>
            <StatusPill
                aria-label={`${name}: ${status.label}`}
                aria-live="polite"
                busy={status.busy ?? false}
                role="status"
                size="detail"
                tone={status.tone}
            >
                {status.label}
            </StatusPill>
        </header>
    );
}

/** Rows that belong together; the last one draws no line. */
export function ProviderFields({
    children,
    label,
}: {
    children: React.ReactNode;
    /** Small caption, for example above optional fields. */
    label?: React.ReactNode;
}) {
    return (
        <div data-slot="provider-fields">
            {label ? <p className={styles.caption}>{label}</p> : null}
            {children}
        </div>
    );
}
