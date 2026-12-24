"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * The notice panel: open or not, and the focus that returns to its bell. A
 * sync that refreshes the page can take that focus again, so it is restored
 * over a short while.
 */
export function useActivityFocus() {
    const [activityOpen, setActivityOpen] = useState(false);
    const activityTriggerRef = useRef<HTMLButtonElement | null>(null);
    const settingsTriggerRef = useRef<HTMLButtonElement | null>(null);
    const activityOverlayRef = useRef<HTMLDivElement | null>(null);
    const activityPanelRef = useRef<HTMLDivElement | null>(null);
    const restoreActivityFocusRef = useRef(false);
    const activityFocusRestoreTimerRefs = useRef<number[]>([]);

    const clearActivityFocusRestoreTimers = useCallback(() => {
        for (const timer of activityFocusRestoreTimerRefs.current) {
            window.clearTimeout(timer);
        }
        activityFocusRestoreTimerRefs.current = [];
    }, []);

    const restoreActivityTriggerFocus = useCallback(() => {
        clearActivityFocusRestoreTimers();
        restoreActivityFocusRef.current = true;

        const focusTrigger = () => {
            if (!restoreActivityFocusRef.current) return;
            const activeElement = document.activeElement;
            const activeHTMLElement =
                activeElement instanceof HTMLElement ? activeElement : null;
            const shouldRestoreFocus =
                !activeHTMLElement ||
                activeElement === document.body ||
                activeElement === document.documentElement ||
                activityPanelRef.current?.contains(activeElement) ||
                activeElement === activityTriggerRef.current ||
                activeElement === settingsTriggerRef.current;

            if (shouldRestoreFocus) {
                activityTriggerRef.current?.focus({ preventScroll: true });
            }
        };

        focusTrigger();
        const restoreDelays = [0, 50, 250, 750, 1250, 2000, 2100];
        activityFocusRestoreTimerRefs.current = restoreDelays.map(
            (delay, index) =>
                window.setTimeout(() => {
                    focusTrigger();
                    if (index === restoreDelays.length - 1) {
                        restoreActivityFocusRef.current = false;
                        activityFocusRestoreTimerRefs.current = [];
                    }
                }, delay),
        );
    }, [clearActivityFocusRestoreTimers]);

    const closeActivityOverlay = useCallback(
        (options: { restoreFocus?: boolean } = {}) => {
            if (options.restoreFocus) {
                restoreActivityTriggerFocus();
            } else {
                clearActivityFocusRestoreTimers();
                restoreActivityFocusRef.current = false;
            }
            setActivityOpen(false);
        },
        [clearActivityFocusRestoreTimers, restoreActivityTriggerFocus],
    );

    /** Opened or closed from the bell, which keeps the focus itself. */
    const toggleActivity = useCallback(() => {
        clearActivityFocusRestoreTimers();
        restoreActivityFocusRef.current = false;
        setActivityOpen((open) => !open);
    }, [clearActivityFocusRestoreTimers]);

    useEffect(
        () => () => {
            clearActivityFocusRestoreTimers();
        },
        [clearActivityFocusRestoreTimers],
    );

    useEffect(() => {
        if (activityOpen || !restoreActivityFocusRef.current) return;
        const frame = window.requestAnimationFrame(() => {
            const activeElement = document.activeElement;
            if (
                activeElement === document.body ||
                activeElement === document.documentElement ||
                activityPanelRef.current?.contains(activeElement) ||
                activeElement === activityTriggerRef.current ||
                activeElement === settingsTriggerRef.current
            ) {
                activityTriggerRef.current?.focus({ preventScroll: true });
            }
        });
        return () => window.cancelAnimationFrame(frame);
    }, [activityOpen]);

    return {
        setActivityOpen,
        toggleActivity,
        closeActivityOverlay,
        settingsTriggerRef,
        /** Where the panel hangs, and how it closes. */
        panel: {
            anchorRef: activityOverlayRef,
            onClose: (restoreFocus?: boolean) =>
                closeActivityOverlay({ restoreFocus }),
            open: activityOpen,
            panelRef: activityPanelRef,
            triggerRef: activityTriggerRef,
        },
    };
}
