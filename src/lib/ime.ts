/**
 * Whether a key belongs to an input method, for example the Enter that picks a
 * candidate. Some engines end the composition first and only report key code
 * 229.
 */
export function isComposingKey(event: {
    keyCode?: number;
    nativeEvent: { isComposing: boolean };
}) {
    return event.nativeEvent.isComposing || event.keyCode === 229;
}
