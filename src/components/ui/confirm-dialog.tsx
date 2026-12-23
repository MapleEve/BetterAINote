"use client";

import * as DialogPrimitive from "@radix-ui/react-dialog";
import {
    createContext,
    type ReactNode,
    useCallback,
    useContext,
    useEffect,
    useMemo,
    useRef,
    useState,
} from "react";

import { DialogOverlay } from "@/components/ui/dialog";
import styles from "./confirm-dialog.module.css";
import { ConfirmDialogPanel } from "./confirm-dialog-panel";
import { useHeldValue } from "./use-held-value";

interface ConfirmDialogOptions {
    title: string;
    description: string;
    confirmLabel: string;
    cancelLabel: string;
    confirmVariant?: "primary" | "danger";
    details?: string[];
    warning?: string;
    /**
     * Runs while the dialog stays open and busy. Resolve with null to close it
     * as confirmed, or with a message to show and let the user try again.
     */
    onConfirm?: () => Promise<string | null>;
    retryLabel?: string;
}

const ConfirmDialogContext = createContext<{
    confirm: (options: ConfirmDialogOptions) => Promise<boolean>;
} | null>(null);

/** A menu item is gone by the time the dialog closes; its button is not. */
function currentOpener() {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement)) return null;
    const menuButtonId = active
        .closest('[role="menu"]')
        ?.getAttribute("aria-labelledby");
    return menuButtonId ? document.getElementById(menuButtonId) : active;
}

export function ConfirmDialogProvider({ children }: { children: ReactNode }) {
    const [state, setState] = useState<ConfirmDialogOptions | null>(null);
    const pendingResolveRef = useRef<((confirmed: boolean) => void) | null>(
        null,
    );
    const returnFocusRef = useRef<HTMLElement | null>(null);
    const cancelRef = useRef<HTMLButtonElement | null>(null);
    const [busy, setBusy] = useState(false);
    const [failure, setFailure] = useState<string | null>(null);
    // Read synchronously, so a second click before the re-render is ignored.
    const busyRef = useRef(false);

    const close = useCallback((confirmed: boolean) => {
        const resolve = pendingResolveRef.current;
        if (!resolve || busyRef.current) return;
        pendingResolveRef.current = null;
        setState(null);
        resolve(confirmed);
        const returnFocusTarget = returnFocusRef.current;
        returnFocusRef.current = null;
        if (!returnFocusTarget) return;

        const restoreFocus = () => {
            if (
                document.contains(returnFocusTarget) &&
                !returnFocusTarget.hasAttribute("disabled") &&
                returnFocusTarget.getAttribute("aria-disabled") !== "true"
            ) {
                returnFocusTarget.focus({ preventScroll: true });
            }
        };
        window.requestAnimationFrame(restoreFocus);
        window.setTimeout(restoreFocus, 50);
        window.setTimeout(restoreFocus, 250);
    }, []);

    const confirm = useCallback((options: ConfirmDialogOptions) => {
        return new Promise<boolean>((resolve) => {
            pendingResolveRef.current?.(false);
            pendingResolveRef.current = resolve;
            returnFocusRef.current = currentOpener();
            busyRef.current = false;
            setBusy(false);
            setFailure(null);
            setState(options);
        });
    }, []);

    const handleConfirm = async () => {
        if (busyRef.current) return;
        const action = state?.onConfirm;
        if (!action) {
            close(true);
            return;
        }

        const request = pendingResolveRef.current;
        busyRef.current = true;
        setBusy(true);
        setFailure(null);
        const message = await action();
        // Another dialog may have replaced this one in the meantime.
        if (pendingResolveRef.current !== request) return;
        busyRef.current = false;
        setBusy(false);
        if (message === null) {
            close(true);
        } else {
            setFailure(message);
        }
    };

    const value = useMemo(() => ({ confirm }), [confirm]);
    const shown = useHeldValue(state !== null, state);

    useEffect(() => {
        if (!state) return;

        const handleEscape = (event: KeyboardEvent) => {
            if (event.key !== "Escape") return;

            event.preventDefault();
            event.stopPropagation();
            event.stopImmediatePropagation();
            close(false);
        };

        window.addEventListener("keydown", handleEscape, true);

        return () => {
            window.removeEventListener("keydown", handleEscape, true);
        };
    }, [close, state]);

    return (
        <ConfirmDialogContext.Provider value={value}>
            {children}
            <DialogPrimitive.Root
                open={state !== null}
                onOpenChange={(open) => {
                    if (!open) close(false);
                }}
            >
                <DialogPrimitive.Portal>
                    <DialogOverlay className={styles.overlay} />
                    <DialogPrimitive.Content
                        className={styles.floating}
                        data-slot="confirm-dialog"
                        onCloseAutoFocus={(event) => event.preventDefault()}
                        onOpenAutoFocus={(event) => {
                            event.preventDefault();
                            cancelRef.current?.focus();
                        }}
                    >
                        {shown ? (
                            <ConfirmDialogPanel
                                busy={busy}
                                cancelLabel={shown.cancelLabel}
                                cancelRef={cancelRef}
                                confirmLabel={
                                    failure && shown.retryLabel
                                        ? shown.retryLabel
                                        : shown.confirmLabel
                                }
                                confirmVariant={shown.confirmVariant}
                                description={
                                    <DialogPrimitive.Description>
                                        {shown.description}
                                    </DialogPrimitive.Description>
                                }
                                details={shown.details}
                                failure={failure}
                                onCancel={() => close(false)}
                                onConfirm={() => void handleConfirm()}
                                title={
                                    <DialogPrimitive.Title>
                                        {shown.title}
                                    </DialogPrimitive.Title>
                                }
                                warning={shown.warning}
                            />
                        ) : null}
                    </DialogPrimitive.Content>
                </DialogPrimitive.Portal>
            </DialogPrimitive.Root>
        </ConfirmDialogContext.Provider>
    );
}

export function useConfirmDialog() {
    const context = useContext(ConfirmDialogContext);
    if (!context) {
        throw new Error(
            "useConfirmDialog must be used inside ConfirmDialogProvider",
        );
    }
    return context.confirm;
}
