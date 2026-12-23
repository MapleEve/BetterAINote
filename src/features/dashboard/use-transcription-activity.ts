"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
    activityRefreshKey,
    activityRunKey,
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
            setSnapshot({
                completedSince: completedSinceRef.current,
                entries: new Map(
                    data.entries.map((entry) => [entry.recordingId, entry]),
                ),
            });
        } catch {
            // What is shown stays; the next request tries again.
        } finally {
            requestsRef.current.delete(controller);
        }
    }, []);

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

    const shownRunsRef = useRef(new Set<string>());
    useEffect(() => {
        const shownRuns = shownRunsRef.current;
        for (const [recordingId, job] of liveJobs) {
            shownRuns.add(activityRunKey(recordingId, job));
        }
        const missed = findRunsTheListMissed({
            entries,
            liveJobs,
            liveRecordings,
            shownRuns,
        });
        if (missed.length === 0) return;
        for (const run of missed) shownRuns.add(run);
        onListBehind();
    }, [entries, liveJobs, liveRecordings, onListBehind]);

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
            setSnapshot((current) => {
                if (!current?.entries.has(recordingId)) return current;
                const next = new Map(current.entries);
                next.delete(recordingId);
                return { ...current, entries: next };
            });
            void refresh();
        },
        [refresh],
    );

    return { ...merged, canRetranscribe, forget };
}
