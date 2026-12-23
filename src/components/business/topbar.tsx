import type * as React from "react";
import { Fragment } from "react";

import { cn } from "@/lib/utils";
import styles from "./topbar.module.css";

export function Topbar({ className, ...props }: React.ComponentProps<"div">) {
    return (
        <div
            data-slot="topbar"
            className={cn(styles.topbar, className)}
            {...props}
        />
    );
}

/** Where the open recording sits: view, then source, then title. */
export function Breadcrumbs({
    current,
    label,
    trail,
    ...props
}: Omit<React.ComponentProps<"nav">, "children"> & {
    current: string;
    label: string;
    trail: readonly string[];
}) {
    return (
        <nav aria-label={label} className="min-w-0" {...props}>
            <ol className={styles.crumbs}>
                {trail.map((item, index) => (
                    <Fragment key={item}>
                        <li className={styles.crumb}>{item}</li>
                        <li aria-hidden="true" className={styles.separator}>
                            {index === trail.length - 1 ? "/" : "·"}
                        </li>
                    </Fragment>
                ))}
                <li aria-current="page" className={styles.current}>
                    {current}
                </li>
            </ol>
        </nav>
    );
}
