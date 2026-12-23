import type * as React from "react";

import { type BadgeTone, StatusPill } from "@/components/ui/badge";
import type { RecordingTag } from "@/lib/recording-tags";
import { cn } from "@/lib/utils";
import styles from "./recording-list-item.module.css";
import { SourceMark } from "./source-mark";
import { UserTag, UserTagOverflow } from "./user-tag";

export type RecordingListItemProps = Omit<
    React.ComponentProps<"button">,
    "children" | "title"
> & {
    durationLabel: string;
    selected?: boolean;
    source: { label: string; provider: string };
    status: { label: string; tone: BadgeTone };
    tag?: RecordingTag;
    /** Tags beyond the one shown. */
    tagOverflow?: number;
    timeLabel: string;
    title: string;
};

export function RecordingListItem({
    className,
    durationLabel,
    selected = false,
    source,
    status,
    tag,
    tagOverflow = 0,
    timeLabel,
    title,
    ...props
}: RecordingListItemProps) {
    return (
        <button
            aria-current={selected ? "true" : undefined}
            data-slot="recording-list-item"
            data-state={selected ? "selected" : "idle"}
            type="button"
            className={cn(styles.row, className)}
            {...props}
        >
            <span className={styles.body}>
                <span className={styles.title}>{title}</span>
                <span className={styles.meta}>
                    <SourceMark
                        data-part="dashboard-recording-source-mark"
                        label={source.label}
                        provider={source.provider}
                        size="mini"
                        title={source.label}
                    />
                    <span className="sr-only">{source.label}</span>
                    <span className={styles.duration}>{durationLabel}</span>
                </span>
                <span className={styles.meta}>
                    <span className={styles.time}>{timeLabel}</span>
                    <StatusPill
                        data-part="dashboard-recording-status"
                        tone={status.tone}
                    >
                        {status.label}
                    </StatusPill>
                </span>
            </span>
            {tag ? (
                <span className={styles.tags}>
                    <UserTag data-part="recording-tag-chip" tag={tag} />
                    {tagOverflow > 0 ? (
                        <UserTagOverflow
                            count={tagOverflow}
                            data-part="recording-tag-overflow"
                        />
                    ) : null}
                </span>
            ) : null}
        </button>
    );
}

/** Rows of one day or one tag under a quiet label with a hairline. */
export function RecordingListGroup({
    children,
    count,
    id,
    label,
}: {
    children: React.ReactNode;
    count: number;
    id: string;
    label: string;
}) {
    return (
        <section
            aria-labelledby={id}
            className={cn(styles.group, "flex flex-col gap-0.5")}
            data-group="recording-list"
        >
            <div className={styles.day}>
                <h3 className={styles.dayLabel} id={id}>
                    {label}
                </h3>
                <span className={styles.dayCount}>{count}</span>
                <span aria-hidden="true" className={styles.line} />
            </div>
            {children}
        </section>
    );
}
