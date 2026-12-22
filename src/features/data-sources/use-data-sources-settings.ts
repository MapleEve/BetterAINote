"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { createDataSourcesSettingsStore } from "@/features/data-sources/data-sources-settings-store";
import type { SourceProvider } from "@/lib/data-sources/catalog";

const SETTINGS_PROVIDER_ORDER: SourceProvider[] = [
    "dingtalk-a1",
    "ticnote",
    "plaud",
    "feishu-minutes",
    "iflyrec",
];

const SYNCING_POLL_MS = 3000;
const IDLE_POLL_MS = 15000;

export function useDataSourcesSettings() {
    const [store] = useState(createDataSourcesSettingsStore);
    const { edits, savedSources, ...state } = useSyncExternalStore(
        store.subscribe,
        store.getState,
        store.getState,
    );

    useEffect(() => {
        void store.refreshSources();
    }, [store]);

    const isSyncing = savedSources.some(
        (source) => source.syncStatus === "syncing",
    );
    const hasSources = savedSources.length > 0;

    // Background syncs start and finish on their own schedule.
    useEffect(() => {
        if (!hasSources) return;
        const interval = window.setInterval(
            () => void store.loadSources().catch(() => {}),
            isSyncing ? SYNCING_POLL_MS : IDLE_POLL_MS,
        );
        return () => window.clearInterval(interval);
    }, [hasSources, isSyncing, store]);

    const orderedSavedSources = useMemo(
        () =>
            [...savedSources].sort(
                (left, right) =>
                    SETTINGS_PROVIDER_ORDER.indexOf(left.provider) -
                    SETTINGS_PROVIDER_ORDER.indexOf(right.provider),
            ),
        [savedSources],
    );
    const orderedSources = useMemo(
        () =>
            orderedSavedSources.map((source) => ({
                ...source,
                ...edits[source.provider],
            })),
        [edits, orderedSavedSources],
    );

    return { ...store, ...state, orderedSavedSources, orderedSources };
}
