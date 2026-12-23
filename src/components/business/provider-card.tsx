import type * as React from "react";

import { type BadgeTone, StatusPill } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import styles from "./provider-card.module.css";
import { SourceMark } from "./source-mark";

export type ProviderCardStatus = {
    busy?: boolean;
    label: string;
    tone: BadgeTone;
};

export type ProviderCardProps = Omit<
    React.ComponentProps<"button">,
    "children"
> & {
    /** Not reading recordings: waiting for setup, paused or signed out. */
    dimmed?: boolean;
    hint: React.ReactNode;
    name: string;
    provider: string;
    selected: boolean;
    status?: ProviderCardStatus;
};

export function ProviderCard({
    className,
    dimmed = false,
    hint,
    name,
    provider,
    selected,
    status,
    ...props
}: ProviderCardProps) {
    return (
        <button
            data-slot="provider-card"
            type="button"
            aria-pressed={selected}
            className={cn(styles.card, dimmed && styles.dimmed, className)}
            {...props}
        >
            <SourceMark label={name} provider={provider} size="card" />
            <span className={styles.meta}>
                <span className={styles.name}>{name}</span>
                <span className={styles.hint}>{hint}</span>
            </span>
            {status ? (
                <StatusPill
                    aria-label={`${name}: ${status.label}`}
                    busy={status.busy ?? false}
                    role="status"
                    size="xs"
                    tone={dimmed ? "neu" : status.tone}
                >
                    {status.label}
                </StatusPill>
            ) : null}
        </button>
    );
}

/** Column that lists the providers beside the detail of the chosen one. */
export function ProviderList({
    children,
    className,
    title,
    ...props
}: Omit<React.ComponentProps<"aside">, "title"> & { title: React.ReactNode }) {
    return (
        <aside
            data-slot="provider-list"
            className={cn(styles.list, className)}
            {...props}
        >
            <h2 className={styles.title}>{title}</h2>
            {children}
        </aside>
    );
}
