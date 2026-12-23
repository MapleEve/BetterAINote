import { File, ListFilter, MessageSquare, Tag, User } from "lucide-react";
import type * as React from "react";

import type { RecordingTag } from "@/lib/recording-tags";
import { cn } from "@/lib/utils";
import { SearchHighlight } from "./search-highlight";
import styles from "./search-result-row.module.css";
import { UserTag } from "./user-tag";

const ICONS = {
    recording: MessageSquare,
    speaker: User,
    tag: Tag,
    transcript: File,
};

export type SearchResultKind = keyof typeof ICONS;

export type SearchResultRowProps = Omit<
    React.ComponentProps<"button">,
    "children" | "title"
> & {
    /** The keyboard selection. */
    active?: boolean;
    kind: SearchResultKind;
    meta?: string;
    query: string;
    /** Shows the title as a tag. */
    tag?: Pick<RecordingTag, "color" | "icon"> | null;
    title: string;
    /** What a click does: `filter` narrows the list, `none` does nothing. */
    trailing:
        | { type: "open"; time?: string | null }
        | { type: "filter"; label: string }
        | { type: "none"; label: string };
};

export function SearchResultRow({
    active = false,
    className,
    kind,
    meta,
    query,
    tag,
    title,
    trailing,
    ...props
}: SearchResultRowProps) {
    const Icon = ICONS[kind];
    const label = <SearchHighlight query={query} text={title} />;
    return (
        <button
            data-slot="search-result"
            data-result-type={kind}
            aria-disabled={trailing.type === "none"}
            aria-selected={active}
            className={cn(styles.row, className)}
            role="option"
            type="button"
            {...props}
        >
            <span aria-hidden="true" className={styles.icon}>
                <Icon />
            </span>
            <span className={styles.body}>
                {tag ? (
                    <UserTag
                        className={styles.tag}
                        tag={{ ...tag, name: title }}
                    >
                        {label}
                    </UserTag>
                ) : (
                    <span className={styles.title}>{label}</span>
                )}
                {meta ? (
                    <span
                        className={styles.meta}
                        data-part="search-result-meta"
                    >
                        <SearchHighlight query={query} text={meta} />
                    </span>
                ) : null}
            </span>
            {trailing.type === "open" ? (
                trailing.time ? (
                    <span
                        className={styles.time}
                        data-part="search-result-time"
                    >
                        {trailing.time}
                    </span>
                ) : null
            ) : (
                <span
                    aria-hidden={trailing.type === "filter"}
                    className={styles.action}
                    data-part="search-result-action"
                >
                    {trailing.label}
                    {trailing.type === "filter" ? <ListFilter /> : null}
                </span>
            )}
        </button>
    );
}
