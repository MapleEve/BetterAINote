"use client";

import {
    useCallback,
    useEffect,
    useLayoutEffect,
    useRef,
    useState,
    useSyncExternalStore,
} from "react";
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
 * Saves outlive the panel: it unmounts when the user opens another tab or
 * recording, and has to find a running or failed save again on return.
 */
interface SaveState {
    saving: SpeakerSaveRequest | null;
    failed: SpeakerSaveRequest | null;
    voiceprintUnavailable: boolean;
    /** Speakers read back after the last save; null if that read failed. */
    result: { review: SpeakerReview | null } | null;
}

const IDLE: SaveState = {
    saving: null,
    failed: null,
    voiceprintUnavailable: false,
    result: null,
};
const saveStates = new Map<string, SaveState>();
const saveListeners = new Set<() => void>();

function subscribeToSaves(listener: () => void) {
    saveListeners.add(listener);
    return () => {
        saveListeners.delete(listener);
    };
}

function getSaveState(recordingId: string) {
    return saveStates.get(recordingId) ?? IDLE;
}

function setSaveState(recordingId: string, next: SaveState) {
    if (next === IDLE) saveStates.delete(recordingId);
    else saveStates.set(recordingId, next);
    for (const listener of saveListeners) listener();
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
    const [manualMode, setManualMode] = useState(false);
    const loadRef = useRef<AbortController | null>(null);
    const { saving, failed, voiceprintUnavailable, result } =
        useSyncExternalStore(
            subscribeToSaves,
            () => getSaveState(recordingId),
            () => IDLE,
        );
    const seenResultRef = useRef(result);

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

    // Before paint, so the row never flashes its old state in between.
    useLayoutEffect(() => {
        if (!result || seenResultRef.current === result) return;
        seenResultRef.current = result;
        // A load that started before the save would bring the old names back.
        loadRef.current?.abort();
        setLoadFailed(!result.review);
        if (result.review) setReview(result.review);
    }, [result]);

    const retryLoad = useCallback(() => {
        setLoadFailed(false);
        void load();
    }, [load]);

    const save = useCallback(
        async (
            request: SpeakerSaveRequest,
            { manual = manualMode }: { manual?: boolean } = {},
        ): Promise<void> => {
            // Checked here because a disabled button is too late for a double
            // click.
            if (getSaveState(recordingId).saving) return;
            setSaveState(recordingId, { ...IDLE, saving: request });

            try {
                const speakerMap = await updateSpeakerReview(recordingId, {
                    ...request.update,
                    ...(manual ? { enrollVoiceprint: false } : {}),
                });
                onSpeakersChanged?.(recordingId, speakerMap);
            } catch (error) {
                const unavailable =
                    error instanceof SpeakerReviewError &&
                    error.voiceprintUnavailable;
                setSaveState(recordingId, {
                    ...IDLE,
                    failed: request,
                    voiceprintUnavailable: unavailable,
                });
                toast.error(
                    unavailable
                        ? t("speakerReview.serviceUnavailable")
                        : t("speakerReview.failedToUpdateSpeaker"),
                );
                return;
            }

            const saved = await getSpeakerReview(recordingId).catch(() => null);
            setSaveState(recordingId, { ...IDLE, result: { review: saved } });
            toast.success(t("speakerReview.speakerUpdated"));
        },
        [manualMode, onSpeakersChanged, recordingId, t],
    );

    const switchToManualMode = useCallback(async () => {
        setManualMode(true);
        if (failed) await save(failed, { manual: true });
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
        dismissServiceError: () =>
            setSaveState(recordingId, {
                ...getSaveState(recordingId),
                voiceprintUnavailable: false,
            }),
        dismissFailure: () => {
            if (getSaveState(recordingId).failed) {
                setSaveState(recordingId, IDLE);
            }
        },
    };
}
