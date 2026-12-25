"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { SOURCE_PROVIDER_MARKS } from "@/components/business/source-providers";
import {
    type ActivityActionState,
    type ActivitySyncResult,
    type ActivitySyncState,
    type ActivityWorkerStatus,
    buildActivityItems,
    countPendingActivityItems,
    failedActivitySources,
    getActivityPanelState,
    hasActivityProblem,
    isActivityWorkerDown,
    sourceSyncFailedActivityId,
} from "@/features/dashboard/components/activity-items";
import type { TranscriptionJobData } from "@/features/dashboard/transcript-data";
import type { Translator } from "@/features/dashboard/translator";
import { useActivityDismissals } from "@/features/dashboard/use-activity-dismissals";
import { useTranscriptionActivity } from "@/features/dashboard/use-transcription-activity";
import type { DataSourceDisplayState } from "@/lib/data-sources/presentation";
import type { UiLanguage } from "@/lib/i18n";
import type { PublicTranscriptionJob } from "@/lib/transcription/job-state";
import type { Recording } from "@/types/recording";

type SyncNoticeSnapshot = {
    buttonState: ActivitySyncState;
    dataSources: readonly DataSourceDisplayState[];
    isAutoSyncing: boolean;
    lastSyncResult: ActivitySyncResult | null;
    workerStatus: ActivityWorkerStatus | null;
    syncFinishedAt: number | null | undefined;
    lastFinishedAt: number | null;
};

/**
 * The entries of the notice panel and of the bell: syncs and transcription runs
 * of all recordings, what the user dismissed and what an entry's button did.
 */
export function useActivityNotices({
    sync: {
        buttonState,
        dataSources,
        isAutoSyncing,
        lastSyncResult,
        workerStatus,
        syncFinishedAt,
        lastFinishedAt,
    },
    liveJobs,
    liveRecordings,
    onListBehind,
    replacesTranscript,
    resolvedRecordingIds,
    language,
    t,
}: {
    sync: SyncNoticeSnapshot;
    liveJobs: Map<string, TranscriptionJobData>;
    liveRecordings: Recording[];
    onListBehind: () => void;
    replacesTranscript?: (
        recordingId: string,
        job: PublicTranscriptionJob,
    ) => boolean;
    resolvedRecordingIds: ReadonlySet<string>;
    language: UiLanguage;
    t: Translator;
}) {
    const [itemActionStates, setItemActionStates] = useState<
        ReadonlyMap<string, ActivityActionState>
    >(() => new Map());
    // The notices cover every recording; the list shows its own page.
    const activity = useTranscriptionActivity({
        lastSyncResult,
        liveJobs: liveJobs as ReadonlyMap<string, PublicTranscriptionJob>,
        liveRecordings,
        onListBehind,
        resolvedRecordingIds,
        syncFinishedAt,
    });
    const activityItems = useMemo(
        () =>
            buildActivityItems({
                failedSources: failedActivitySources(dataSources, language),
                isAutoSyncing,
                lastSyncResult,
                workerStatus,
                liveJobs: activity.jobs,
                replacesTranscript,
                resolvedRecordingIds: activity.resolvedRecordingIds,
                recordingNameById: activity.recordingNameById,
                t,
            }),
        [
            dataSources,
            isAutoSyncing,
            language,
            lastSyncResult,
            activity.jobs,
            activity.recordingNameById,
            activity.resolvedRecordingIds,
            replacesTranscript,
            t,
            workerStatus,
        ],
    );
    const activityIsSyncing = Boolean(
        isAutoSyncing ||
            workerStatus?.isRunning ||
            workerStatus?.manualTriggerRequestedAt,
    );
    const {
        dismissActivityItem,
        dismissedActivityIds,
        restoreDismissedActivity,
    } = useActivityDismissals({
        isSyncing: activityIsSyncing,
        jobs: activity.jobs,
        workerHealthy: workerStatus?.healthy === true,
    });
    const visibleActivityItems = activityItems.filter(
        (item) => !dismissedActivityIds.has(item.id),
    );
    const activityItemIdsKey = activityItems.map((item) => item.id).join("\n");
    useEffect(() => {
        // A retried failure leaves the list while the job runs; if it fails
        // again later, its item must start from a fresh retry action.
        const currentIds = new Set(activityItemIdsKey.split("\n"));
        setItemActionStates((states) => {
            const stale = [...states.keys()].filter(
                (id) => !currentIds.has(id),
            );
            if (stale.length === 0) return states;
            const next = new Map(states);
            for (const id of stale) next.delete(id);
            return next;
        });
    }, [activityItemIdsKey]);
    // Dismissing a sync outcome covers that outcome only, so each new result
    // notifies again. Results are compared by identity and finish time because
    // a short background sync can fall between two status polls.
    // biome-ignore lint/correctness/useExhaustiveDependencies: a new result is the trigger
    useEffect(() => {
        restoreDismissedActivity(["source-sync-error", "source-sync-success"]);
    }, [lastSyncResult, restoreDismissedActivity]);
    // biome-ignore lint/correctness/useExhaustiveDependencies: a finished sync is the trigger
    useEffect(() => {
        restoreDismissedActivity([
            "source-sync-summary",
            ...SOURCE_PROVIDER_MARKS.map(({ key }) =>
                sourceSyncFailedActivityId(key),
            ),
        ]);
    }, [lastFinishedAt, restoreDismissedActivity]);

    const setItemActionState = useCallback(
        (itemId: string, state: ActivityActionState) => {
            setItemActionStates((states) => new Map(states).set(itemId, state));
        },
        [],
    );

    return {
        /** What the panel and the bell show. */
        panel: {
            items: visibleActivityItems,
            pendingCount: countPendingActivityItems(visibleActivityItems),
            hasProblem: hasActivityProblem(activityItems),
            panelState: getActivityPanelState(
                visibleActivityItems,
                buttonState,
                isActivityWorkerDown(activityItems),
            ),
            itemActionStates,
            onDismissItem: dismissActivityItem,
        },
        setItemActionState,
        canRetranscribe: activity.canRetranscribe,
        /** Drops a deleted recording at once. */
        forget: activity.forget,
    };
}
