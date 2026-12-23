import type * as React from "react";

import { cn } from "@/lib/utils";
import styles from "./setup-card.module.css";

/** The one card of the first-run setup, under the app mark. */
export function SetupCard({
    children,
    className,
    description,
    descriptionId,
    progress,
    title,
    titleId,
    ...props
}: Omit<React.ComponentProps<"section">, "title"> & {
    description: React.ReactNode;
    descriptionId?: string;
    progress: React.ReactNode;
    title: React.ReactNode;
    titleId?: string;
}) {
    return (
        <div className={styles.column}>
            {/* biome-ignore lint/performance/noImgElement: the brand mark is a fixed local asset. */}
            <img
                alt="BetterAINote"
                className={styles.mark}
                src="/assets/logo-mark-steel.svg"
            />
            <section
                aria-describedby={descriptionId}
                aria-labelledby={titleId}
                data-slot="setup-card"
                className={cn(styles.card, className)}
                {...props}
            >
                {progress}
                <h1 className={styles.title} id={titleId}>
                    {title}
                </h1>
                <p className={styles.description} id={descriptionId}>
                    {description}
                </p>
                {children}
            </section>
        </div>
    );
}

/** Remark under the content of a step. */
export function SetupNote({ className, ...props }: React.ComponentProps<"p">) {
    return (
        <p
            data-slot="setup-note"
            className={cn(styles.note, className)}
            {...props}
        />
    );
}
