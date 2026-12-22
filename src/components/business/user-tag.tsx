import type * as React from "react";

import { PlusGlyph } from "@/components/icons/glyphs";
import type { RecordingTag } from "@/lib/recording-tags";
import { cn } from "@/lib/utils";
import styles from "./user-tag.module.css";
import { UserTagIcon } from "./user-tag-icon";

type UserTagData = Pick<RecordingTag, "color" | "icon" | "name">;

export function UserTag({
    children,
    className,
    tag,
    ...props
}: React.ComponentProps<"span"> & {
    /** Replaces the plain name, for example with a highlighted match. */
    children?: React.ReactNode;
    tag: UserTagData;
}) {
    return (
        <span
            data-slot="user-tag"
            data-tag-color={tag.color}
            data-tag-icon={tag.icon}
            className={cn(styles.tag, styles[tag.color], className)}
            {...props}
        >
            <UserTagIcon icon={tag.icon} />
            <span className={styles.label}>{children ?? tag.name}</span>
        </span>
    );
}

/** The same chip as a control, for example to open the tag manager. */
export function UserTagButton({
    className,
    tag,
    ...props
}: Omit<React.ComponentProps<"button">, "children"> & { tag: UserTagData }) {
    return (
        <button
            data-slot="user-tag"
            data-tag-color={tag.color}
            data-tag-icon={tag.icon}
            type="button"
            className={cn(
                styles.tag,
                styles[tag.color],
                styles.control,
                className,
            )}
            {...props}
        >
            <UserTagIcon icon={tag.icon} />
            <span className={styles.label}>{tag.name}</span>
        </button>
    );
}

export function UserTagOverflow({
    className,
    count,
    ...props
}: Omit<React.ComponentProps<"span">, "children"> & { count: number }) {
    return (
        <span
            data-slot="user-tag-overflow"
            className={cn(styles.dashed, className)}
            {...props}
        >
            +{count}
        </span>
    );
}

export function UserTagOverflowButton({
    className,
    count,
    ...props
}: Omit<React.ComponentProps<"button">, "children"> & { count: number }) {
    return (
        <button
            data-slot="user-tag-overflow"
            type="button"
            className={cn(styles.dashed, className)}
            {...props}
        >
            +{count}
        </button>
    );
}

export function UserTagAddButton({
    children,
    className,
    ...props
}: React.ComponentProps<"button">) {
    return (
        <button
            data-slot="user-tag-add"
            type="button"
            className={cn(styles.dashed, styles.add, className)}
            {...props}
        >
            <PlusGlyph />
            <span>{children}</span>
        </button>
    );
}
