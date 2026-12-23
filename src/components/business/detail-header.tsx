import type * as React from "react";
import styles from "./detail-header.module.css";

/** Title row of the open recording; `actions` are its controls. */
export function DetailHeader({
    actions,
    leading,
    localBadge,
    title,
    ...props
}: Omit<React.ComponentProps<"div">, "children" | "title"> & {
    actions?: React.ReactNode;
    leading?: React.ReactNode;
    localBadge?: { description: string; label: string } | null;
    title: string;
}) {
    return (
        <div
            data-slot="detail-header"
            className="relative flex items-center gap-2.5 px-1 pt-1"
            {...props}
        >
            {leading}
            <h2 className={styles.title} data-part="detail-header-title">
                {title}
            </h2>
            {localBadge ? (
                <span
                    className={styles.local}
                    data-part="detail-header-local-badge"
                    title={localBadge.description}
                >
                    {localBadge.label}
                </span>
            ) : null}
            {actions}
        </div>
    );
}
