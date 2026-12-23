import type * as React from "react";

import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import styles from "./field.module.css";

/** Stacked form field; a row of settings uses `FieldRow`. */
export function Field({
    className,
    orientation = "vertical",
    ...props
}: React.ComponentProps<"div"> & {
    orientation?: "vertical" | "horizontal";
}) {
    return (
        <div
            data-slot="field"
            data-orientation={orientation}
            className={cn(styles.field, styles[orientation], className)}
            {...props}
        />
    );
}

export function FieldGroup({
    className,
    ...props
}: React.ComponentProps<"div">) {
    return (
        <div
            data-slot="field-group"
            className={cn(styles.group, className)}
            {...props}
        />
    );
}

export function FieldContent({
    className,
    ...props
}: React.ComponentProps<"div">) {
    return (
        <div
            data-slot="field-content"
            className={cn(styles.content, className)}
            {...props}
        />
    );
}

export function FieldLabel({
    className,
    ...props
}: React.ComponentProps<typeof Label>) {
    return (
        <Label
            data-slot="field-label"
            className={cn(styles.label, className)}
            {...props}
        />
    );
}

export function FieldTitle({
    className,
    ...props
}: React.ComponentProps<"div">) {
    return (
        <div
            data-slot="field-label"
            className={cn(styles.title, className)}
            {...props}
        />
    );
}

export function FieldDescription({
    className,
    ...props
}: React.ComponentProps<"p">) {
    return (
        <p
            data-slot="field-description"
            className={cn(styles.description, className)}
            {...props}
        />
    );
}
