import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import styles from "./gallery.module.css";

export function noop() {}

export function Section({
    children,
    columns = "auto",
    description,
    id,
    title,
}: {
    children: ReactNode;
    columns?: "auto" | "wide" | "full";
    description: string;
    id: string;
    title: string;
}) {
    return (
        <section className={styles.section} data-demo-section={id} id={id}>
            <header className={styles.sectionHead}>
                <h2>{title}</h2>
                <span>{description}</span>
            </header>
            <div className={cn(styles.grid, styles[columns])}>{children}</div>
        </section>
    );
}

/** `title` equals the card title in the design file, so both can be paired. */
export function Demo({
    children,
    stage = "row",
    state,
    title,
    wide = false,
}: {
    children: ReactNode;
    stage?: "row" | "column" | "canvas" | "sidebar" | "menu" | "overlay";
    state: string;
    title: string;
    wide?: boolean;
}) {
    return (
        <article
            className={cn(styles.card, wide && styles.wideCard)}
            data-demo={title}
        >
            <header className={styles.cardHead}>
                <span>{title}</span>
                <span className={styles.state}>{state}</span>
            </header>
            <div className={cn(styles.stage, styles[stage])} data-demo-stage="">
                {children}
            </div>
        </article>
    );
}
