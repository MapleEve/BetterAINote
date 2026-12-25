"use client";

import { useCallback, useEffect, useState } from "react";
import {
    activityDismissalFingerprint,
    mergeActivityDismissals,
    readPersistedActivityDismissals,
    recordActivityDismissal,
    writePersistedActivityDismissals,
} from "@/features/dashboard/activity-dismissals";
import {
    type ActivityItem,
    getExpiredActivityDismissals,
} from "@/features/dashboard/components/activity-items";
import type { PublicTranscriptionJob } from "@/lib/transcription/job-state";

/**
 * Which notices the user dismissed, persisted across reloads and restarts.
 * Each dismissal stores an occurrence fingerprint so the same notice stays
 * hidden while a later transcription run, sync round, or worker outage
 * notifies again.
 */
export function useActivityDismissals({
    isSyncing,
    items = [],
    jobs,
    workerHealthy,
}: {
    isSyncing: boolean;
    items?: readonly ActivityItem[];
    jobs: ReadonlyMap<string, PublicTranscriptionJob>;
    workerHealthy: boolean;
}) {
    // Item id to the occurrence fingerprint it was dismissed for.
    const [dismissedActivityIds, setDismissedActivityIds] = useState<
        ReadonlyMap<string, string | undefined>
    >(() => new Map());
    const [storageLoaded, setStorageLoaded] = useState(false);

    useEffect(() => {
        const persisted = readPersistedActivityDismissals();
        if (persisted.size > 0) {
            setDismissedActivityIds((current) =>
                mergeActivityDismissals(persisted, current),
            );
        }
        setStorageLoaded(true);
    }, []);

    useEffect(() => {
        if (!storageLoaded) return;
        writePersistedActivityDismissals(dismissedActivityIds);
    }, [dismissedActivityIds, storageLoaded]);

    // A key instead of `jobs`: that map can be rebuilt on every render, and an
    // effect that sets state on each new one would never settle.
    const expiredKey = getExpiredActivityDismissals(dismissedActivityIds, {
        currentItems: items,
        dismissedRuns: dismissedActivityIds,
        isSyncing,
        liveJobs: jobs,
        workerHealthy,
    }).join("\n");

    const restoreDismissedActivity = useCallback((ids: readonly string[]) => {
        setDismissedActivityIds((current) => {
            if (!ids.some((id) => current.has(id))) return current;
            const next = new Map(current);
            for (const id of ids) next.delete(id);
            return next;
        });
    }, []);
    useEffect(() => {
        if (expiredKey) restoreDismissedActivity(expiredKey.split("\n"));
    }, [expiredKey, restoreDismissedActivity]);

    const dismissActivityItem = useCallback(
        (item: ActivityItem) => {
            const fingerprint = activityDismissalFingerprint(item, jobs);
            setDismissedActivityIds((current) => {
                if (
                    current.has(item.id) &&
                    current.get(item.id) === fingerprint
                ) {
                    return current;
                }
                return recordActivityDismissal(current, item.id, fingerprint);
            });
        },
        [jobs],
    );

    return {
        dismissActivityItem,
        dismissedActivityIds,
        restoreDismissedActivity,
        storageLoaded,
    };
}
