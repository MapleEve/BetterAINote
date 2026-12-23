import type React from "react";

import { FieldRow } from "@/components/ui/field-row";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import type { DataSourceFormField } from "@/lib/data-sources/presentation";

const SENSITIVE_FIELD_PATTERN =
    /sensitive|secret|token|cookie|header|payload|password|credential|authorization/i;

function isSensitiveProviderField(field: DataSourceFormField) {
    return (
        field.target === "secret" ||
        SENSITIVE_FIELD_PATTERN.test(field.key) ||
        SENSITIVE_FIELD_PATTERN.test(field.id) ||
        SENSITIVE_FIELD_PATTERN.test(field.label)
    );
}

interface DataSourceFieldControlProps {
    disabled?: boolean;
    field: DataSourceFormField;
    fieldId: string;
    onValueChange: (
        field: DataSourceFormField,
        value: string | boolean,
    ) => void;
}

/** One sign-in or service field of a source, named as the provider names it. */
export function DataSourceFieldControl({
    disabled = false,
    field,
    fieldId,
    onValueChange,
}: DataSourceFieldControlProps) {
    const sensitive = !field.readOnly && isSensitiveProviderField(field);
    const value = String(field.value);
    const masked = sensitive
        ? value !== ""
        : Boolean(field.readOnly) && value.includes("•");
    const descriptionId = field.description
        ? `${fieldId}-description`
        : undefined;
    const handleTextValueChange = (
        event:
            | React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>
            | React.FormEvent<HTMLInputElement>,
    ) => {
        onValueChange(field, event.currentTarget.value);
    };

    return (
        <FieldRow
            data-disabled={disabled ? "true" : undefined}
            data-field-id={field.id}
            description={field.description}
            descriptionId={descriptionId}
            htmlFor={fieldId}
            name={field.label}
        >
            {field.kind === "switch" ? (
                <Switch
                    id={fieldId}
                    aria-describedby={descriptionId}
                    checked={Boolean(field.value)}
                    onCheckedChange={(checked) => onValueChange(field, checked)}
                    disabled={disabled}
                />
            ) : field.kind === "select" ? (
                <Select
                    id={fieldId}
                    aria-describedby={descriptionId}
                    aria-label={field.label}
                    className="w-60"
                    disabled={disabled}
                    onValueChange={(value) => onValueChange(field, value)}
                    options={field.options ?? []}
                    value={value}
                />
            ) : field.kind === "textarea" && !sensitive ? (
                <Textarea
                    id={fieldId}
                    aria-describedby={descriptionId}
                    className="w-60"
                    disabled={disabled}
                    onChange={handleTextValueChange}
                    placeholder={field.placeholder}
                    readOnly={field.readOnly}
                    rows={field.rows ?? 3}
                    spellCheck={field.spellCheck}
                    value={value}
                />
            ) : (
                <Input
                    id={fieldId}
                    aria-describedby={descriptionId}
                    className="w-60"
                    disabled={disabled}
                    masked={masked}
                    onChange={handleTextValueChange}
                    onInput={handleTextValueChange}
                    onPaste={
                        sensitive
                            ? (event) => {
                                  const clipboardText =
                                      event.clipboardData.getData("text");
                                  if (!clipboardText) return;
                                  event.preventDefault();
                                  onValueChange(field, clipboardText);
                              }
                            : undefined
                    }
                    placeholder={field.placeholder}
                    readOnly={field.readOnly}
                    spellCheck={field.spellCheck}
                    type={sensitive ? "password" : "text"}
                    value={value}
                />
            )}
        </FieldRow>
    );
}
