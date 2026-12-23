import type * as React from "react";

import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import styles from "./settings-pane.module.css";

/** The one scrolling column to the right of the rail. */
export function SettingsPane({
    children,
    className,
    description,
    title,
    titleId,
    titleLevel = 3,
    ...props
}: Omit<React.ComponentProps<"section">, "title"> & {
    description?: React.ReactNode;
    title?: React.ReactNode;
    titleId?: string;
    titleLevel?: 2 | 3;
}) {
    const Title = titleLevel === 2 ? "h2" : "h3";
    return (
        <section
            data-slot="settings-pane"
            className={cn(styles.pane, className)}
            {...props}
        >
            {title ? (
                <Title className={styles.title} id={titleId}>
                    {title}
                </Title>
            ) : null}
            {description ? <p className={styles.lead}>{description}</p> : null}
            {children}
        </section>
    );
}

/** A titled block of rows. Anything after the rows closes the block. */
export function SettingsSection({
    children,
    className,
    description,
    headingId,
    title,
    trailing,
    ...props
}: Omit<React.ComponentProps<"section">, "title"> & {
    description?: React.ReactNode;
    headingId: string;
    title: React.ReactNode;
    /** Save state or a refresh button, beside the heading. */
    trailing?: React.ReactNode;
}) {
    return (
        <section
            aria-labelledby={headingId}
            data-slot="settings-section"
            className={cn(styles.section, className)}
            {...props}
        >
            <header className={styles.head}>
                <div className={styles.headText}>
                    {/* Takes the focus when the row it was in is gone. */}
                    <h4 className={styles.heading} id={headingId} tabIndex={-1}>
                        {title}
                    </h4>
                    {description ? (
                        <p className={styles.description}>{description}</p>
                    ) : null}
                </div>
                {trailing}
            </header>
            {children}
        </section>
    );
}

export function SettingsDivider() {
    return <Separator className="my-3" />;
}

/** Mirrors a pane with `sections` blocks of `rows` settings. */
export function SettingsPaneSkeleton({
    className,
    label,
    rows = 2,
    sections = 2,
    ...props
}: Omit<React.ComponentProps<"section">, "children"> & {
    label: string;
    rows?: number;
    sections?: number;
}) {
    return (
        <section
            aria-busy="true"
            data-slot="settings-pane"
            className={cn(styles.pane, className)}
            {...props}
        >
            <output aria-label={label} aria-live="polite" className="sr-only">
                {label}
            </output>
            <Skeleton className="mb-6 h-[18px] w-32" />
            {Array.from({ length: sections }, (_, section) => (
                <div
                    className={styles.section}
                    // biome-ignore lint/suspicious/noArrayIndexKey: identical placeholders never move.
                    key={section}
                >
                    <Skeleton className="mb-2.5 h-4 w-28" />
                    <Skeleton className="mb-3 h-3 w-3/4" />
                    {Array.from({ length: rows }, (_, row) => (
                        <div
                            className={styles.skeletonRow}
                            // biome-ignore lint/suspicious/noArrayIndexKey: identical placeholders never move.
                            key={row}
                        >
                            <div>
                                <Skeleton className="mb-2 h-3 w-28" />
                                <Skeleton className="h-2.5 w-56" />
                            </div>
                            <Skeleton className="h-[30px] w-[120px]" />
                        </div>
                    ))}
                </div>
            ))}
        </section>
    );
}
