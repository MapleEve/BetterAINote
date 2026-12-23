"use client";

import { useEffect, useRef, useState } from "react";

import { StatusPill } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { isFocusLost } from "@/lib/focus";
import { cn } from "@/lib/utils";
import { SettingsButton } from "./settings-actions";
import { SpeakerAvatar } from "./speaker-avatar";
import styles from "./speaker-profile-row.module.css";

export type SpeakerProfileRowLabels = {
    cancel: string;
    delete: string;
    /** Names the speaker, for assistive technology. */
    deleteName: string;
    name: string;
    rename: string;
    renameName: string;
    save: string;
};

export type SpeakerProfileRowProps = {
    /** This row is being saved. */
    busy: boolean;
    /** Text in the open name field when the row first renders. */
    defaultDraft?: string;
    detail: string;
    /** Another row of the same list is being saved. */
    disabled: boolean;
    inputId: string;
    labels: SpeakerProfileRowLabels;
    linked: boolean;
    name: string;
    onDelete: () => void;
    /** Resolves to whether the new name was stored. */
    onRename: (name: string) => Promise<boolean>;
    status: string;
};

/** Lets a list move the focus to a row that stays after a deletion. */
export const getSpeakerRenameId = (inputId: string) => `${inputId}-rename`;

/** One saved speaker or voiceprint; the name turns into a field on rename. */
export function SpeakerProfileRow({
    busy,
    defaultDraft,
    detail,
    disabled,
    inputId,
    labels,
    linked,
    name,
    onDelete,
    onRename,
    status,
}: SpeakerProfileRowProps) {
    const [draft, setDraft] = useState<string | null>(defaultDraft ?? null);
    const inputRef = useRef<HTMLInputElement>(null);
    const rowRef = useRef<HTMLLIElement>(null);
    const renameRef = useRef<HTMLButtonElement>(null);
    const wasEditingRef = useRef(defaultDraft !== undefined);
    const isEditing = draft !== null;

    useEffect(() => {
        if (isEditing && !wasEditingRef.current) {
            inputRef.current?.focus();
            inputRef.current?.select();
        } else if (!isEditing && wasEditingRef.current && isFocusLost()) {
            renameRef.current?.focus();
        }
        wasEditingRef.current = isEditing;
    }, [isEditing]);

    // The settings dialog closes on Escape, which would drop every draft.
    useEffect(() => {
        if (!isEditing) return;
        const cancelOnEscape = (event: KeyboardEvent) => {
            if (
                event.key !== "Escape" ||
                !(event.target instanceof Node) ||
                !rowRef.current?.contains(event.target)
            ) {
                return;
            }
            event.stopImmediatePropagation();
            // Escape first dismisses the candidates of an input method.
            if (event.isComposing || busy) return;
            event.preventDefault();
            setDraft(null);
        };
        window.addEventListener("keydown", cancelOnEscape, true);
        return () =>
            window.removeEventListener("keydown", cancelOnEscape, true);
    }, [busy, isEditing]);

    const save = async () => {
        if (draft === null || disabled || busy || !draft.trim()) return;
        // Focus stays in the row while its buttons are disabled.
        inputRef.current?.focus();
        if (await onRename(draft)) setDraft(null);
    };

    return (
        <li
            ref={rowRef}
            aria-busy={busy}
            className={styles.row}
            data-slot="speaker-profile-row"
        >
            <SpeakerAvatar fallback="#" name={name} size="row" />
            <div className={styles.meta}>
                {isEditing ? (
                    <Input
                        ref={inputRef}
                        id={inputId}
                        aria-describedby={`${inputId}-description`}
                        aria-label={labels.name}
                        // Not disabled: that would drop the focus, and Escape
                        // would then reach the dialog around this list.
                        readOnly={busy}
                        value={draft}
                        variant="sans"
                        onChange={(event) => setDraft(event.target.value)}
                        onKeyDown={(event) => {
                            if (
                                event.key === "Enter" &&
                                !event.nativeEvent.isComposing
                            ) {
                                void save();
                            }
                        }}
                    />
                ) : (
                    <span className={styles.name} title={name}>
                        {name}
                    </span>
                )}
                <span
                    className={styles.detail}
                    id={`${inputId}-description`}
                    title={detail}
                >
                    {detail}
                </span>
            </div>
            <span className={styles.status}>
                <StatusPill
                    busy={false}
                    size="sm"
                    tone={linked ? "ok" : "warn"}
                >
                    {status}
                </StatusPill>
            </span>
            <div className={styles.actions}>
                {/* Keyed, so that no button turns into another under the focus. */}
                {isEditing ? (
                    <>
                        <SettingsButton
                            key="save"
                            busy={busy}
                            disabled={disabled || busy || !draft.trim()}
                            onClick={() => void save()}
                            variant="primary"
                        >
                            {labels.save}
                        </SettingsButton>
                        <SettingsButton
                            key="cancel"
                            disabled={busy}
                            onClick={() => setDraft(null)}
                        >
                            {labels.cancel}
                        </SettingsButton>
                    </>
                ) : (
                    <>
                        <SettingsButton
                            key="rename"
                            ref={renameRef}
                            id={getSpeakerRenameId(inputId)}
                            aria-label={labels.renameName}
                            disabled={disabled || busy}
                            onClick={() => setDraft(name)}
                        >
                            {labels.rename}
                        </SettingsButton>
                        <SettingsButton
                            key="delete"
                            aria-label={labels.deleteName}
                            disabled={disabled || busy}
                            onClick={onDelete}
                        >
                            {labels.delete}
                        </SettingsButton>
                    </>
                )}
            </div>
        </li>
    );
}

export function SpeakerProfileList({
    className,
    ...props
}: React.ComponentProps<"ul">) {
    return (
        <ul
            data-slot="speaker-profile-list"
            className={cn(styles.list, className)}
            {...props}
        />
    );
}

const SKELETON_WIDTHS = ["w-1/2", "w-2/5", "w-3/5"];

export function SpeakerProfileListSkeleton({ label }: { label: string }) {
    return (
        <div className={styles.list} data-slot="speaker-profile-list">
            <output aria-label={label} className="sr-only">
                {label}
            </output>
            {SKELETON_WIDTHS.map((width) => (
                <div aria-hidden="true" className={styles.row} key={width}>
                    <Skeleton className="size-[30px]" shape="round" />
                    <Skeleton className={width} />
                    <Skeleton className="h-[11px] w-20" />
                </div>
            ))}
        </div>
    );
}
