import type * as React from "react";

import { Banner } from "@/components/ui/banner";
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

const BANNER_TONE = {
    danger: "err",
    info: "info",
    progress: "info",
    warning: "warn",
} as const;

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
        <Banner
            actions={actions}
            className={cn(tone === "progress" && styles.progress, className)}
            data-slot="system-banner"
            description={
                progress ? (
                    <span className={styles.mono}>{description}</span>
                ) : (
                    description
                )
            }
            icon={icon}
            title={title}
            tone={BANNER_TONE[tone]}
            variant="system"
            {...props}
        >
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
        </Banner>
    );
}
