"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const DETAIL_FOCUSABLE_SELECTOR =
    'button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[contenteditable="true"],[tabindex]:not([tabindex="-1"])';
const FLOATING_OVERLAY_SELECTOR =
    '[data-slot="popover-content"],[data-slot="dropdown-menu-content"],[data-slot="select-content"],[data-slot="dialog-content"],[data-slot="confirm-dialog"],[role="dialog"],[role="alertdialog"],[role="menu"],[data-radix-popper-content-wrapper]';
// The same condition Tailwind emits for `max-[861px]`, so the script and the
// styles switch together at every width, fractional ones included.
export const MOBILE_DETAIL_MEDIA_QUERY = "(width < 861px)";

/**
 * The detail pane, which covers the list on a narrow page: its focus while it
 * does, and the focus that goes back to the list row on closing.
 */
export function useDetailSheet(detailOpen: boolean) {
    const [detailMobileViewport, setDetailMobileViewport] = useState(false);
    const detailPanelRef = useRef<HTMLElement | null>(null);
    const detailBackRef = useRef<HTMLButtonElement | null>(null);
    const detailWasSheetRef = useRef(false);
    const recordingRowRefs = useRef(new Map<string, HTMLButtonElement>());

    useEffect(() => {
        const media = window.matchMedia(MOBILE_DETAIL_MEDIA_QUERY);
        const updateDetailViewport = () =>
            setDetailMobileViewport(media.matches);

        updateDetailViewport();
        media.addEventListener("change", updateDetailViewport);
        return () => media.removeEventListener("change", updateDetailViewport);
    }, []);

    useEffect(() => {
        if (!detailOpen || !detailMobileViewport) return;

        detailWasSheetRef.current = true;
        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        const focusFrame = window.requestAnimationFrame(() => {
            (detailBackRef.current ?? detailPanelRef.current)?.focus({
                preventScroll: true,
            });
        });

        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                // An open popover inside the sheet already consumed this key.
                if (event.defaultPrevented) return;
                event.preventDefault();
                detailBackRef.current?.click();
                return;
            }
            if (event.key !== "Tab") return;
            if (event.defaultPrevented) return;

            const panel = detailPanelRef.current;
            const active = document.activeElement;
            if (
                panel &&
                active &&
                typeof (active as Element).closest === "function" &&
                !panel.contains(active) &&
                (active as Element).closest(FLOATING_OVERLAY_SELECTOR)
            ) {
                return;
            }
            const focusable = Array.from(
                panel?.querySelectorAll<HTMLElement>(
                    DETAIL_FOCUSABLE_SELECTOR,
                ) ?? [],
            ).filter(
                (element) =>
                    !element.hasAttribute("disabled") &&
                    element.offsetParent !== null,
            );
            const first = focusable[0] ?? panel;
            const last = focusable.at(-1) ?? panel;
            if (!panel || !first || !last) return;

            if (!panel.contains(active)) {
                event.preventDefault();
                first.focus({ preventScroll: true });
            } else if (event.shiftKey && active === first) {
                event.preventDefault();
                last.focus({ preventScroll: true });
            } else if (!event.shiftKey && active === last) {
                event.preventDefault();
                first.focus({ preventScroll: true });
            }
        };

        document.addEventListener("keydown", handleKeyDown);
        return () => {
            window.cancelAnimationFrame(focusFrame);
            document.body.style.overflow = previousOverflow;
            document.removeEventListener("keydown", handleKeyDown);
        };
    }, [detailMobileViewport, detailOpen]);

    useEffect(() => {
        if (detailMobileViewport) return;
        const wasSheet = detailWasSheetRef.current;
        detailWasSheetRef.current = false;
        // Widening the window hides the back button. The browser may already
        // have dropped its focus to the body by now.
        if (
            detailOpen &&
            wasSheet &&
            (document.activeElement === detailBackRef.current ||
                document.activeElement === document.body)
        ) {
            detailPanelRef.current?.focus({ preventScroll: true });
        }
    }, [detailMobileViewport, detailOpen]);

    const setRecordingRow = useCallback(
        (recordingId: string, node: HTMLButtonElement | null) => {
            if (node) {
                recordingRowRefs.current.set(recordingId, node);
            } else {
                recordingRowRefs.current.delete(recordingId);
            }
        },
        [],
    );

    /** After the pane has closed, so that the row is shown again. */
    const focusRecordingRow = useCallback((recordingId: string) => {
        window.requestAnimationFrame(() => {
            recordingRowRefs.current
                .get(recordingId)
                ?.focus({ preventScroll: true });
        });
    }, []);

    return {
        detailPanelRef,
        detailBackRef,
        setRecordingRow,
        focusRecordingRow,
    };
}
