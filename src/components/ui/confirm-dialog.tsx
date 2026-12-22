"use client";

import {
    type ComponentPropsWithoutRef,
    createContext,
    type ReactNode,
    useCallback,
    useContext,
    useEffect,
    useMemo,
    useRef,
    useState,
} from "react";

import { Alert, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

interface ConfirmDialogOptions {
    title: string;
    description: string;
    confirmLabel: string;
    cancelLabel: string;
    confirmVariant?: "default" | "destructive";
    surface?: "default" | "recording-retranscribe";
    details?: string[];
    warning?: string;
    /**
     * Runs while the dialog stays open and busy. Resolve with null to close it
     * as confirmed, or with a message to show and let the user try again.
     */
    onConfirm?: () => Promise<string | null>;
    retryLabel?: string;
}

type DataAttributes = {
    [key: `data-${string}`]: string | number | boolean | undefined;
};

type SlotProps<T> = T & DataAttributes;

export interface ConfirmDialogSlotProps {
    content?: SlotProps<
        Omit<
            ComponentPropsWithoutRef<typeof DialogContent>,
            | "children"
            | "overlayProps"
            | "portalWrapperProps"
            | "showCloseButton"
        >
    >;
    overlay?: SlotProps<
        NonNullable<
            ComponentPropsWithoutRef<typeof DialogContent>["overlayProps"]
        >
    >;
    portalWrapper?: SlotProps<
        NonNullable<
            ComponentPropsWithoutRef<typeof DialogContent>["portalWrapperProps"]
        >
    >;
    header?: SlotProps<ComponentPropsWithoutRef<typeof DialogHeader>>;
    title?: SlotProps<ComponentPropsWithoutRef<typeof DialogTitle>>;
    body?: SlotProps<ComponentPropsWithoutRef<"div">>;
    description?: SlotProps<ComponentPropsWithoutRef<typeof DialogDescription>>;
    extra?: SlotProps<ComponentPropsWithoutRef<"div">>;
    detailsList?: SlotProps<ComponentPropsWithoutRef<"ul">>;
    detailItem?: SlotProps<ComponentPropsWithoutRef<"li">>;
    warning?: SlotProps<ComponentPropsWithoutRef<"p">>;
    footer?: SlotProps<ComponentPropsWithoutRef<typeof DialogFooter>>;
    cancelButton?: SlotProps<ComponentPropsWithoutRef<typeof Button>>;
    confirmButton?: SlotProps<ComponentPropsWithoutRef<typeof Button>>;
}

const ConfirmDialogContext = createContext<{
    confirm: (options: ConfirmDialogOptions) => Promise<boolean>;
} | null>(null);

const CONFIRM_DIALOG_CONTENT_CLASS = "sm:max-w-[460px]";

const CONFIRM_DIALOG_RETRANSCRIBE_CONTENT_CLASS =
    "my-3 block overflow-hidden border-(--line-hairline) bg-(--bg-elevated) p-0 [box-shadow:var(--shadow-md)]! dark:border-(--glass-border) dark:bg-[color-mix(in_srgb,var(--bg-elevated)_92%,transparent)] dark:[box-shadow:0_22px_56px_rgb(0_0_0_/_0.5)]!";

const CONFIRM_DIALOG_RETRANSCRIBE_HEADER_CLASS =
    "block flex-row gap-[normal] px-5 pt-4 pb-1";

const CONFIRM_DIALOG_RETRANSCRIBE_TITLE_CLASS =
    "m-0 [font-family:var(--font-display)] ![font-size:16px] ![line-height:1.35] font-semibold tracking-[-0.012em] text-foreground";

const CONFIRM_DIALOG_RETRANSCRIBE_DESCRIPTION_CLASS =
    "m-0 block px-5 pt-2 pb-1 [font-family:var(--font-sans)] ![font-size:13px] ![line-height:1.55] font-medium text-muted-foreground";

const CONFIRM_DIALOG_RETRANSCRIBE_DETAILS_LIST_CLASS =
    "mt-1 mb-2 gap-1 pl-[18px] [font-family:var(--font-sans)] ![font-size:13px] ![line-height:1.55] font-medium [color:var(--fg-secondary)]";

const CONFIRM_DIALOG_RETRANSCRIBE_DETAIL_ITEM_CLASS =
    "flex items-center gap-1.5 [font-family:var(--font-sans)] ![font-size:12.5px] ![line-height:1.55] font-medium [color:var(--fg-secondary)]";

const CONFIRM_DIALOG_RETRANSCRIBE_FOOTER_CLASS =
    "mt-1 flex-row justify-end border-t border-(--line-hairline) bg-(--bg-recessed) px-4 pt-3 pb-4 dark:border-(--glass-border-soft) dark:bg-[color-mix(in_srgb,white_3%,transparent)]";

const CONFIRM_DIALOG_RETRANSCRIBE_BUTTON_CLASS =
    "h-[26px] rounded-[7px] px-2.5 ![font-size:12px] font-semibold transition-none";

const CONFIRM_DIALOG_RETRANSCRIBE_CANCEL_BUTTON_CLASS =
    "border-transparent! bg-transparent [color:var(--fg-secondary)] [box-shadow:none]! focus-visible:[box-shadow:none]! focus-visible:!ring-0";

const CONFIRM_DIALOG_RETRANSCRIBE_CONFIRM_BUTTON_CLASS =
    "border [border-color:var(--button-destructive-border)]! [background:var(--button-destructive-bg)]! [color:var(--button-destructive-fg)]! [box-shadow:var(--button-destructive-shadow)]!";

const CONFIRM_DIALOG_HEADER_CLASS = "text-left";

const CONFIRM_DIALOG_BODY_CLASS = "flex flex-col gap-3";

const CONFIRM_DIALOG_EXTRA_CLASS = "flex flex-col gap-3";

const CONFIRM_DIALOG_DETAILS_LIST_CLASS = "flex list-disc flex-col gap-1 pl-5";

export function ConfirmDialogProvider({
    children,
    slotProps,
}: {
    children: ReactNode;
    slotProps?: ConfirmDialogSlotProps;
}) {
    const [state, setState] = useState<ConfirmDialogOptions | null>(null);
    const pendingResolveRef = useRef<((confirmed: boolean) => void) | null>(
        null,
    );
    const returnFocusRef = useRef<HTMLElement | null>(null);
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
            returnFocusRef.current =
                document.activeElement instanceof HTMLElement
                    ? document.activeElement
                    : null;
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
    const confirmButtonVariant = state?.confirmVariant ?? "destructive";
    const contentSlotProps = slotProps?.content;
    const overlaySlotProps = slotProps?.overlay;
    const portalWrapperSlotProps = slotProps?.portalWrapper;
    const headerSlotProps = slotProps?.header;
    const titleSlotProps = {
        ...slotProps?.title,
        className: cn(
            state?.surface === "recording-retranscribe" &&
                CONFIRM_DIALOG_RETRANSCRIBE_TITLE_CLASS,
            slotProps?.title?.className,
        ),
    };
    const bodySlotProps = slotProps?.body;
    const descriptionSlotProps = {
        ...slotProps?.description,
        className: cn(
            state?.surface === "recording-retranscribe" &&
                CONFIRM_DIALOG_RETRANSCRIBE_DESCRIPTION_CLASS,
            slotProps?.description?.className,
        ),
    };
    const extraSlotProps = slotProps?.extra;
    const detailsListSlotProps = slotProps?.detailsList;
    const detailItemSlotProps = slotProps?.detailItem;
    const warningSlotProps = slotProps?.warning;
    const footerSlotProps = slotProps?.footer;
    const cancelButtonSlotProps = slotProps?.cancelButton;
    const confirmButtonSlotProps = slotProps?.confirmButton;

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
            <Dialog
                open={Boolean(state)}
                onOpenChange={(open) => {
                    if (!open) {
                        close(false);
                    }
                }}
            >
                <DialogContent
                    {...contentSlotProps}
                    overlayProps={overlaySlotProps}
                    portalWrapperProps={portalWrapperSlotProps}
                    className={cn(
                        CONFIRM_DIALOG_CONTENT_CLASS,
                        state?.surface === "recording-retranscribe" &&
                            CONFIRM_DIALOG_RETRANSCRIBE_CONTENT_CLASS,
                        contentSlotProps?.className,
                    )}
                    showCloseButton={false}
                >
                    <DialogHeader
                        {...headerSlotProps}
                        className={cn(
                            "gap-2 text-left",
                            CONFIRM_DIALOG_HEADER_CLASS,
                            state?.surface === "recording-retranscribe" &&
                                CONFIRM_DIALOG_RETRANSCRIBE_HEADER_CLASS,
                            headerSlotProps?.className,
                        )}
                    >
                        <DialogTitle
                            {...titleSlotProps}
                            className={titleSlotProps?.className}
                        >
                            {state?.title}
                        </DialogTitle>
                    </DialogHeader>
                    <div
                        {...bodySlotProps}
                        className={cn(
                            CONFIRM_DIALOG_BODY_CLASS,
                            bodySlotProps?.className,
                        )}
                    >
                        <DialogDescription
                            {...descriptionSlotProps}
                            className={descriptionSlotProps?.className}
                        >
                            {state?.description}
                        </DialogDescription>
                        {state?.details?.length || state?.warning ? (
                            <div
                                {...extraSlotProps}
                                className={cn(
                                    CONFIRM_DIALOG_EXTRA_CLASS,
                                    extraSlotProps?.className,
                                )}
                            >
                                {state.details?.length ? (
                                    <ul
                                        {...detailsListSlotProps}
                                        className={cn(
                                            CONFIRM_DIALOG_DETAILS_LIST_CLASS,
                                            state?.surface ===
                                                "recording-retranscribe" &&
                                                CONFIRM_DIALOG_RETRANSCRIBE_DETAILS_LIST_CLASS,
                                            detailsListSlotProps?.className,
                                        )}
                                    >
                                        {state.details.map((item) => (
                                            <li
                                                {...detailItemSlotProps}
                                                className={cn(
                                                    state?.surface ===
                                                        "recording-retranscribe" &&
                                                        CONFIRM_DIALOG_RETRANSCRIBE_DETAIL_ITEM_CLASS,
                                                    detailItemSlotProps?.className,
                                                )}
                                                key={item}
                                            >
                                                {item}
                                            </li>
                                        ))}
                                    </ul>
                                ) : null}
                                {state.warning ? (
                                    <p
                                        {...warningSlotProps}
                                        className={cn(
                                            state?.surface ===
                                                "recording-retranscribe" &&
                                                cn(
                                                    CONFIRM_DIALOG_RETRANSCRIBE_DESCRIPTION_CLASS,
                                                    "-mt-2 pt-0",
                                                ),
                                            warningSlotProps?.className,
                                        )}
                                    >
                                        {state.warning}
                                    </p>
                                ) : null}
                            </div>
                        ) : null}
                        {failure ? (
                            <Alert
                                className={cn(
                                    state?.surface ===
                                        "recording-retranscribe" &&
                                        "mx-5 w-auto",
                                )}
                                density="comfortable"
                                layout="inline"
                                variant="destructiveSoft"
                            >
                                <AlertTitle className="min-h-0 flex-1 line-clamp-none">
                                    {failure}
                                </AlertTitle>
                            </Alert>
                        ) : null}
                    </div>
                    <DialogFooter
                        {...footerSlotProps}
                        className={cn(
                            "gap-2 sm:justify-end",
                            state?.surface === "recording-retranscribe" &&
                                CONFIRM_DIALOG_RETRANSCRIBE_FOOTER_CLASS,
                            footerSlotProps?.className,
                        )}
                    >
                        <Button
                            {...cancelButtonSlotProps}
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={busy}
                            onClick={() => close(false)}
                            className={cn(
                                state?.surface === "recording-retranscribe" &&
                                    CONFIRM_DIALOG_RETRANSCRIBE_BUTTON_CLASS,
                                state?.surface === "recording-retranscribe" &&
                                    CONFIRM_DIALOG_RETRANSCRIBE_CANCEL_BUTTON_CLASS,
                                cancelButtonSlotProps?.className,
                            )}
                        >
                            {state?.cancelLabel}
                        </Button>
                        <Button
                            {...confirmButtonSlotProps}
                            type="button"
                            variant={confirmButtonVariant}
                            size="sm"
                            // Stays focusable so keyboard focus is not lost.
                            aria-disabled={busy || undefined}
                            aria-busy={busy || undefined}
                            onClick={() => void handleConfirm()}
                            className={cn(
                                "aria-disabled:pointer-events-none aria-disabled:opacity-50",
                                state?.surface === "recording-retranscribe" &&
                                    CONFIRM_DIALOG_RETRANSCRIBE_BUTTON_CLASS,
                                state?.surface === "recording-retranscribe" &&
                                    CONFIRM_DIALOG_RETRANSCRIBE_CONFIRM_BUTTON_CLASS,
                                confirmButtonSlotProps?.className,
                            )}
                        >
                            {busy ? (
                                <Spinner size="2xs" aria-hidden="true" />
                            ) : null}
                            {failure && state?.retryLabel
                                ? state.retryLabel
                                : state?.confirmLabel}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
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
