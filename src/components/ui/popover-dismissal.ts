type DismissEvent = { preventDefault: () => void };
type EscapeEvent = DismissEvent & { isComposing: boolean };
type OutsideEvent = DismissEvent & { target: EventTarget | null };

export type PopoverDismissal = {
    /** The opener toggles the popover itself, so it does not count as outside. */
    isInsideOpener: (target: Element) => boolean;
    /** Keeps the popover open, for example while a save is running. */
    isLocked?: () => boolean;
    /** `restoreFocus` is false when the user went on to something else. */
    onClose: (restoreFocus: boolean) => void;
    /** Returns true when a step inside the popover used the key. */
    onEscape?: () => boolean;
    open: boolean;
};

/**
 * One way for every popover to be left: Escape gives the focus back, a press
 * outside does not. While the closing animation plays nothing closes it again.
 */
export function popoverDismissal({
    isInsideOpener,
    isLocked,
    onClose,
    onEscape,
    open,
}: PopoverDismissal) {
    const keep = () => !open || (isLocked?.() ?? false);
    return {
        // The caller decides where the focus goes, not the unmounting.
        onCloseAutoFocus: (event: DismissEvent) => event.preventDefault(),
        onEscapeKeyDown: (event: EscapeEvent) => {
            event.preventDefault();
            if (event.isComposing || keep() || onEscape?.()) return;
            onClose(true);
        },
        // A menu that opened the popover gives its focus back afterwards.
        onFocusOutside: (event: DismissEvent) => event.preventDefault(),
        onPointerDownOutside: (event: OutsideEvent) => {
            event.preventDefault();
            const { target } = event;
            if (keep()) return;
            if (target instanceof Element && isInsideOpener(target)) return;
            onClose(false);
        },
    };
}
