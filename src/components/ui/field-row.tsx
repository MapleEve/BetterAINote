import type * as React from "react";

import { cn } from "@/lib/utils";
import styles from "./field-row.module.css";

export type FieldRowProps = Omit<React.ComponentProps<"div">, "children"> & {
    children: React.ReactNode;
    description?: React.ReactNode;
    htmlFor?: string;
    name: React.ReactNode;
};

/** Labelled setting: name and explanation on the left, one control on the right. */
export function FieldRow({
    children,
    className,
    description,
    htmlFor,
    name,
    ...props
}: FieldRowProps) {
    return (
        <div
            data-slot="field-row"
            className={cn(styles.row, className)}
            {...props}
        >
            <div>
                <label className={styles.name} htmlFor={htmlFor}>
                    {name}
                </label>
                {description ? (
                    <div className={styles.description}>{description}</div>
                ) : null}
            </div>
            <div className={styles.control}>{children}</div>
        </div>
    );
}
