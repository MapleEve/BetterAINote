import type * as React from "react";

import { cn } from "@/lib/utils";
import styles from "./empty-state.module.css";

export type EmptyStateProps = Omit<
    React.ComponentProps<"div">,
    "children" | "title"
> & {
    actions?: React.ReactNode;
    description?: React.ReactNode;
    icon?: React.ReactNode;
    title: React.ReactNode;
    tone?: "neutral" | "danger" | "success";
    /**
     * `plain` sits in a pane, `inset` is a dashed well in place of a
     * list, `panel` replaces a whole panel, `popover` fills a small overlay,
     * `hint` is a closing remark without an icon.
     */
    variant?: "plain" | "inset" | "panel" | "popover" | "hint";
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
                tone !== "neutral" && styles[tone],
                className,
            )}
            {...props}
        >
            {icon ? (
                <span aria-hidden="true" className={styles.icon}>
                    {icon}
                </span>
            ) : null}
            <div className={styles.title}>{title}</div>
            {description ? (
                <div className={styles.description}>{description}</div>
            ) : null}
            {actions ? <div className={styles.actions}>{actions}</div> : null}
        </div>
    );
}
