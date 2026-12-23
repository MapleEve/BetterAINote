"use client";

import { useCallback, useEffect, useState } from "react";
import {
    type ActivityItem,
    getExpiredActivityDismissals,
} from "@/features/dashboard/components/activity-items";
import type { PublicTranscriptionJob } from "@/lib/transcription/job-state";

/**
 * Which notices the user dismissed, kept until the page is closed. A dismissal
 * of a transcription notice remembers its run, so only a later run notifies
 * again.
 */
export function useActivityDismissals({
    isSyncing,
    jobs,
    workerHealthy,
}: {
    isSyncing: boolean;
    jobs: ReadonlyMap<string, PublicTranscriptionJob>;
    workerHealthy: boolean;
}) {
    // Item id to the run it was about, if it was about one.
    const [dismissedActivityIds, setDismissedActivityIds] = useState<
        ReadonlyMap<string, string | undefined>
    >(() => new Map());

    // A key instead of `jobs`: that map can be rebuilt on every render, and an
    // effect that sets state on each new one would never settle.
    const expiredKey = getExpiredActivityDismissals(dismissedActivityIds, {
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
            setDismissedActivityIds((current) => {
                if (current.has(item.id)) return current;
                const run = item.recordingId
                    ? jobs.get(item.recordingId)?.requestedAt
                    : undefined;
                return new Map(current).set(item.id, run);
            });
        },
        [jobs],
    );

    return {
        dismissActivityItem,
        dismissedActivityIds,
        restoreDismissedActivity,
    };
}
