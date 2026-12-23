"use client";

import type { Ref, RefObject } from "react";
import type { ActivityItemProps } from "@/components/business/activity-item";
import { ActivityPopover } from "@/components/business/activity-popover";
import { BellGlyph } from "@/components/icons/glyphs";
import { IconButton } from "@/components/ui/icon-button";
import {
    type ActivityActionState,
    type ActivityItem,
    type ActivityPanelState,
    type ActivitySyncState,
    WORKER_UNAVAILABLE_ACTIVITY_ID,
} from "@/features/dashboard/components/activity-items";
import { formatTimeAgo } from "@/lib/format-date";
import type { UiLanguage } from "@/lib/i18n";

type Translator = (
    key: string,
    replacements?: Record<string, string | number>,
) => string;

function activityItemIcon(item: ActivityItem): ActivityItemProps["icon"] {
    if (item.id === WORKER_UNAVAILABLE_ACTIVITY_ID) return "server";
    if (item.tone !== "info") return item.tone;
    return item.action === "settings" ? "settings" : "bell";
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
    anchorRef: RefObject<HTMLDivElement | null>;
    panelRef: Ref<HTMLDivElement>;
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
    /** Left with Escape or by a press outside; only the first restores focus. */
    onLeave: (restoreFocus: boolean) => void;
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
    onLeave,
    onOpenItem,
    onSync,
    onToggle,
    open,
    panelRef,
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

    const itemProps = (item: ActivityItem) => {
        // An item still listed after a finished sync failed again and can be
        // retried.
        const actionState =
            item.action === "sync"
                ? syncActionState === "done"
                    ? "idle"
                    : syncActionState
                : (itemActionStates.get(item.id) ?? "idle");
        const actionLabel = activityActionLabel(item, actionState, t);
        return {
            action: item.action
                ? {
                      label: actionLabel,
                      onRun: () => onItemAction(item),
                      state: actionState,
                  }
                : null,
            "aria-label": t("activityOverlay.itemAria", {
                action: item.recordingId
                    ? t("activityOverlay.actions.view")
                    : actionLabel || t("activityOverlay.allHandled"),
                title: item.title,
            }),
            body: item.body,
            dismissLabel: t("activityOverlay.dismissItem", {
                title: item.title,
            }),
            icon: activityItemIcon(item),
            id: item.id,
            onDismiss: () => onDismissItem(item),
            onOpen: item.recordingId ? () => onOpenItem(item) : undefined,
            time: item.occurredAt
                ? formatTimeAgo(
                      item.occurredAt,
                      language,
                      t("activityOverlay.justNow"),
                  )
                : null,
            title: item.title,
            tone: item.tone,
        };
    };

    return (
        <ActivityPopover
            anchorRef={anchorRef}
            contentRef={panelRef}
            count={
                pendingCount > 0
                    ? t("activityOverlay.pendingCount", { count: pendingCount })
                    : t("activityOverlay.allHandled")
            }
            empty={{
                description:
                    hasProblem || statusState === "error"
                        ? undefined
                        : t("activityOverlay.emptyBody"),
                title: t("activityOverlay.emptyTitle"),
            }}
            items={items.map(itemProps)}
            labels={{
                close: t("activityOverlay.close"),
                list: t("activityOverlay.title"),
            }}
            onClose={onClose}
            onLeave={onLeave}
            onSync={onSync}
            open={open}
            state={panelState}
            status={{
                action: t(
                    syncActionState === "busy"
                        ? "activityOverlay.actions.updatingShort"
                        : syncActionState === "done"
                          ? "activityOverlay.actions.queued"
                          : "activityOverlay.actions.update",
                ),
                actionState: syncActionState,
                busy: syncBusy,
                line: statusLine,
                sub: statusSub,
                tone: statusState,
            }}
            title={t("activityOverlay.title")}
            trigger={
                <IconButton
                    ref={triggerRef}
                    size="titlebar"
                    badge={
                        pendingCount > 0
                            ? pendingCount > 99
                                ? "99+"
                                : pendingCount
                            : null
                    }
                    aria-label={t("activityOverlay.open")}
                    aria-haspopup="dialog"
                    aria-expanded={open}
                    data-unread={String(pendingCount)}
                    data-control="dashboard-activity"
                    data-state={open ? "open" : "idle"}
                    onClick={onToggle}
                >
                    <BellGlyph />
                </IconButton>
            }
        />
    );
}
