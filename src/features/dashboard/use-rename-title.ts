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
    const [savingIds, setSavingIds] = useState<ReadonlySet<string>>(
        () => new Set(),
    );
    const [error, setError] = useState<string | null>(null);
    const triggerRef = useRef<HTMLButtonElement | null>(null);
    const recordingIdRef = useRef<string | null>(recording?.id ?? null);
    recordingIdRef.current = recording?.id ?? null;
    const editingRef = useRef(editing);
    editingRef.current = editing;
    const savingIdsRef = useRef(savingIds);
    savingIdsRef.current = savingIds;

    const saving = recording ? savingIds.has(recording.id) : false;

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
        if (!recording) return;
        const targetId = recording.id;
        if (savingIdsRef.current.has(targetId)) return;
        const filename = draft.trim();
        if (!filename || filename === recording.filename) {
            cancel();
            return;
        }
        setError(null);
        setSavingIds((current) => {
            const next = new Set(current).add(targetId);
            savingIdsRef.current = next;
            return next;
        });
        try {
            const response = await fetch(`/api/recordings/${targetId}/rename`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ filename }),
            });
            if (!response.ok) {
                const message = t("recordingDetail.rename.failed");
                if (recordingIdRef.current === targetId) {
                    setError(message);
                }
                toast.error(message);
                return;
            }
            onRetitled(targetId, filename);
            if (recordingIdRef.current === targetId) {
                setDraft(filename);
                setError(null);
                if (editingRef.current) {
                    setEditing(false);
                    restoreTriggerFocus();
                }
            }
            toast.success(t("recordingDetail.rename.success"));
        } catch {
            const message = t("recordingDetail.rename.failed");
            if (recordingIdRef.current === targetId) {
                setError(message);
            }
            toast.error(message);
        } finally {
            setSavingIds((current) => {
                if (!current.has(targetId)) return current;
                const next = new Set(current);
                next.delete(targetId);
                savingIdsRef.current = next;
                return next;
            });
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
