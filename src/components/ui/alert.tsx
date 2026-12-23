import type * as React from "react";

import { cn } from "@/lib/utils";
import styles from "./alert.module.css";

type AlertVariant = "default" | "destructive" | "warningSoft";
type AlertDensity = "default" | "compact" | "spacious";
type AlertLayout = "default" | "centered" | "inline";

const TONES: Record<AlertVariant, string | undefined> = {
    default: undefined,
    destructive: styles.danger,
    warningSoft: styles.warning,
};

/** Free-form message; prefer `Banner` when a title and a sentence are enough. */
export function Alert({
    className,
    density = "default",
    layout = "default",
    variant = "default",
    ...props
}: React.ComponentProps<"div"> & {
    density?: AlertDensity;
    layout?: AlertLayout;
    variant?: AlertVariant;
}) {
    return (
        <div
            data-slot="alert"
            data-density={density}
            data-layout={layout}
            role="alert"
            className={cn(styles.alert, TONES[variant], className)}
            {...props}
        />
    );
}

export function AlertTitle({
    className,
    ...props
}: React.ComponentProps<"div">) {
    return (
        <div
            data-slot="alert-title"
            className={cn(styles.title, className)}
            {...props}
        />
    );
}

export function AlertDescription({
    className,
    ...props
}: React.ComponentProps<"div">) {
    return (
        <div
            data-slot="alert-description"
            className={cn(styles.description, className)}
            {...props}
        />
    );
}
