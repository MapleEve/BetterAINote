import { useCallback, useEffect, useRef, useState } from "react";
import type { DataSourceDisplayState } from "@/lib/data-sources/presentation";
import { getDataSources } from "@/services/data-sources";

/**
 * The connected sources and the outcome of their last sync. They are read
 * again after every sync, also one that ran in the background.
 *
 * `syncFinishedAt` is `undefined` until the sync status is known and `null`
 * while nothing has been synced yet.
 */
export function useDashboardDataSources(
    syncFinishedAt: number | null | undefined,
) {
    const [dataSources, setDataSources] = useState<DataSourceDisplayState[]>(
        [],
    );
    const [isLoading, setIsLoading] = useState(true);
    const [loadFailed, setLoadFailed] = useState(false);
    const requestRef = useRef(0);
    const hasLoadedRef = useRef(false);

    /** `quiet` keeps what is shown if the sources cannot be read right now. */
    const load = useCallback(async ({ quiet = false } = {}) => {
        requestRef.current += 1;
        const request = requestRef.current;
        // An older answer must not replace a newer one.
        const isLatest = () => request === requestRef.current;
        if (!quiet) setIsLoading(true);
        try {
            const data = await getDataSources();
            if (!isLatest()) return;
            hasLoadedRef.current = true;
            setDataSources(data.sources);
            setLoadFailed(false);
        } catch {
            if (isLatest() && !(quiet && hasLoadedRef.current)) {
                setLoadFailed(true);
            }
        } finally {
            if (isLatest()) setIsLoading(false);
        }
    }, []);

    useEffect(() => {
        void load();
    }, [load]);

    const observedSyncRef = useRef<number | null | undefined>(undefined);
    useEffect(() => {
        if (syncFinishedAt === undefined) return;
        const previous = observedSyncRef.current;
        observedSyncRef.current = syncFinishedAt;
        // The first status only tells when the last sync ended.
        if (previous === undefined || previous === syncFinishedAt) return;
        if (syncFinishedAt !== null) void load({ quiet: true });
    }, [load, syncFinishedAt]);

    return { dataSources, isLoading, load, loadFailed };
}
