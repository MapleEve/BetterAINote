"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { SaveState } from "@/components/business/settings-actions";

const SAVED_STATUS_MS = 2400;

/** Tracks one settings block; only the latest save decides what is shown. */
export function useSettingsSave() {
    const [saveState, setSaveState] = useState<SaveState>("idle");
    const [saveError, setSaveError] = useState<string | null>(null);
    const latestSaveRef = useRef(0);

    useEffect(() => {
        if (saveState !== "saved") return;
        const timeout = window.setTimeout(
            () => setSaveState("idle"),
            SAVED_STATUS_MS,
        );
        return () => window.clearTimeout(timeout);
    }, [saveState]);

    const trackSave = useCallback((save: Promise<unknown>) => {
        latestSaveRef.current += 1;
        const saveId = latestSaveRef.current;
        const settle = (state: SaveState, error?: unknown) => {
            if (latestSaveRef.current !== saveId) return;
            setSaveError(error instanceof Error ? error.message : null);
            setSaveState(state);
        };

        setSaveState("saving");
        void Promise.resolve(save).then(
            () => settle("saved"),
            (error) => settle("error", error),
        );
    }, []);

    /** Reports a block that failed validation and was never sent. */
    const rejectSave = useCallback((message: string) => {
        latestSaveRef.current += 1;
        setSaveError(message);
        setSaveState("error");
    }, []);

    /** Drops a reported failure once the block is edited again. */
    const clearSaveError = useCallback(() => {
        setSaveState((current) => (current === "error" ? "idle" : current));
    }, []);

    return { clearSaveError, rejectSave, saveError, saveState, trackSave };
}
