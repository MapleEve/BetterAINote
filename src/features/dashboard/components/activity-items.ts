import { activityDismissalFingerprint } from "@/features/dashboard/activity-dismissals";
import {
    type DataSourceDisplayState,
    getSourceProviderLabel,
} from "@/lib/data-sources/presentation";
import type { UiLanguage } from "@/lib/i18n";
import { getTranscriptionJobStateLabelKey } from "@/lib/transcription/job-display";
import {
    isActiveTranscriptionJob,
    type PublicTranscriptionJob,
} from "@/lib/transcription/job-state";

export type ActivityTone = "loading" | "error" | "warn" | "success" | "info";
export type ActivityAction =
    | "sync"
    | "settings"
    | "recording"
    | "retry-transcription";
export type ActivityActionState = "idle" | "busy" | "done" | "error";

export interface ActivityItem {
    id: string;
    tone: ActivityTone;
    title: string;
    body: string;
    /** Left out when the time is not known. */
    occurredAt?: Date | string | null;
    action?: ActivityAction;
    recordingId?: string;
    /** Completion notices disappear once the user opens them. */
    dismissOnOpen?: boolean;
}

/** The four Activity Center states of the SOT notification panel. */
export type ActivityPanelState =
    | "default"
    | "empty"
    | "syncing"
    | "worker-down";

export type ActivitySyncState =
    | "idle"
    | "queued"
    | "running"
    | "success"
    | "error";

type Translator = (
    key: string,
    replacements?: Record<string, string | number>,
) => string;

export interface ActivityFailedSource {
    finishedAt?: string | null;
    name: string;
    permissionDenied: boolean;
    provider: string;
}

/** A paused source keeps its old error; it did not fail this time. */
export function failedActivitySources(
    sources: readonly DataSourceDisplayState[],
    language: UiLanguage,
): ActivityFailedSource[] {
    return sources
        .filter((source) => source.enabled && source.lastSyncError)
        .map((source) => ({
            finishedAt: source.lastSyncFinishedAt,
            name: getSourceProviderLabel(source.provider, language),
            permissionDenied: source.lastSyncError === "permission-denied",
            provider: source.provider,
        }));
}

export function sourceSyncFailedActivityId(provider: string) {
    return `source-sync-failed-${provider}`;
}

export const WORKER_UNAVAILABLE_ACTIVITY_ID = "worker-unavailable";

export interface ActivityWorkerStatus {
    healthy: boolean;
    lastHeartbeatAt: Date | null;
    lastStartedAt: Date | null;
    lastFinishedAt: Date | null;
    isRunning: boolean;
    manualTriggerRequestedAt: Date | null;
    lastSummary: {
        newRecordings: number;
        updatedRecordings: number;
        removedRecordings: number;
        errorCount: number;
    } | null;
}

export interface ActivitySyncResult {
    success: boolean;
    newRecordings?: number;
    error?: string;
    finishedAt: Date;
}

/**
 * Derives the Activity Center items from the same sources as the recording
 * list and the transcription panel: the sync worker status and the shared
 * per-recording transcription job state.
 */
export function buildActivityItems(input: {
    /** Sources whose last sync failed, as far as that is known. */
    failedSources: readonly ActivityFailedSource[];
    isAutoSyncing: boolean;
    lastSyncResult: ActivitySyncResult | null;
    workerStatus: ActivityWorkerStatus | null;
    liveJobs: ReadonlyMap<string, PublicTranscriptionJob>;
    resolvedRecordingIds: ReadonlySet<string>;
    recordingNameById: ReadonlyMap<string, string>;
    replacesTranscript?: (
        recordingId: string,
        job: PublicTranscriptionJob,
    ) => boolean;
    t: Translator;
}): ActivityItem[] {
    const {
        failedSources,
        isAutoSyncing,
        lastSyncResult,
        liveJobs,
        recordingNameById,
        replacesTranscript,
        resolvedRecordingIds,
        t,
        workerStatus,
    } = input;
    const items: ActivityItem[] = [];

    // isAutoSyncing also covers a queued request, so check for that first.
    if (workerStatus?.manualTriggerRequestedAt && !workerStatus.isRunning) {
        items.push({
            id: "source-sync-queued",
            tone: "loading",
            title: t("activityOverlay.items.updateQueuedTitle"),
            body: t("activityOverlay.items.updateQueuedBody"),
            occurredAt: workerStatus.manualTriggerRequestedAt,
        });
    } else if (workerStatus?.isRunning || isAutoSyncing) {
        items.push({
            id: "source-sync-running",
            tone: "loading",
            title: t("activityOverlay.items.sourceUpdatingTitle"),
            body: t("activityOverlay.items.sourceUpdatingBody"),
            occurredAt: workerStatus?.isRunning
                ? workerStatus.lastStartedAt
                : null,
            action: "sync",
        });
    }

    if (lastSyncResult?.success === false) {
        items.push({
            id: "source-sync-error",
            tone: "error",
            title: t("activityOverlay.items.sourceUpdateFailedTitle"),
            body:
                lastSyncResult.error ??
                t("activityOverlay.items.sourceUpdateFailedBody"),
            occurredAt: lastSyncResult.finishedAt,
            action: "sync",
        });
    }
    if (workerStatus && !workerStatus.healthy && workerStatus.lastHeartbeatAt) {
        // The worker runs both source updates and transcription jobs; keep it
        // separate from sync errors so users do not blame the source, and list
        // it next to them so an old failure cannot hide an outage. It only
        // heartbeats for users it serves, so a missing heartbeat is not an
        // outage; a stale one is.
        items.push({
            id: WORKER_UNAVAILABLE_ACTIVITY_ID,
            tone: "error",
            title: t("activityOverlay.items.workerDownTitle"),
            body: t("activityOverlay.items.workerDownBody"),
            occurredAt: workerStatus.lastHeartbeatAt,
            action: "settings",
        });
    }

    if (lastSyncResult?.success && (lastSyncResult.newRecordings ?? 0) > 0) {
        items.push({
            id: "source-sync-success",
            tone: "success",
            title: t("activityOverlay.items.sourceUpdateCompleteTitle"),
            body: t("activityOverlay.items.importedRecordings", {
                count: lastSyncResult.newRecordings ?? 0,
            }),
            occurredAt: lastSyncResult.finishedAt,
        });
    } else if (
        (workerStatus?.lastSummary?.errorCount ?? 0) > 0 &&
        failedSources.length > 0
    ) {
        // Name the sources; the status row already says that something failed.
        for (const source of failedSources) {
            items.push({
                id: sourceSyncFailedActivityId(source.provider),
                tone: "error",
                title: t("activityOverlay.items.sourceSyncFailedTitle", {
                    source: source.name,
                }),
                body: t(
                    source.permissionDenied
                        ? "activityOverlay.items.sourcePermissionBody"
                        : "activityOverlay.items.sourceSyncFailedBody",
                ),
                occurredAt: source.finishedAt ?? workerStatus?.lastFinishedAt,
                action: source.permissionDenied ? "settings" : "sync",
            });
        }
    } else if (workerStatus?.lastSummary) {
        const summary = workerStatus.lastSummary;
        items.push({
            id: "source-sync-summary",
            tone: summary.errorCount > 0 ? "warn" : "success",
            title: t(
                summary.errorCount > 0
                    ? "activityOverlay.items.sourceUpdatePartialTitle"
                    : "activityOverlay.items.lastUpdateCompleteTitle",
            ),
            body: t(
                summary.errorCount > 0
                    ? "activityOverlay.items.syncPartialSummary"
                    : "activityOverlay.items.syncSummary",
                {
                    errors: summary.errorCount,
                    new: summary.newRecordings,
                    removed: summary.removedRecordings,
                    updated: summary.updatedRecordings,
                },
            ),
            occurredAt: workerStatus.lastFinishedAt,
            action: summary.errorCount > 0 ? "sync" : undefined,
        });
    }

    for (const [recordingId, job] of liveJobs) {
        const name =
            recordingNameById.get(recordingId) ??
            t("activityOverlay.items.untitledRecording");
        const stateLabelKey = getTranscriptionJobStateLabelKey(job);
        if (isActiveTranscriptionJob(job) && stateLabelKey) {
            items.push({
                id: `transcription-active-${recordingId}`,
                tone: "loading",
                title: name,
                body: t("activityOverlay.items.transcriptionActive", {
                    status: t(stateLabelKey),
                }),
                occurredAt: job.requestedAt,
                action: "recording",
                recordingId,
            });
            continue;
        }
        if (job.status === "failed") {
            items.push({
                id: `transcription-failed-${recordingId}`,
                tone: "warn",
                title: t("activityOverlay.items.transcriptionFailedTitle", {
                    name,
                }),
                body: t(
                    `transcriptionFailure.${job.failureReason ?? "unknown"}`,
                ),
                occurredAt: job.completedAt,
                action: "retry-transcription",
                recordingId,
            });
            continue;
        }
        if (
            job.status === "succeeded" &&
            resolvedRecordingIds.has(recordingId)
        ) {
            const replaced = replacesTranscript?.(recordingId, job) ?? false;
            items.push({
                id: `transcription-resolved-${recordingId}`,
                tone: "success",
                title: name,
                body: t(
                    replaced
                        ? "activityOverlay.items.transcriptionResolvedBody"
                        : "activityOverlay.items.transcriptionFirstResolvedBody",
                ),
                occurredAt: job.completedAt,
                action: "recording",
                recordingId,
                dismissOnOpen: true,
            });
        }
    }

    return items;
}

/**
 * Dismissals that no longer apply because the condition behind them ended or
 * restarted, so the next occurrence notifies again. An item that is merely
 * absent keeps its dismissal. When `currentItems` is provided, sync outcomes,
 * per-source sync failures, and worker outages expire whenever their occurrence
 * fingerprint advances to a new round.
 *
 * With the run a transcription notice was dismissed for (`requestedAt`), only
 * that decides: a later run notifies again, also one that failed between two
 * status requests, and an older snapshot changes nothing.
 */
export function getExpiredActivityDismissals(
    dismissedIds: Pick<ReadonlySet<string>, "has">,
    input: {
        isSyncing: boolean;
        workerHealthy: boolean;
        liveJobs: ReadonlyMap<string, PublicTranscriptionJob>;
        dismissedRuns?: ReadonlyMap<string, string | undefined>;
        currentItems?: readonly ActivityItem[];
    },
): string[] {
    const expired: string[] = [];
    const seen = new Set<string>();
    const expire = (id: string) => {
        if (dismissedIds.has(id) && !seen.has(id)) {
            seen.add(id);
            expired.push(id);
        }
    };
    if (input.workerHealthy) expire(WORKER_UNAVAILABLE_ACTIVITY_ID);
    if (!input.isSyncing) {
        expire("source-sync-running");
        expire("source-sync-queued");
    }
    for (const [recordingId, job] of input.liveJobs) {
        const active = isActiveTranscriptionJob(job);
        const activeId = `transcription-active-${recordingId}`;
        for (const id of [
            activeId,
            `transcription-failed-${recordingId}`,
            `transcription-resolved-${recordingId}`,
        ]) {
            const stateEnded = id === activeId ? !active : active;
            const run = input.dismissedRuns?.get(id);
            if (!run || !job.requestedAt) {
                if (stateEnded) expire(id);
            } else if (
                job.requestedAt > run ||
                (job.requestedAt === run && id === activeId && stateEnded)
            ) {
                expire(id);
            }
        }
    }
    if (input.currentItems) {
        for (const item of input.currentItems) {
            if (!dismissedIds.has(item.id) || item.recordingId) continue;
            if (
                item.id === "source-sync-running" ||
                item.id === "source-sync-queued"
            ) {
                continue;
            }
            const dismissedFingerprint = input.dismissedRuns?.get(item.id);
            const currentFingerprint = activityDismissalFingerprint(
                item,
                input.liveJobs,
            );
            if (!currentFingerprint) continue;
            if (item.id === WORKER_UNAVAILABLE_ACTIVITY_ID) {
                if (
                    dismissedFingerprint &&
                    currentFingerprint > dismissedFingerprint
                ) {
                    expire(item.id);
                }
                continue;
            }
            if (currentFingerprint !== dismissedFingerprint) {
                expire(item.id);
            }
        }
    }
    return expired;
}

/** Items that still need attention and are counted on the bell badge. */
export function countPendingActivityItems(items: readonly ActivityItem[]) {
    return items.filter(
        (item) =>
            item.tone === "error" ||
            item.tone === "warn" ||
            (item.action !== undefined && item.tone !== "success"),
    ).length;
}

/** Problems persist after their notice is dismissed; pass all items. */
export function hasActivityProblem(items: readonly ActivityItem[]) {
    return items.some((item) => item.tone === "error" || item.tone === "warn");
}

export function isActivityWorkerDown(items: readonly ActivityItem[]) {
    return items.some((item) => item.id === WORKER_UNAVAILABLE_ACTIVITY_ID);
}

/**
 * `items` are the ones shown; dismissing the outage notice does not end the
 * outage, so callers pass `workerDown` from the undismissed items.
 */
export function getActivityPanelState(
    items: readonly ActivityItem[],
    syncState: ActivitySyncState,
    workerDown: boolean = isActivityWorkerDown(items),
): ActivityPanelState {
    if (workerDown) {
        return "worker-down";
    }
    if (syncState === "running" || syncState === "queued") {
        return "syncing";
    }
    return items.length > 0 ? "default" : "empty";
}
