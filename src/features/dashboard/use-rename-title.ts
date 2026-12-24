"use client";

import { useRef, useState } from "react";
import { toast } from "sonner";
import type { Translator } from "@/features/dashboard/translator";
import { useRecordingChange } from "@/features/dashboard/use-recording-change";
import type { Recording } from "@/types/recording";

/** Editing the title of the open recording by hand. */
export function useRenameTitle({
    recording,
    initialRecordingId,
    initialTitle,
    onRetitled,
    t,
}: {
    recording: Recording | null;
    initialRecordingId: string | null;
    initialTitle: string;
    onRetitled: (recordingId: string, filename: string) => void;
    t: Translator;
}) {
    const [editing, setEditing] = useState(false);
    const [draft, setDraft] = useState(initialTitle);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const triggerRef = useRef<HTMLButtonElement | null>(null);

    useRecordingChange(
        recording,
        initialRecordingId,
        (next) => {
            setDraft(next.filename);
            setError(null);
        },
        () => setError(null),
    );

    function restoreTriggerFocus() {
        window.requestAnimationFrame(() => {
            triggerRef.current?.focus({ preventScroll: true });
        });
    }

    function start() {
        if (!recording) return;
        setError(null);
        setDraft(recording.filename);
        setEditing(true);
    }

    function cancel() {
        setError(null);
        setEditing(false);
        setDraft(recording?.filename ?? "");
        restoreTriggerFocus();
    }

    function change(value: string) {
        setError(null);
        setDraft(value);
    }

    /** Leaves the editor because another recording was picked. */
    function close() {
        setError(null);
        setEditing(false);
    }

    async function submit() {
        if (!recording || saving) return;
        const filename = draft.trim();
        if (!filename || filename === recording.filename) {
            cancel();
            return;
        }
        setError(null);
        setSaving(true);
        try {
            const response = await fetch(
                `/api/recordings/${recording.id}/rename`,
                {
                    method: "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ filename }),
                },
            );
            if (!response.ok) {
                const message = t("recordingDetail.rename.failed");
                setError(message);
                toast.error(message);
                return;
            }
            onRetitled(recording.id, filename);
            setDraft(filename);
            setError(null);
            setEditing(false);
            restoreTriggerFocus();
            toast.success(t("recordingDetail.rename.success"));
        } catch {
            const message = t("recordingDetail.rename.failed");
            setError(message);
            toast.error(message);
        } finally {
            setSaving(false);
        }
    }

    return {
        /** What the title editor and its trigger need. */
        editor: {
            editing,
            draft,
            saving,
            error,
            triggerRef,
            onCancel: cancel,
            onChange: change,
            onSubmit: () => void submit(),
        },
        setDraft,
        start,
        close,
    };
}
