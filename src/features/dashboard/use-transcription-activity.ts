"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
    activityRefreshKey,
    activityRunKey,
    areActivityEntriesEqual,
    findRunsTheListMissed,
    mergeActivityJobs,
} from "@/features/dashboard/transcription-activity";
import {
    startBrowserInterval,
    stopBrowserInterval,
} from "@/lib/platform/browser-shell";
import {
    isActiveTranscriptionJob,
    type PublicTranscriptionJob,
    type TranscriptionActivityEntry,
} from "@/lib/transcription/job-state";
import { getTranscriptionActivity } from "@/services/transcription";

/** The interval of the per-recording transcription status poll. */
export const ACTIVE_ACTIVITY_POLL_MS = 3000;
/**
 * The interval of the sync status refresh. The background worker can start a
 * transcription on its own, so this also runs while nothing is active.
 */
export const IDLE_ACTIVITY_POLL_MS = 30000;
/**
 * A list reload can fail quietly or keep its rows, so it is asked for again
 * after later answers, this often per run at most.
 */
export const MAX_LIST_RELOADS_PER_RUN = 3;

interface ActivitySnapshot {
    completedSince: string;
    entries: ReadonlyMap<string, TranscriptionActivityEntry>;
}

const NO_ENTRIES: ActivitySnapshot["entries"] = new Map();

/**
 * The transcription runs behind the notices and the bell, over all recordings.
 * A request that fails leaves the last answer in place.
 */
export function useTranscriptionActivity({
    lastSyncResult,
    liveJobs,
    liveRecordings,
    onListBehind,
    resolvedRecordingIds,
    syncFinishedAt,
}: {
    /** The outcome of a sync run from this page. */
    lastSyncResult: object | null;
    /** The runs of the current list page. */
    liveJobs: ReadonlyMap<string, PublicTranscriptionJob>;
    liveRecordings: readonly {
        id: string;
        filename: string;
        audioUrl?: string | null;
    }[];
    /** The list has to reload to show a run it has not heard of. */
    onListBehind: () => void;
    resolvedRecordingIds: ReadonlySet<string>;
    /** `undefined` until the sync status is known. */
    syncFinishedAt: number | null | undefined;
}) {
    const [snapshot, setSnapshot] = useState<ActivitySnapshot | null>(null);
    const openedAtRef = useRef(performance.now());
    const completedSinceRef = useRef<string | null>(null);
    const sentRef = useRef(0);
    const appliedRef = useRef(0);
    const requestsRef = useRef(new Set<AbortController>());
    // The state again, to compare an answer without setting it.
    const snapshotRef = useRef<ActivitySnapshot | null>(null);
    const show = useCallback((next: ActivitySnapshot) => {
        snapshotRef.current = next;
        setSnapshot(next);
    }, []);

    const listRef = useRef({ liveJobs, liveRecordings, onListBehind });
    listRef.current = { liveJobs, liveRecordings, onListBehind };
    const shownRunsRef = useRef(new Set<string>());
    const listReloadsRef = useRef(new Map<string, number>());
    /**
     * Reloads the list for runs it lacks: at once for a new one, and again only
     * after a later answer, so that a reload has time to arrive.
     */
    const reloadListForMissedRuns = useCallback(
        (
            entries: ActivitySnapshot["entries"],
            list: typeof listRef.current,
            afterAnswer: boolean,
        ) => {
            const reloads = listReloadsRef.current;
            const due = findRunsTheListMissed({
                entries,
                liveJobs: list.liveJobs,
                liveRecordings: list.liveRecordings,
                shownRuns: shownRunsRef.current,
            }).filter((run) => {
                const asked = reloads.get(run) ?? 0;
                return afterAnswer
                    ? asked > 0 && asked < MAX_LIST_RELOADS_PER_RUN
                    : asked === 0;
            });
            if (due.length === 0) return;
            for (const run of due)
                reloads.set(run, (reloads.get(run) ?? 0) + 1);
            list.onListBehind();
        },
        [],
    );

    const refresh = useCallback(async () => {
        sentRef.current += 1;
        const request = sentRef.current;
        const controller = new AbortController();
        requestsRef.current.add(controller);
        try {
            const data = await getTranscriptionActivity(
                completedSinceRef.current,
                controller.signal,
            );
            // An older answer must not replace a newer one.
            if (controller.signal.aborted || request <= appliedRef.current) {
                return;
            }
            appliedRef.current = request;
            // "Completed since this page was opened", in the server's time.
            completedSinceRef.current ??= new Date(
                Date.parse(data.checkedAt) -
                    (performance.now() - openedAtRef.current),
            ).toISOString();
            const entries = new Map(
                data.entries.map((entry) => [entry.recordingId, entry]),
            );
            const shown = snapshotRef.current;
            // Unchanged answers must not draw the whole workstation again.
            if (!shown || !areActivityEntriesEqual(shown.entries, entries)) {
                show({ completedSince: completedSinceRef.current, entries });
            }
            reloadListForMissedRuns(entries, listRef.current, true);
        } catch {
            // What is shown stays; the next request tries again.
        } finally {
            requestsRef.current.delete(controller);
        }
    }, [reloadListForMissedRuns, show]);

    useEffect(() => {
        const requests = requestsRef.current;
        void refresh();
        return () => {
            for (const request of requests) request.abort();
            requests.clear();
        };
    }, [refresh]);

    const observedSyncRef = useRef<number | null | undefined>(undefined);
    useEffect(() => {
        if (syncFinishedAt === undefined) return;
        const previous = observedSyncRef.current;
        observedSyncRef.current = syncFinishedAt;
        if (previous !== undefined && previous !== syncFinishedAt) {
            void refresh();
        }
    }, [refresh, syncFinishedAt]);
    useEffect(() => {
        if (lastSyncResult) void refresh();
    }, [lastSyncResult, refresh]);

    const entries = snapshot?.entries ?? NO_ENTRIES;
    const merged = useMemo(
        () =>
            mergeActivityJobs({
                entries,
                liveJobs,
                liveRecordings,
                resolvedRecordingIds,
            }),
        [entries, liveJobs, liveRecordings, resolvedRecordingIds],
    );

    const hasActiveRun = [...merged.jobs.values()].some(
        isActiveTranscriptionJob,
    );
    useEffect(() => {
        const interval = startBrowserInterval(
            () => void refresh(),
            hasActiveRun ? ACTIVE_ACTIVITY_POLL_MS : IDLE_ACTIVITY_POLL_MS,
        );
        return () => stopBrowserInterval(interval);
    }, [hasActiveRun, refresh]);

    const refreshKey = snapshot
        ? activityRefreshKey({
              completedSince: snapshot.completedSince,
              entries,
              liveJobs,
              liveRecordings,
          })
        : "";
    useEffect(() => {
        if (refreshKey) void refresh();
    }, [refresh, refreshKey]);

    useEffect(() => {
        for (const [recordingId, job] of liveJobs) {
            shownRunsRef.current.add(activityRunKey(recordingId, job));
        }
        reloadListForMissedRuns(
            entries,
            { liveJobs, liveRecordings, onListBehind },
            false,
        );
    }, [
        entries,
        liveJobs,
        liveRecordings,
        onListBehind,
        reloadListForMissedRuns,
    ]);

    const canRetranscribe = useCallback(
        (recordingId: string) => {
            const listed = liveRecordings.find(
                (recording) => recording.id === recordingId,
            );
            return listed
                ? Boolean(listed.audioUrl)
                : entries.get(recordingId)?.canRetranscribe === true;
        },
        [entries, liveRecordings],
    );

    /** Drops a deleted recording at once. */
    const forget = useCallback(
        (recordingId: string) => {
            // Answers already on the way may still name it.
            appliedRef.current = sentRef.current;
            const shown = snapshotRef.current;
            if (shown?.entries.has(recordingId)) {
                const entries = new Map(shown.entries);
                entries.delete(recordingId);
                show({ ...shown, entries });
            }
            void refresh();
        },
        [refresh, show],
    );

    return { ...merged, canRetranscribe, forget };
}
