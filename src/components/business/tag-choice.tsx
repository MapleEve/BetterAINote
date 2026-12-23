import { Check, Pencil, X } from "lucide-react";
import type * as React from "react";

import { IconButton } from "@/components/ui/icon-button";
import { Spinner } from "@/components/ui/spinner";
import type { RecordingTag } from "@/lib/recording-tags";
import { cn } from "@/lib/utils";
import styles from "./tag-choice.module.css";
import { UserTagIcon } from "./user-tag-icon";

type TagData = Pick<RecordingTag, "color" | "icon" | "name">;

/** A tag that is on the recording, with a button to take it off. */
export function SelectedTagChip({
    disabled,
    onRemove,
    removeLabel,
    tag,
}: {
    disabled?: boolean;
    onRemove: () => void;
    removeLabel: string;
    tag: TagData;
}) {
    return (
        <span
            className={cn(styles.selected, styles[tag.color])}
            data-part="recording-tag-selected-chip"
        >
            <UserTagIcon icon={tag.icon} />
            <span className={styles.name}>{tag.name}</span>
            <IconButton
                aria-label={removeLabel}
                disabled={disabled}
                onClick={onRemove}
                size="inline"
            >
                <X aria-hidden="true" />
            </IconButton>
        </span>
    );
}

export type TagChoiceProps = Omit<
    React.ComponentProps<"button">,
    "children"
> & {
    busy?: boolean;
    /** `toggle` puts the tag on or off, `edit` opens it. */
    mode?: "toggle" | "edit";
    selected?: boolean;
    tag: TagData;
};

/** One tag of the catalogue. */
export function TagChoice({
    busy = false,
    className,
    mode = "toggle",
    selected = false,
    tag,
    ...props
}: TagChoiceProps) {
    return (
        <button
            aria-busy={busy || undefined}
            aria-pressed={mode === "toggle" ? selected : undefined}
            className={cn(styles.choice, className)}
            data-control="recording-tag-toggle"
            data-tag-color={tag.color}
            type="button"
            {...props}
        >
            {busy ? (
                <Spinner aria-hidden="true" size="xs" />
            ) : (
                <UserTagIcon icon={tag.icon} />
            )}
            <span className={styles.name}>{tag.name}</span>
            {mode === "edit" ? (
                <Pencil aria-hidden="true" />
            ) : selected ? (
                <span aria-hidden="true" className={styles.check}>
                    <Check />
                </span>
            ) : null}
        </button>
    );
}
