"use client";

import { useEffect, useRef } from "react";
import type { Recording } from "@/types/recording";

/**
 * Runs when the detail pane turns to another recording, or to none. Each owner
 * of per-recording state notes on its own which one it last saw, and the ref it
 * gets back answers "is this still the open one?" for late answers.
 */
export function useRecordingChange(
    recording: Recording | null,
    initialId: string | null,
    onChange: (recording: Recording) => void,
    onCleared?: () => void,
) {
    const shownIdRef = useRef(initialId);
    const handlersRef = useRef({ onChange, onCleared });
    handlersRef.current = { onChange, onCleared };
    useEffect(() => {
        if (!recording) {
            shownIdRef.current = null;
            handlersRef.current.onCleared?.();
            return;
        }
        if (shownIdRef.current === recording.id) return;
        shownIdRef.current = recording.id;
        handlersRef.current.onChange(recording);
    }, [recording]);
    return shownIdRef;
}
