"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useLanguage } from "@/components/language-provider";
import {
    getSpeakerReview,
    type SpeakerReview,
    SpeakerReviewError,
    type SpeakerReviewUpdate,
    updateSpeakerReview,
} from "@/services/speaker-review";

/** A change to one row. Kept after a failure so it can be sent again. */
export interface SpeakerSaveRequest {
    groupId: string;
    /** Shown on the row while the change is being saved. */
    name: string;
    update: SpeakerReviewUpdate;
}

export type SpeakerSaveResult =
    | "saved"
    | "failed"
    | "voiceprint-unavailable"
    | "busy";

interface UseSpeakerReviewOptions {
    recordingId: string;
    /** Reload when this changes, e.g. after a retranscription. */
    refreshKey?: string | null;
    onSpeakersChanged?: (
        recordingId: string,
        speakerMap: Record<string, string>,
    ) => void;
}

/**
 * Speakers of one recording. Mount it once per recording (`key`), so a late
 * reply can only ever reach the recording it was requested for.
 */
export function useSpeakerReview({
    recordingId,
    refreshKey = null,
    onSpeakersChanged,
}: UseSpeakerReviewOptions) {
    const { t } = useLanguage();
    const [review, setReview] = useState<SpeakerReview | null>(null);
    const [loadFailed, setLoadFailed] = useState(false);
    const [saving, setSaving] = useState<SpeakerSaveRequest | null>(null);
    const [failed, setFailed] = useState<SpeakerSaveRequest | null>(null);
    const [voiceprintUnavailable, setVoiceprintUnavailable] = useState(false);
    const [manualMode, setManualMode] = useState(false);
    const loadRef = useRef<AbortController | null>(null);
    const savingRef = useRef(false);

    const load = useCallback(async () => {
        loadRef.current?.abort();
        const controller = new AbortController();
        loadRef.current = controller;
        try {
            const next = await getSpeakerReview(recordingId, controller.signal);
            if (controller.signal.aborted) return;
            setReview(next);
            setLoadFailed(false);
        } catch {
            if (controller.signal.aborted) return;
            setLoadFailed(true);
        }
    }, [recordingId]);

    // biome-ignore lint/correctness/useExhaustiveDependencies: refreshKey is the signal to load again.
    useEffect(() => {
        void load();
        return () => loadRef.current?.abort();
    }, [load, refreshKey]);

    const retryLoad = useCallback(() => {
        setLoadFailed(false);
        void load();
    }, [load]);

    const save = useCallback(
        async (
            request: SpeakerSaveRequest,
            { manual = manualMode }: { manual?: boolean } = {},
        ): Promise<SpeakerSaveResult> => {
            // State updates are too late to stop a double click.
            if (savingRef.current) return "busy";
            savingRef.current = true;
            setSaving(request);
            setFailed(null);

            try {
                const speakerMap = await updateSpeakerReview(recordingId, {
                    ...request.update,
                    ...(manual ? { enrollVoiceprint: false } : {}),
                });
                setVoiceprintUnavailable(false);
                onSpeakersChanged?.(recordingId, speakerMap);
                await load();
                toast.success(t("speakerReview.speakerUpdated"));
                return "saved";
            } catch (error) {
                const unavailable =
                    error instanceof SpeakerReviewError &&
                    error.voiceprintUnavailable;
                setFailed(request);
                setVoiceprintUnavailable(unavailable);
                toast.error(
                    unavailable
                        ? t("speakerReview.serviceUnavailable")
                        : t("speakerReview.failedToUpdateSpeaker"),
                );
                return unavailable ? "voiceprint-unavailable" : "failed";
            } finally {
                savingRef.current = false;
                setSaving(null);
            }
        },
        [load, manualMode, onSpeakersChanged, recordingId, t],
    );

    const switchToManualMode = useCallback(async () => {
        setManualMode(true);
        return failed ? save(failed, { manual: true }) : "saved";
    }, [failed, save]);

    return {
        status: loadFailed
            ? ("error" as const)
            : review
              ? ("ready" as const)
              : ("loading" as const),
        review,
        saving,
        failed,
        voiceprintUnavailable,
        manualMode,
        retryLoad,
        save,
        switchToManualMode,
        dismissServiceError: () => setVoiceprintUnavailable(false),
        dismissFailure: () => {
            setFailed(null);
            setVoiceprintUnavailable(false);
        },
    };
}
