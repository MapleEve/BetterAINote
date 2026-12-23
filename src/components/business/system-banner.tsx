import type * as React from "react";

import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import styles from "./system-banner.module.css";

export type SystemBannerProps = Omit<
    React.ComponentProps<"div">,
    "children" | "title"
> & {
    actions?: React.ReactNode;
    description: React.ReactNode;
    icon: React.ReactNode;
    /** `value` is a percentage; leave it out while the amount is unknown. */
    progress?: { label: string; value?: number } | null;
    title: React.ReactNode;
    tone: "danger" | "info" | "progress" | "warning";
};

/** Message about the whole app, for example being offline. */
export function SystemBanner({
    actions,
    className,
    description,
    icon,
    progress,
    title,
    tone,
    ...props
}: SystemBannerProps) {
    return (
        <div
            data-slot="system-banner"
            data-tone={tone}
            className={cn(styles.banner, styles[tone], className)}
            {...props}
        >
            <span aria-hidden="true" className={styles.icon}>
                {icon}
            </span>
            <div className={styles.body}>
                <div className={styles.title}>{title}</div>
                <div
                    className={cn(styles.description, progress && styles.mono)}
                >
                    {description}
                </div>
                {progress ? (
                    <Progress label={progress.label} value={progress.value} />
                ) : null}
            </div>
            {actions ? <div className={styles.actions}>{actions}</div> : null}
        </div>
    );
}
