/**
 * Whether the focus went away with the control it was in, rather than to a
 * place the user chose: nowhere, on a disabled control, on the dialog itself,
 * or in a dialog that is closing.
 */
export function isFocusLost() {
    const active = document.activeElement;
    return (
        !active ||
        active === document.body ||
        active.matches(':disabled, [role="dialog"]') ||
        active.closest('[role="dialog"][data-state="closed"]') !== null
    );
}
