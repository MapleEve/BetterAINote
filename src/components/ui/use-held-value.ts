import { useRef } from "react";

/** Keeps showing the last value while an overlay plays its closing animation. */
export function useHeldValue<T>(open: boolean, value: T): T {
    const heldRef = useRef(value);
    if (open) heldRef.current = value;
    return heldRef.current;
}
