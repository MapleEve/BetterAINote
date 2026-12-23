"use client";

import { useEffect, useState } from "react";
import { isFocusLost } from "@/lib/focus";

/**
 * Once a save is over, moves a lost focus to the first of the given elements
 * that is on the page. For changes that remove or clear the control the focus
 * was in; a focus the user has moved meanwhile stays where it is.
 */
export function useFocusAfterSave(isSaving: boolean) {
    const [targetIds, setTargetIds] = useState<string[] | null>(null);

    useEffect(() => {
        if (isSaving || targetIds === null) return;
        setTargetIds(null);
        if (!isFocusLost()) return;
        for (const id of targetIds) {
            const target = document.getElementById(id);
            if (!target) continue;
            target.focus();
            return;
        }
    }, [isSaving, targetIds]);

    return setTargetIds;
}

/** The item after `id`, which takes its place once it is gone. */
export function getNextId(items: { id: string }[], id: string) {
    return items[items.findIndex((item) => item.id === id) + 1]?.id;
}
