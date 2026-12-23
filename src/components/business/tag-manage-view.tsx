import { Plus } from "lucide-react";
import { type ReactNode, type Ref, useId } from "react";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import type { RecordingTag } from "@/lib/recording-tags";
import { TagChoice } from "./tag-choice";
import { TagLookPicker, type TagLookPickerProps } from "./tag-look-picker";
import styles from "./tag-manage-view.module.css";
import { TagManagerFrame, type TagManagerViewProps } from "./tag-manager-frame";
import { type TagDraft, TagNameField } from "./tag-name-field";
import { RemovableUserTag } from "./user-tag";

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

export type TagManageViewProps = TagManagerViewProps<
    TagLookPickerProps["labels"] & {
        add: string;
        addAria: string;
        allTags: string;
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
        selected: string;
    }
> & {
    available: RecordingTag[];
    draft: TagDraft;
    /** Tags open for editing instead of being put on or off. */
    editingCatalog: boolean;
    maxNameLength: number;
    nameInputRef?: Ref<HTMLInputElement>;
    onDraftChange: (change: Partial<TagDraft>) => void;
    onEditTag: (tag: RecordingTag) => void;
    onSubmit: () => void;
    onToggleEditing: () => void;
    onToggleTag: (tag: RecordingTag) => void;
    /** The new tag, or the tag with this id, is being saved. */
    pending?: { submitting: boolean; tagId?: string | null } | null;
    selected: RecordingTag[];
    submittable: boolean;
};

/** Tags of one recording, the catalogue, and a form for a new tag. */
export function TagManageView({
    available,
    draft,
    editingCatalog,
    labels,
    maxNameLength,
    nameInputRef,
    onDraftChange,
    onEditTag,
    onSubmit,
    onToggleEditing,
    onToggleTag,
    pending,
    selected,
    submittable,
    ...frame
}: TagManageViewProps) {
    const busy = pending != null;
    const creating = pending?.submitting ?? false;
    return (
        <TagManagerFrame {...frame} busy={busy} labels={labels} view="manage">
            {available.length === 0 ? (
                <EmptyState
                    data-part="recording-tag-manager-empty"
                    description={labels.emptyDescription}
                    title={labels.emptyTitle}
                    variant="popover"
                />
            ) : (
                <>
                    <Section label={labels.selected}>
                        <div className={styles.tags}>
                            {selected.length === 0 ? (
                                <span className={styles.none}>
                                    {labels.noneSelected}
                                </span>
                            ) : (
                                selected.map((tag) => (
                                    <RemovableUserTag
                                        disabled={busy}
                                        key={tag.id}
                                        onRemove={() => onToggleTag(tag)}
                                        removeLabel={labels.removeTag(tag.name)}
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
                                onClick={onToggleEditing}
                                type="button"
                                variant="link"
                            >
                                {editingCatalog
                                    ? labels.finishEditing
                                    : labels.editCatalog}
                            </Button>
                        }
                        label={labels.allTags}
                    >
                        <div className={styles.tags}>
                            {available.map((tag) => (
                                <TagChoice
                                    aria-label={
                                        editingCatalog
                                            ? labels.editTag(tag.name)
                                            : undefined
                                    }
                                    busy={
                                        !creating && pending?.tagId === tag.id
                                    }
                                    data-tag-id={tag.id}
                                    disabled={busy}
                                    key={tag.id}
                                    mode={editingCatalog ? "edit" : "toggle"}
                                    onClick={() =>
                                        editingCatalog
                                            ? onEditTag(tag)
                                            : onToggleTag(tag)
                                    }
                                    selected={selected.some(
                                        (item) => item.id === tag.id,
                                    )}
                                    tag={tag}
                                />
                            ))}
                        </div>
                    </Section>
                </>
            )}
            <Section label={labels.newTag}>
                <div className={styles.create}>
                    <TagNameField
                        data-control="recording-tag-create-name"
                        disabled={busy}
                        inputRef={nameInputRef}
                        label={labels.name}
                        maxLength={maxNameLength}
                        onChange={(name) => onDraftChange({ name })}
                        onSubmit={onSubmit}
                        placeholder={labels.namePlaceholder}
                        value={draft.name}
                    />
                    <Button
                        aria-label={labels.addAria}
                        data-control="recording-tag-create"
                        disabled={!submittable}
                        onClick={onSubmit}
                        size="field"
                        status={creating ? "loading" : "idle"}
                        type="button"
                    >
                        {creating ? null : <Plus aria-hidden="true" />}
                        {labels.add}
                    </Button>
                </div>
                <TagLookPicker
                    color={draft.color}
                    disabled={busy}
                    icon={draft.icon}
                    labels={labels}
                    onColorChange={(color) => onDraftChange({ color })}
                    onIconChange={(icon) => onDraftChange({ icon })}
                />
            </Section>
        </TagManagerFrame>
    );
}
