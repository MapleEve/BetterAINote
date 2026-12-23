import type * as React from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import styles from "./rename-editor.module.css";

export type RenameEditorProps = {
    error?: string | null;
    labels: {
        cancel: string;
        input: string;
        retry: string;
        save: string;
        saving: string;
    };
    leading?: React.ReactNode;
    onCancel: () => void;
    onChange: (value: string) => void;
    onSubmit: () => void;
    saving?: boolean;
    value: string;
};

export function RenameEditor({
    error,
    labels,
    leading,
    onCancel,
    onChange,
    onSubmit,
    saving = false,
    value,
}: RenameEditorProps) {
    const state = saving ? "saving" : error ? "error" : "editing";
    return (
        <div
            data-slot="rename-editor"
            data-state={state}
            className="relative flex items-center gap-2.5 px-1 pt-1"
        >
            {leading}
            <Input
                aria-invalid={error ? true : undefined}
                aria-label={labels.input}
                autoFocus
                className="flex-1"
                data-part="detail-header-title-input"
                maxLength={120}
                onChange={(event) => onChange(event.target.value)}
                onFocus={(event) => event.currentTarget.select()}
                onKeyDown={(event) => {
                    // Handled here, so that a sheet around it stays open.
                    if (event.key === "Escape") event.preventDefault();
                    // The request is on its way and cannot be taken back.
                    if (saving) return;
                    // Enter also confirms an IME candidate.
                    if (event.nativeEvent.isComposing) return;
                    if (event.key === "Enter") onSubmit();
                    if (event.key === "Escape") onCancel();
                }}
                readOnly={saving}
                value={value}
                variant="title"
            />
            {saving ? (
                <span
                    aria-live="polite"
                    className={styles.status}
                    data-part="detail-header-title-status"
                >
                    {labels.saving}
                </span>
            ) : (
                <>
                    {error ? (
                        <span
                            className={cn(styles.status, styles.danger)}
                            data-part="detail-header-rename-error"
                            role="alert"
                        >
                            {error}
                        </span>
                    ) : null}
                    <Button
                        className={cn(error && "order-last")}
                        data-control="cancel-recording-title"
                        onClick={onCancel}
                        size="sm"
                        type="button"
                        variant="ghost"
                    >
                        {labels.cancel}
                    </Button>
                    <Button
                        data-control="save-recording-title"
                        onClick={onSubmit}
                        size="sm"
                        type="button"
                        variant={error ? "ghost" : "primary"}
                    >
                        {error ? labels.retry : labels.save}
                    </Button>
                </>
            )}
        </div>
    );
}
