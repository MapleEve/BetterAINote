"use client";

import {
    AlertTriangle,
    Bell,
    CheckCircle,
    CircleAlert,
    Loader,
    ServerCrash,
    Settings,
    X,
} from "lucide-react";
import type { KeyboardEvent as ReactKeyboardEvent, Ref } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
    Card,
    CardAction,
    CardContent,
    CardHeader,
    CardTitle,
} from "@/components/ui/card";
import {
    Empty,
    EmptyDescription,
    EmptyHeader,
    EmptyMedia,
    EmptyTitle,
} from "@/components/ui/empty";
import { Separator } from "@/components/ui/separator";
import { formatTimeAgo } from "@/lib/format-date";
import type { UiLanguage } from "@/lib/i18n";
import { getTranscriptionJobStateLabelKey } from "@/lib/transcription/job-display";
import {
    isActiveTranscriptionJob,
    type PublicTranscriptionJob,
} from "@/lib/transcription/job-state";
import { cn } from "@/lib/utils";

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
    isAutoSyncing: boolean;
    lastSyncResult: ActivitySyncResult | null;
    workerStatus: ActivityWorkerStatus | null;
    liveJobs: ReadonlyMap<string, PublicTranscriptionJob>;
    resolvedRecordingIds: ReadonlySet<string>;
    recordingNameById: ReadonlyMap<string, string>;
    t: Translator;
}): ActivityItem[] {
    const {
        isAutoSyncing,
        lastSyncResult,
        liveJobs,
        recordingNameById,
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
            items.push({
                id: `transcription-resolved-${recordingId}`,
                tone: "success",
                title: name,
                body: t("activityOverlay.items.transcriptionResolvedBody"),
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
 * absent (another list page, a filter) keeps its dismissal. Sync outcomes
 * expire with each new result instead; see the workstation.
 */
export function getExpiredActivityDismissals(
    dismissedIds: ReadonlySet<string>,
    input: {
        isSyncing: boolean;
        workerHealthy: boolean;
        liveJobs: ReadonlyMap<string, PublicTranscriptionJob>;
    },
): string[] {
    const expired: string[] = [];
    const expire = (id: string) => {
        if (dismissedIds.has(id)) expired.push(id);
    };
    if (input.workerHealthy) expire(WORKER_UNAVAILABLE_ACTIVITY_ID);
    if (!input.isSyncing) {
        expire("source-sync-running");
        expire("source-sync-queued");
    }
    for (const [recordingId, job] of input.liveJobs) {
        if (isActiveTranscriptionJob(job)) {
            expire(`transcription-failed-${recordingId}`);
            expire(`transcription-resolved-${recordingId}`);
        } else {
            expire(`transcription-active-${recordingId}`);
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

function activityItemIcon(item: ActivityItem) {
    if (item.id === WORKER_UNAVAILABLE_ACTIVITY_ID) {
        return <ServerCrash aria-hidden="true" />;
    }
    switch (item.tone) {
        case "loading":
            return <Loader aria-hidden="true" />;
        case "success":
            return <CheckCircle aria-hidden="true" />;
        case "error":
            return <AlertTriangle aria-hidden="true" />;
        case "warn":
            return <CircleAlert aria-hidden="true" />;
        default:
            return item.action === "settings" ? (
                <Settings aria-hidden="true" />
            ) : (
                <Bell aria-hidden="true" />
            );
    }
}

function activityActionLabel(
    item: ActivityItem,
    state: ActivityActionState,
    t: Translator,
) {
    switch (item.action) {
        case "settings":
            return t("activityOverlay.actions.viewSettings");
        case "recording":
            return t("activityOverlay.actions.view");
        case "retry-transcription":
            return state === "busy"
                ? t("activityOverlay.actions.retryTranscriptionBusy")
                : state === "done"
                  ? t("activityOverlay.actions.retryTranscriptionDone")
                  : t("activityOverlay.actions.retryTranscription");
        case "sync":
            return state === "busy"
                ? t("activityOverlay.actions.updatingShort")
                : state === "done"
                  ? t("activityOverlay.actions.queued")
                  : t("activityOverlay.actions.retry");
        default:
            return "";
    }
}

export interface ActivityCenterProps {
    t: Translator;
    language: UiLanguage;
    open: boolean;
    anchorRef: Ref<HTMLDivElement>;
    triggerRef: Ref<HTMLButtonElement>;
    items: readonly ActivityItem[];
    pendingCount: number;
    /** Whether anything is wrong, including dismissed items. */
    hasProblem: boolean;
    panelState: ActivityPanelState;
    status: {
        state: ActivitySyncState;
        line: string;
        sub: string;
    };
    syncActionState: ActivityActionState;
    syncBusy: boolean;
    itemActionStates: ReadonlyMap<string, ActivityActionState>;
    onToggle: () => void;
    onClose: () => void;
    onSync: () => void;
    /** The item's button: sync, settings, view or retry. */
    onItemAction: (item: ActivityItem) => void;
    /** Clicking or pressing Enter on the row only opens its recording. */
    onOpenItem: (item: ActivityItem) => void;
    onDismissItem: (item: ActivityItem) => void;
}

export function ActivityCenter({
    anchorRef,
    hasProblem,
    itemActionStates,
    items,
    language,
    onClose,
    onDismissItem,
    onItemAction,
    onOpenItem,
    onSync,
    onToggle,
    open,
    panelState,
    pendingCount,
    status,
    syncActionState,
    syncBusy,
    t,
    triggerRef,
}: ActivityCenterProps) {
    // Worker-down and syncing are system conditions; they override the
    // last-update summary in the status row.
    const statusState =
        panelState === "worker-down"
            ? "error"
            : panelState === "syncing"
              ? "syncing"
              : status.state === "error"
                ? "error"
                : "ok";
    const statusLine =
        panelState === "worker-down"
            ? t("activityOverlay.status.workerDownLine")
            : panelState === "syncing"
              ? t("activityOverlay.status.syncingLine")
              : status.line;
    const statusSub =
        panelState === "worker-down"
            ? t("activityOverlay.status.workerDownSub")
            : panelState === "syncing"
              ? t("activityOverlay.status.syncingSub")
              : status.sub;

    const handleItemKeyDown = (
        event: ReactKeyboardEvent,
        item: ActivityItem,
    ) => {
        // Keys pressed on the row's own buttons belong to those buttons.
        if (event.target !== event.currentTarget) return;
        if (!item.recordingId) return;
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        onOpenItem(item);
    };

    return (
        <div
            className="relative inline-flex size-[32px] items-center justify-center p-0"
            data-part="dashboard-activity-anchor"
            ref={anchorRef}
        >
            <Button
                ref={triggerRef}
                variant="ghost"
                size="icon-sm"
                className="relative"
                type="button"
                aria-label={t("activityOverlay.open")}
                aria-haspopup="dialog"
                aria-expanded={open}
                data-unread={String(pendingCount)}
                data-control="dashboard-activity"
                data-state={open ? "open" : "idle"}
                onClick={onToggle}
            >
                <Bell data-icon="inline-start" />
                <Badge
                    variant="destructive"
                    className={cn(
                        "pointer-events-none absolute top-0.5 right-0.5 h-4 min-w-4 px-1 text-[9.5px] font-bold",
                        pendingCount === 0 && "hidden",
                    )}
                    aria-hidden="true"
                    data-part="dashboard-activity-badge"
                >
                    {pendingCount > 99 ? "99+" : pendingCount}
                </Badge>
            </Button>
            {open ? (
                <Card
                    hasNoPadding
                    variant="default"
                    className="absolute top-[calc(100%+8px)] right-0 z-50 flex max-h-[520px] w-[380px] max-w-[calc(100vw-32px)] flex-col gap-0 min-[641px]:max-[860px]:fixed min-[641px]:max-[860px]:top-[72px] min-[641px]:max-[860px]:right-auto min-[641px]:max-[860px]:left-3 min-[641px]:max-[860px]:box-border min-[641px]:max-[860px]:max-h-[calc(100dvh-96px)] min-[641px]:max-[860px]:w-[min(380px,calc(100vw-24px))] min-[641px]:max-[860px]:max-w-[calc(100vw-24px)] max-[640px]:fixed max-[640px]:top-[72px] max-[640px]:right-3 max-[640px]:left-3 max-[640px]:box-border max-[640px]:max-h-[calc(100dvh-96px)] max-[640px]:w-[calc(100vw-24px)] max-[640px]:min-w-0 max-[640px]:max-w-none"
                    data-open="true"
                    data-state={panelState}
                    data-panel="dashboard-activity"
                    role="dialog"
                    aria-label={t("activityOverlay.title")}
                >
                    <CardHeader
                        className="flex items-center gap-2.5 px-3.5 py-3"
                        data-part="dashboard-activity-header"
                    >
                        <div className="flex flex-1 flex-col gap-0.5">
                            <CardTitle className="text-[13px] font-semibold text-foreground">
                                {t("activityOverlay.title")}
                            </CardTitle>
                            <span className="font-mono text-[11px] font-medium text-muted-foreground">
                                {pendingCount > 0
                                    ? t("activityOverlay.pendingCount", {
                                          count: pendingCount,
                                      })
                                    : t("activityOverlay.allHandled")}
                            </span>
                        </div>
                        <CardAction>
                            <Button
                                variant="ghost"
                                size="icon-xs"
                                className="size-[26px] [&_svg]:size-3"
                                type="button"
                                aria-label={t("activityOverlay.close")}
                                data-control="dashboard-activity-close"
                                onClick={onClose}
                            >
                                <X data-icon="inline-start" />
                            </Button>
                        </CardAction>
                    </CardHeader>
                    <Separator />
                    <CardContent className="flex min-h-0 flex-1 flex-col p-0">
                        <output
                            className="flex items-center gap-2.5 bg-muted px-3.5 py-2.5"
                            data-part="dashboard-activity-status"
                            data-state={statusState}
                        >
                            <span
                                className={cn(
                                    "size-2 flex-none rounded-full bg-signal-success",
                                    statusState === "syncing" &&
                                        "animate-[bpulse_1.4s_ease-in-out_infinite] bg-signal-info",
                                    statusState === "error" &&
                                        "bg-signal-danger",
                                )}
                                aria-hidden="true"
                            />
                            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                                <span className="text-xs font-semibold text-foreground">
                                    {statusLine}
                                </span>
                                <span className="font-mono text-[11px] font-medium text-muted-foreground">
                                    {statusSub}
                                </span>
                            </div>
                            <Button
                                variant="ghost"
                                size="sm"
                                className="h-7 px-2.5 disabled:cursor-not-allowed"
                                type="button"
                                aria-busy={syncBusy}
                                disabled={syncBusy}
                                data-control="dashboard-activity-sync"
                                data-state={syncActionState}
                                onClick={onSync}
                            >
                                {syncActionState === "busy"
                                    ? t("activityOverlay.actions.updatingShort")
                                    : syncActionState === "done"
                                      ? t("activityOverlay.actions.queued")
                                      : t("activityOverlay.actions.update")}
                            </Button>
                        </output>
                        <Separator />
                        {items.length > 0 ? (
                            <ul
                                className="m-0 max-h-[340px] flex-1 list-none overflow-y-auto p-1"
                                aria-label={t("activityOverlay.title")}
                            >
                                {items.map((item) => {
                                    // An item still listed after a finished
                                    // sync failed again and can be retried.
                                    const actionState =
                                        item.action === "sync"
                                            ? syncActionState === "done"
                                                ? "idle"
                                                : syncActionState
                                            : (itemActionStates.get(item.id) ??
                                              "idle");
                                    const actionLabel = activityActionLabel(
                                        item,
                                        actionState,
                                        t,
                                    );
                                    return (
                                        <li
                                            className="grid grid-cols-[26px_1fr_auto] items-start gap-2.5 rounded-lg p-2.5 [&+&]:rounded-none [&+&]:border-t [&+&]:border-border data-[clickable=true]:cursor-pointer data-[clickable=true]:hover:bg-muted"
                                            data-clickable={
                                                item.recordingId
                                                    ? "true"
                                                    : "false"
                                            }
                                            data-tone={item.tone}
                                            key={item.id}
                                            role={
                                                item.recordingId
                                                    ? "button"
                                                    : undefined
                                            }
                                            tabIndex={
                                                item.recordingId ? 0 : undefined
                                            }
                                            aria-label={t(
                                                "activityOverlay.itemAria",
                                                {
                                                    action: item.recordingId
                                                        ? t(
                                                              "activityOverlay.actions.view",
                                                          )
                                                        : actionLabel ||
                                                          t(
                                                              "activityOverlay.allHandled",
                                                          ),
                                                    title: item.title,
                                                },
                                            )}
                                            onClick={(event) => {
                                                // Clicks on the row's buttons are handled by them.
                                                const target = event.target as {
                                                    closest?: (
                                                        selector: string,
                                                    ) => unknown;
                                                };
                                                if (
                                                    !item.recordingId ||
                                                    target.closest?.("button")
                                                ) {
                                                    return;
                                                }
                                                onOpenItem(item);
                                            }}
                                            onKeyDown={(event) =>
                                                handleItemKeyDown(event, item)
                                            }
                                        >
                                            <span
                                                className={cn(
                                                    "inline-flex size-[26px] flex-none items-center justify-center rounded-[7px] border border-border bg-muted text-muted-foreground [&_svg]:size-3",
                                                    item.tone === "success" &&
                                                        "border-signal-success/30 bg-signal-success/15 text-signal-success",
                                                    item.tone === "error" &&
                                                        "border-signal-danger/30 bg-signal-danger/15 text-signal-danger",
                                                    item.tone === "warn" &&
                                                        "border-signal-warning/30 bg-signal-warning/20 text-signal-warning-strong",
                                                    item.tone === "info" &&
                                                        "border-signal-info/30 bg-signal-info/15 text-signal-info",
                                                )}
                                            >
                                                {activityItemIcon(item)}
                                            </span>
                                            <div className="flex min-w-0 flex-col gap-[3px]">
                                                <div className="m-0 text-[12.5px] leading-snug font-semibold text-foreground">
                                                    {item.title}
                                                </div>
                                                <div className="m-0 text-[11.5px] leading-normal font-medium text-muted-foreground">
                                                    {item.body}
                                                </div>
                                                {item.occurredAt ? (
                                                    <span
                                                        className="font-mono text-[10.5px] leading-snug font-medium text-muted-foreground"
                                                        data-part="dashboard-activity-time"
                                                    >
                                                        {formatTimeAgo(
                                                            item.occurredAt,
                                                            language,
                                                            t(
                                                                "activityOverlay.justNow",
                                                            ),
                                                        )}
                                                    </span>
                                                ) : null}
                                                {item.action ? (
                                                    <div className="mt-1.5 flex items-center gap-1.5">
                                                        <Button
                                                            variant="outline"
                                                            size="sm"
                                                            className="h-7 px-2.5 disabled:cursor-not-allowed"
                                                            type="button"
                                                            aria-busy={
                                                                actionState ===
                                                                "busy"
                                                            }
                                                            disabled={
                                                                actionState ===
                                                                    "busy" ||
                                                                actionState ===
                                                                    "done"
                                                            }
                                                            data-control="dashboard-activity-action"
                                                            data-state={
                                                                actionState
                                                            }
                                                            onClick={() =>
                                                                onItemAction(
                                                                    item,
                                                                )
                                                            }
                                                        >
                                                            {actionLabel}
                                                        </Button>
                                                    </div>
                                                ) : null}
                                            </div>
                                            <Button
                                                variant="ghost"
                                                size="icon-xs"
                                                className="size-[22px] rounded-md p-0 text-muted-foreground [&_svg]:size-[11px]"
                                                type="button"
                                                aria-label={t(
                                                    "activityOverlay.dismissItem",
                                                    { title: item.title },
                                                )}
                                                data-control="dashboard-activity-dismiss"
                                                onClick={() =>
                                                    onDismissItem(item)
                                                }
                                            >
                                                <X data-icon="inline-start" />
                                            </Button>
                                        </li>
                                    );
                                })}
                            </ul>
                        ) : (
                            <Empty className="px-[18px] py-7">
                                <EmptyHeader>
                                    <EmptyMedia
                                        className="size-10 rounded-full bg-signal-success/15 text-signal-success [&_svg]:size-[18px]"
                                        variant="icon"
                                        aria-hidden="true"
                                    >
                                        <CheckCircle />
                                    </EmptyMedia>
                                    <EmptyTitle className="text-[13px] font-semibold">
                                        {t("activityOverlay.emptyTitle")}
                                    </EmptyTitle>
                                    {hasProblem ||
                                    statusState === "error" ? null : (
                                        <EmptyDescription className="text-xs font-medium">
                                            {t("activityOverlay.emptyBody")}
                                        </EmptyDescription>
                                    )}
                                </EmptyHeader>
                            </Empty>
                        )}
                    </CardContent>
                </Card>
            ) : null}
        </div>
    );
}
