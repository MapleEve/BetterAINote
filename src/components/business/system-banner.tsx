import type * as React from "react";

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
    const unknown = progress != null && progress.value === undefined;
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
                    <div
                        aria-label={progress.label}
                        aria-valuemax={100}
                        aria-valuemin={0}
                        aria-valuenow={progress.value}
                        aria-valuetext={
                            unknown
                                ? progress.label
                                : `${Math.round(progress.value ?? 0)}%`
                        }
                        className={cn(
                            styles.track,
                            unknown && styles.indeterminate,
                        )}
                        data-state={unknown ? "indeterminate" : "determinate"}
                        role="progressbar"
                    >
                        <span
                            className={styles.bar}
                            style={
                                unknown
                                    ? undefined
                                    : { width: `${progress.value}%` }
                            }
                        />
                    </div>
                ) : null}
            </div>
            {actions ? <div className={styles.actions}>{actions}</div> : null}
        </div>
    );
}
