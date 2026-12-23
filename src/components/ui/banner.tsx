import type * as React from "react";

import { cn } from "@/lib/utils";
import styles from "./banner.module.css";

export type BannerTone = "neutral" | "info" | "ok" | "warn" | "err";

export type BannerProps = Omit<
    React.ComponentProps<"div">,
    "children" | "title"
> & {
    actions?: React.ReactNode;
    description?: React.ReactNode;
    icon?: React.ReactNode;
    title: React.ReactNode;
    tone?: BannerTone;
    /**
     * `card` floats in a pane, `strip` spans a panel, `compact` is a single
     * line. `notice` and `detail` open a settings pane and a provider detail.
     */
    variant?: "card" | "strip" | "compact" | "notice" | "detail";
};

export function Banner({
    actions,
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
                <div className={styles.title}>{title}</div>
                {description ? (
                    <div className={styles.description}>{description}</div>
                ) : null}
            </div>
            {actions ? <div className={styles.actions}>{actions}</div> : null}
        </div>
    );
}
