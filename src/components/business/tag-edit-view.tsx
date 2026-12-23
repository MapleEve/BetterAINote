import { Check, Trash2 } from "lucide-react";
import type { Ref } from "react";

import { Button } from "@/components/ui/button";
import { PopoverFooter } from "@/components/ui/popover-footer";
import { TagLookPicker, type TagLookPickerProps } from "./tag-look-picker";
import { TagManagerFrame, type TagManagerViewProps } from "./tag-manager-frame";
import { type TagDraft, TagNameField } from "./tag-name-field";

export type TagEditViewProps = TagManagerViewProps<
    TagLookPickerProps["labels"] & {
        cancel: string;
        deleteTag: string;
        name: string;
        namePlaceholder: string;
        save: string;
    }
> & {
    draft: TagDraft;
    maxNameLength: number;
    nameInputRef?: Ref<HTMLInputElement>;
    onCancel: () => void;
    onDelete: () => void;
    onDraftChange: (change: Partial<TagDraft>) => void;
    onSubmit: () => void;
    saving?: boolean;
    submittable: boolean;
};

/** Name, colour and icon of one tag. */
export function TagEditView({
    draft,
    labels,
    maxNameLength,
    nameInputRef,
    onCancel,
    onDelete,
    onDraftChange,
    onSubmit,
    saving = false,
    submittable,
    ...frame
}: TagEditViewProps) {
    return (
        <TagManagerFrame
            {...frame}
            busy={saving}
            footer={
                <PopoverFooter
                    leading={
                        <Button
                            disabled={saving}
                            iconSize="sm"
                            onClick={onDelete}
                            size="sm"
                            type="button"
                            variant="ghost-danger"
                        >
                            <Trash2 aria-hidden="true" />
                            {labels.deleteTag}
                        </Button>
                    }
                >
                    <Button
                        disabled={saving}
                        onClick={onCancel}
                        size="sm"
                        type="button"
                        variant="ghost"
                    >
                        {labels.cancel}
                    </Button>
                    <Button
                        data-control="recording-tag-save"
                        disabled={!submittable}
                        iconSize="sm"
                        onClick={onSubmit}
                        size="sm"
                        status={saving ? "loading" : "idle"}
                        type="button"
                    >
                        {saving ? null : <Check aria-hidden="true" />}
                        {labels.save}
                    </Button>
                </PopoverFooter>
            }
            labels={labels}
            view="edit"
        >
            <TagNameField
                data-control="recording-tag-edit-name"
                disabled={saving}
                inputRef={nameInputRef}
                label={labels.name}
                maxLength={maxNameLength}
                onChange={(name) => onDraftChange({ name })}
                onSubmit={onSubmit}
                placeholder={labels.namePlaceholder}
                value={draft.name}
            />
            <TagLookPicker
                color={draft.color}
                disabled={saving}
                icon={draft.icon}
                labels={labels}
                onColorChange={(color) => onDraftChange({ color })}
                onIconChange={(icon) => onDraftChange({ icon })}
                variant="cards"
            />
        </TagManagerFrame>
    );
}
