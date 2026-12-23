import type * as React from "react";

import { cn } from "@/lib/utils";
import styles from "./field-row.module.css";

export type FieldRowProps = Omit<React.ComponentProps<"div">, "children"> & {
    children: React.ReactNode;
    description?: React.ReactNode;
    descriptionId?: string;
    /** Validation message, announced as soon as it appears. */
    error?: React.ReactNode;
    errorId?: string;
    htmlFor?: string;
    name: React.ReactNode;
    /** `field` names an upstream field in monospace, `setting` is a plain option. */
    variant?: "field" | "setting";
};

/** Labelled setting: name and explanation on the left, one control on the right. */
export function FieldRow({
    children,
    className,
    description,
    descriptionId,
    error,
    errorId,
    htmlFor,
    name,
    variant = "field",
    ...props
}: FieldRowProps) {
    return (
        <div
            data-slot="field-row"
            data-variant={variant}
            className={cn(
                styles.row,
                variant === "setting" && styles.setting,
                className,
            )}
            {...props}
        >
            <div>
                {htmlFor ? (
                    <label className={styles.name} htmlFor={htmlFor}>
                        {name}
                    </label>
                ) : (
                    <div className={styles.name}>{name}</div>
                )}
                {description ? (
                    <div className={styles.description} id={descriptionId}>
                        {description}
                    </div>
                ) : null}
            </div>
            <div className={styles.control}>{children}</div>
            {error ? (
                <div className={styles.error} id={errorId} role="alert">
                    {error}
                </div>
            ) : null}
        </div>
    );
}

/** Read-only text in the control column. */
export function FieldValue({
    className,
    ...props
}: React.ComponentProps<"div">) {
    return (
        <div
            data-slot="field-value"
            className={cn(styles.value, className)}
            {...props}
        />
    );
}

/** Short remark beside a control: a unit, or that a key is stored. */
export function FieldNote({
    className,
    ...props
}: React.ComponentProps<"span">) {
    return (
        <span
            data-slot="field-note"
            className={cn(styles.note, className)}
            {...props}
        />
    );
}
