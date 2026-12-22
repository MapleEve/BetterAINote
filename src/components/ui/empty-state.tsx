import type * as React from "react";

import { cn } from "@/lib/utils";
import styles from "./empty-state.module.css";

export type EmptyStateProps = Omit<
    React.ComponentProps<"div">,
    "children" | "title"
> & {
    actions?: React.ReactNode;
    description?: React.ReactNode;
    icon: React.ReactNode;
    title: React.ReactNode;
    tone?: "neutral" | "danger";
    /** `plain` sits in a pane, `inset` is a dashed well, `panel` replaces a whole panel. */
    variant?: "plain" | "inset" | "panel";
};

export function EmptyState({
    actions,
    className,
    description,
    icon,
    title,
    tone = "neutral",
    variant = "plain",
    ...props
}: EmptyStateProps) {
    return (
        <div
            data-slot="empty-state"
            data-variant={variant}
            data-tone={tone}
            className={cn(
                styles.state,
                variant !== "plain" && styles[variant],
                tone === "danger" && styles.danger,
                className,
            )}
            {...props}
        >
            <span aria-hidden="true" className={styles.icon}>
                {icon}
            </span>
            <div className={styles.title}>{title}</div>
            {description ? (
                <div className={styles.description}>{description}</div>
            ) : null}
            {actions ? <div className={styles.actions}>{actions}</div> : null}
        </div>
    );
}
