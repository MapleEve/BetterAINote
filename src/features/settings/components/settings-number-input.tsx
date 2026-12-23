"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Input } from "@/components/ui/input";

const NUMBER_COMMIT_DELAY_MS = 1000;

/** Saves a moment after typing stops, on blur, on Enter and on unmount. */
export function SettingsNumberInput({
    className,
    disabled,
    id,
    max = Number.MAX_SAFE_INTEGER,
    min,
    onCommit,
    value,
}: {
    /** Width only. */
    className?: string;
    disabled: boolean;
    id: string;
    max?: number;
    min: number;
    onCommit: (value: number) => void;
    value: number;
}) {
    const [draft, setDraft] = useState(String(value));
    const pendingRef = useRef<number | null>(null);
    const timeoutRef = useRef<number | undefined>(undefined);
    const onCommitRef = useRef(onCommit);
    onCommitRef.current = onCommit;

    useEffect(() => {
        setDraft(String(value));
    }, [value]);

    const flush = useCallback(() => {
        window.clearTimeout(timeoutRef.current);
        const pending = pendingRef.current;
        pendingRef.current = null;
        if (pending !== null) onCommitRef.current(pending);
    }, []);

    // Closing the dialog right after typing must not drop the value.
    useEffect(() => flush, [flush]);

    const commitDraft = () => {
        const parsed = Number(draft);
        const next =
            draft.trim() && Number.isFinite(parsed)
                ? Math.max(min, Math.min(max, Math.floor(parsed)))
                : value;
        setDraft(String(next));
        pendingRef.current = next === value ? null : next;
        flush();
    };

    return (
        <Input
            className={className}
            disabled={disabled}
            id={id}
            max={max === Number.MAX_SAFE_INTEGER ? undefined : max}
            min={min}
            type="number"
            value={draft}
            onBlur={commitDraft}
            onChange={(event) => {
                const text = event.target.value;
                const parsed = Number(text);
                setDraft(text);
                window.clearTimeout(timeoutRef.current);
                // Out-of-range text is still being typed; blur normalizes it.
                const ready =
                    text.trim() !== "" &&
                    Number.isInteger(parsed) &&
                    parsed >= min &&
                    parsed <= max &&
                    parsed !== value;
                pendingRef.current = ready ? parsed : null;
                if (ready) {
                    timeoutRef.current = window.setTimeout(
                        flush,
                        NUMBER_COMMIT_DELAY_MS,
                    );
                }
            }}
            onKeyDown={(event) => {
                if (event.key === "Enter") commitDraft();
            }}
        />
    );
}
