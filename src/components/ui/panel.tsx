import type * as React from "react";

import { cn } from "@/lib/utils";
import styles from "./panel.module.css";

/** Solid paper surface: `list` for the library column, `content` for detail panels. */
export function Panel({
    className,
    variant = "content",
    ...props
}: React.ComponentProps<"section"> & { variant?: "list" | "content" }) {
    return (
        <section
            data-slot="panel"
            data-variant={variant}
            className={cn(styles.panel, styles[variant], className)}
            {...props}
        />
    );
}

export function PanelHeader({
    className,
    ...props
}: React.ComponentProps<"div">) {
    return (
        <div
            data-slot="panel-header"
            className={cn(styles.header, className)}
            {...props}
        />
    );
}

export function PanelScroll({
    className,
    ...props
}: React.ComponentProps<"div">) {
    return (
        <div
            data-slot="panel-scroll"
            className={cn(styles.scroll, className)}
            {...props}
        />
    );
}

/** Detail column on desktop; opaque floating sheet below 861px. */
export function DetailSheet({
    className,
    ...props
}: React.ComponentProps<"section">) {
    return (
        <section
            data-slot="detail-sheet"
            className={cn(styles.sheet, className)}
            {...props}
        />
    );
}
