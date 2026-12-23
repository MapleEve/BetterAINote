import { Check, CircleAlert, Plus, Trash2, X } from "lucide-react";
import { type ReactNode, type Ref, useId } from "react";

import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { PopoverFooter } from "@/components/ui/popover-footer";
import { isComposingKey } from "@/lib/ime";
import type {
    RecordingTag,
    RecordingTagColor,
    RecordingTagIcon,
} from "@/lib/recording-tags";
import { SelectedTagChip, TagChoice } from "./tag-choice";
import { TagLookPicker, type TagLookPickerProps } from "./tag-look-picker";
import styles from "./tag-manager-panel.module.css";

export type TagDraft = {
    color: RecordingTagColor;
    icon: RecordingTagIcon;
    name: string;
};

export type TagManagerPanelLabels = TagLookPickerProps["labels"] & {
    add: string;
    addAria: string;
    allTags: string;
    cancel: string;
    close: string;
    deleteTag: string;
    editCatalog: string;
    editTag: (name: string) => string;
    emptyDescription: string;
    emptyTitle: string;
    finishEditing: string;
    name: string;
    namePlaceholder: string;
    newTag: string;
    noneSelected: string;
    removeTag: (name: string) => string;
    retry: string;
    save: string;
    saving: string;
    selected: string;
};

export type TagManagerPanelProps = {
    draft: TagDraft;
    error?: { message: string; onRetry?: () => void } | null;
    labels: TagManagerPanelLabels;
    maxNameLength: number;
    nameInputRef?: Ref<HTMLInputElement>;
    onCancel: () => void;
    onClose: () => void;
    onDraftChange: (change: Partial<TagDraft>) => void;
    onSubmit: () => void;
    /**
     * Something is being saved and everything is locked: either the form or the
     * tag with this id.
     */
    pending?: { submitting: boolean; tagId?: string | null } | null;
    state?: string;
    submittable: boolean;
    title: string;
    titleId?: string;
} & (
    | {
          available: RecordingTag[];
          editingCatalog: boolean;
          onEditTag: (tag: RecordingTag) => void;
          onToggleEditing: () => void;
          onToggleTag: (tag: RecordingTag) => void;
          selected: RecordingTag[];
          view: "manage";
      }
    | { onDelete: () => void; view: "edit" }
    | { deleteName: string; deleteText: string; view: "delete" }
);

function Section({
    action,
    children,
    label,
}: {
    action?: ReactNode;
    children: ReactNode;
    label: string;
}) {
    const id = useId();
    return (
        <section aria-labelledby={id} className={styles.section}>
            <div className={styles.sectionHead}>
                <span className={styles.sectionLabel} id={id}>
                    {label}
                </span>
                {action}
            </div>
            {children}
        </section>
    );
}

export function TagManagerPanel(props: TagManagerPanelProps) {
    const {
        draft,
        error,
        labels,
        maxNameLength,
        nameInputRef,
        onCancel,
        onClose,
        onDraftChange,
        onSubmit,
        pending,
        state,
        submittable,
        title,
        titleId,
        view,
    } = props;
    const busy = pending != null;
    const submitStatus = pending?.submitting ? "loading" : "idle";

    const nameInput = (
        <Input
            aria-label={labels.name}
            data-control={
                view === "manage"
                    ? "recording-tag-create-name"
                    : "recording-tag-edit-name"
            }
            disabled={busy}
            maxLength={maxNameLength}
            onChange={(event) => onDraftChange({ name: event.target.value })}
            onKeyDown={(event) => {
                // Enter also confirms text in an input method.
                if (event.key !== "Enter" || isComposingKey(event)) {
                    return;
                }
                event.preventDefault();
                onSubmit();
            }}
            placeholder={labels.namePlaceholder}
            ref={nameInputRef}
            value={draft.name}
            variant="compact"
        />
    );
    const look = (
        <TagLookPicker
            color={draft.color}
            disabled={busy}
            icon={draft.icon}
            labels={labels}
            onColorChange={(color) => onDraftChange({ color })}
            onIconChange={(icon) => onDraftChange({ icon })}
            variant={view === "edit" ? "cards" : "rows"}
        />
    );

    return (
        <div
            aria-busy={busy || undefined}
            className={styles.panel}
            data-panel="recording-tag-manager"
            data-state={state}
            data-view={view}
        >
            <header className={styles.head}>
                <span className={styles.title} id={titleId}>
                    {title}
                </span>
                <IconButton
                    aria-label={labels.close}
                    disabled={busy}
                    onClick={onClose}
                    size="dismiss"
                >
                    <X aria-hidden="true" />
                </IconButton>
            </header>
            <div className={styles.body}>
                {props.view === "delete" ? (
                    <Banner
                        icon={<CircleAlert />}
                        title={
                            <>
                                <strong>{props.deleteName}</strong>{" "}
                                {props.deleteText}
                            </>
                        }
                        tone="err"
                        variant="confirm"
                    />
                ) : null}
                {error ? (
                    <Banner
                        actions={
                            error.onRetry ? (
                                <Button
                                    disabled={busy}
                                    onClick={error.onRetry}
                                    size="sm"
                                    type="button"
                                    variant="ghost"
                                >
                                    {labels.retry}
                                </Button>
                            ) : null
                        }
                        icon={<CircleAlert />}
                        role="alert"
                        title={error.message}
                        tone="err"
                        variant="inline"
                    />
                ) : null}
                {props.view === "manage" ? (
                    props.available.length === 0 ? (
                        <div
                            className={styles.empty}
                            data-part="recording-tag-manager-empty"
                        >
                            <p className={styles.emptyTitle}>
                                {labels.emptyTitle}
                            </p>
                            <p className={styles.emptyText}>
                                {labels.emptyDescription}
                            </p>
                        </div>
                    ) : (
                        <>
                            <Section label={labels.selected}>
                                <div className={styles.tags}>
                                    {props.selected.length === 0 ? (
                                        <span className={styles.none}>
                                            {labels.noneSelected}
                                        </span>
                                    ) : (
                                        props.selected.map((tag) => (
                                            <SelectedTagChip
                                                disabled={busy}
                                                key={tag.id}
                                                onRemove={() =>
                                                    props.onToggleTag(tag)
                                                }
                                                removeLabel={labels.removeTag(
                                                    tag.name,
                                                )}
                                                tag={tag}
                                            />
                                        ))
                                    )}
                                </div>
                            </Section>
                            <Section
                                action={
                                    <Button
                                        data-control="recording-tag-catalog-edit"
                                        disabled={busy}
                                        onClick={props.onToggleEditing}
                                        type="button"
                                        variant="link"
                                    >
                                        {props.editingCatalog
                                            ? labels.finishEditing
                                            : labels.editCatalog}
                                    </Button>
                                }
                                label={labels.allTags}
                            >
                                <div className={styles.tags}>
                                    {props.available.map((tag) => (
                                        <TagChoice
                                            aria-label={
                                                props.editingCatalog
                                                    ? labels.editTag(tag.name)
                                                    : undefined
                                            }
                                            busy={
                                                !pending?.submitting &&
                                                pending?.tagId === tag.id
                                            }
                                            data-tag-id={tag.id}
                                            disabled={busy}
                                            key={tag.id}
                                            mode={
                                                props.editingCatalog
                                                    ? "edit"
                                                    : "toggle"
                                            }
                                            onClick={() =>
                                                props.editingCatalog
                                                    ? props.onEditTag(tag)
                                                    : props.onToggleTag(tag)
                                            }
                                            selected={props.selected.some(
                                                (item) => item.id === tag.id,
                                            )}
                                            tag={tag}
                                        />
                                    ))}
                                </div>
                            </Section>
                        </>
                    )
                ) : null}
                {view === "manage" ? (
                    <Section label={labels.newTag}>
                        <div className={styles.create}>
                            {nameInput}
                            <Button
                                aria-label={labels.addAria}
                                data-control="recording-tag-create"
                                disabled={!submittable}
                                onClick={onSubmit}
                                size="field"
                                status={submitStatus}
                                type="button"
                            >
                                {submitStatus === "loading" ? null : (
                                    <Plus aria-hidden="true" />
                                )}
                                {labels.add}
                            </Button>
                        </div>
                        {look}
                    </Section>
                ) : view === "edit" ? (
                    <>
                        {nameInput}
                        {look}
                    </>
                ) : null}
            </div>
            {props.view === "manage" ? null : (
                <PopoverFooter
                    leading={
                        props.view === "edit" ? (
                            <Button
                                disabled={busy}
                                onClick={props.onDelete}
                                size="sm"
                                type="button"
                                variant="ghost"
                            >
                                <Trash2 aria-hidden="true" />
                                {labels.deleteTag}
                            </Button>
                        ) : null
                    }
                >
                    <Button
                        disabled={busy}
                        onClick={onCancel}
                        size="sm"
                        type="button"
                        variant="ghost"
                    >
                        {labels.cancel}
                    </Button>
                    <Button
                        data-control={
                            view === "edit"
                                ? "recording-tag-save"
                                : "recording-tag-delete"
                        }
                        disabled={!submittable}
                        onClick={onSubmit}
                        size="sm"
                        status={submitStatus}
                        type="button"
                        variant={view === "edit" ? "primary" : "danger"}
                    >
                        {view !== "edit" ||
                        submitStatus === "loading" ? null : (
                            <Check aria-hidden="true" />
                        )}
                        {view === "edit" ? labels.save : labels.deleteTag}
                    </Button>
                </PopoverFooter>
            )}
            <span aria-live="polite" className="sr-only">
                {busy ? labels.saving : ""}
            </span>
        </div>
    );
}
