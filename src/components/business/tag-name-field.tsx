import type { Ref } from "react";

import { Input } from "@/components/ui/input";
import { isComposingKey } from "@/lib/ime";
import type { RecordingTagColor, RecordingTagIcon } from "@/lib/recording-tags";

export type TagDraft = {
    color: RecordingTagColor;
    icon: RecordingTagIcon;
    name: string;
};

/** The name of a new or an existing tag. Enter saves it. */
export function TagNameField({
    disabled,
    inputRef,
    label,
    maxLength,
    onChange,
    onSubmit,
    placeholder,
    value,
    ...props
}: {
    "data-control": string;
    disabled: boolean;
    inputRef?: Ref<HTMLInputElement>;
    label: string;
    maxLength: number;
    onChange: (name: string) => void;
    onSubmit: () => void;
    placeholder: string;
    value: string;
}) {
    return (
        <Input
            aria-label={label}
            disabled={disabled}
            maxLength={maxLength}
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={(event) => {
                // Enter also confirms text in an input method.
                if (event.key !== "Enter" || isComposingKey(event)) return;
                event.preventDefault();
                onSubmit();
            }}
            placeholder={placeholder}
            ref={inputRef}
            value={value}
            variant="compact"
            {...props}
        />
    );
}
