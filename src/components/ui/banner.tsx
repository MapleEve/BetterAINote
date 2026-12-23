import type * as React from "react";

import { cn } from "@/lib/utils";
import styles from "./banner.module.css";

export type BannerTone = "neutral" | "info" | "ok" | "warn" | "err";

export type BannerProps = Omit<React.ComponentProps<"div">, "title"> & {
    actions?: React.ReactNode;
    /** Below the description, for example a progress bar. */
    children?: React.ReactNode;
    description?: React.ReactNode;
    icon?: React.ReactNode;
    title?: React.ReactNode;
    tone?: BannerTone;
    /**
     * `card` floats in a pane, `strip` spans a panel, `compact` is a single
     * line, `note` only explains, `system` speaks for the whole app. `notice`
     * and `detail` open a settings pane and a provider detail.
     */
    variant?:
        | "card"
        | "strip"
        | "compact"
        | "note"
        | "system"
        | "notice"
        | "detail";
};

export function Banner({
    actions,
    children,
    className,
    description,
    icon,
    title,
    tone = "neutral",
    variant = "card",
    ...props
}: BannerProps) {
    return (
        <div
            data-slot="banner"
            data-tone={tone}
            data-variant={variant}
            className={cn(
                styles.banner,
                variant !== "card" && styles[variant],
                styles[tone],
                tone !== "neutral" && styles.toned,
                className,
            )}
            {...props}
        >
            {icon ? (
                <span aria-hidden="true" className={styles.icon}>
                    {icon}
                </span>
            ) : null}
            <div className={styles.body}>
                {title ? <div className={styles.title}>{title}</div> : null}
                {description ? (
                    <div className={styles.description}>{description}</div>
                ) : null}
                {children}
            </div>
            {actions ? <div className={styles.actions}>{actions}</div> : null}
        </div>
    );
}
