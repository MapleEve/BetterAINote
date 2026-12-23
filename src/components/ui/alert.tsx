import type * as React from "react";

import { cn } from "@/lib/utils";
import styles from "./alert.module.css";

type AlertVariant =
    | "default"
    | "destructive"
    | "destructiveSoft"
    | "destructiveSoftNeutral"
    | "statusError"
    | "warningSoft";
type AlertDensity = "default" | "compact" | "comfortable" | "spacious";
type AlertLayout = "default" | "centered" | "inline";

const TONES: Record<AlertVariant, string | undefined> = {
    default: undefined,
    destructive: styles.danger,
    destructiveSoft: styles.danger,
    destructiveSoftNeutral: styles.danger,
    statusError: styles.danger,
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
    density = "default",
    ...props
}: React.ComponentProps<"div"> & { density?: "default" }) {
    return (
        <div
            data-slot="alert-title"
            data-density={density}
            className={cn(styles.title, className)}
            {...props}
        />
    );
}

export function AlertDescription({
    className,
    density = "default",
    ...props
}: React.ComponentProps<"div"> & {
    density?: "default" | "compact" | "comfortable";
}) {
    return (
        <div
            data-slot="alert-description"
            data-density={density}
            className={cn(styles.description, className)}
            {...props}
        />
    );
}
