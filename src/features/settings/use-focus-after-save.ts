"use client";

import { useEffect, useState } from "react";

/**
 * Moves the focus once a save is over and its controls work again. For
 * changes that remove or clear the control the focus was in.
 */
export function useFocusAfterSave(isSaving: boolean) {
    const [targetId, setTargetId] = useState<string | null>(null);

    useEffect(() => {
        if (isSaving || targetId === null) return;
        document.getElementById(targetId)?.focus();
        setTargetId(null);
    }, [isSaving, targetId]);

    return setTargetId;
}

/** The control to go to when `id` leaves the list: its next row, or `fallback`. */
export function getFocusAfterRemoval(
    ids: string[],
    id: string,
    getRowTarget: (id: string) => string,
    fallback: string,
) {
    const next = ids[ids.indexOf(id) + 1];
    return next === undefined ? fallback : getRowTarget(next);
}
