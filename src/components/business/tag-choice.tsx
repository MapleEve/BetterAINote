import { Check, Pencil } from "lucide-react";
import type * as React from "react";

import { Spinner } from "@/components/ui/spinner";
import type { RecordingTag } from "@/lib/recording-tags";
import { cn } from "@/lib/utils";
import styles from "./tag-choice.module.css";
import { UserTagIcon } from "./user-tag-icon";

type TagData = Pick<RecordingTag, "color" | "icon" | "name">;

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
