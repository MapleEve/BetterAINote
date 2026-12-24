"use client";

import { useCallback, useRef, useState } from "react";

/**
 * Asks the recording list to be read again. It is separate from the list so
 * that what changes the library, like a sync, can ask before the list reads.
 */
export function useListReload() {
    const [requestVersion, setRequestVersion] = useState(0);
    const quietReloadRef = useRef(false);

    const reload = useCallback(() => {
        setRequestVersion((version) => version + 1);
    }, []);
    // Re-reads the page and its totals in place, without the loading skeleton.
    const reloadQuietly = useCallback(() => {
        quietReloadRef.current = true;
        setRequestVersion((version) => version + 1);
    }, []);

    /** Whether a quiet reload was asked for since the last read; only once. */
    const takeQuietRequest = useCallback(() => {
        const asked = quietReloadRef.current;
        quietReloadRef.current = false;
        return asked;
    }, []);

    return { requestVersion, takeQuietRequest, reload, reloadQuietly };
}
