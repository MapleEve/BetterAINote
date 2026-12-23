import type * as React from "react";

import { cn } from "@/lib/utils";
import styles from "./card.module.css";

/** Raised paper surface for a self-contained block. */
export function Card({
    className,
    hasNoPadding = false,
    variant = "default",
    ...props
}: React.ComponentProps<"div"> & {
    hasNoPadding?: boolean;
    variant?: "default";
}) {
    return (
        <div
            data-slot="card"
            data-variant={variant}
            className={cn(
                styles.card,
                !hasNoPadding && styles.padded,
                className,
            )}
            {...props}
        />
    );
}

export function CardHeader({
    className,
    ...props
}: React.ComponentProps<"div">) {
    return (
        <div
            data-slot="card-header"
            className={cn(styles.header, className)}
            {...props}
        />
    );
}

export function CardTitle({
    className,
    ...props
}: React.ComponentProps<"div">) {
    return (
        <div
            data-slot="card-title"
            className={cn(styles.title, className)}
            {...props}
        />
    );
}

export function CardDescription({
    className,
    ...props
}: React.ComponentProps<"div">) {
    return (
        <div
            data-slot="card-description"
            className={cn(styles.description, className)}
            {...props}
        />
    );
}

export function CardAction({
    className,
    ...props
}: React.ComponentProps<"div">) {
    return (
        <div
            data-slot="card-action"
            className={cn(styles.action, className)}
            {...props}
        />
    );
}

export function CardContent({
    className,
    ...props
}: React.ComponentProps<"div">) {
    return (
        <div
            data-slot="card-content"
            className={cn(styles.content, className)}
            {...props}
        />
    );
}

export function CardFooter({
    className,
    ...props
}: React.ComponentProps<"div">) {
    return (
        <div
            data-slot="card-footer"
            className={cn(styles.footer, className)}
            {...props}
        />
    );
}
