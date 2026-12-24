"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
    describeSync,
    syncSystemBannerState,
} from "@/features/dashboard/sync-status";
import type { Translator } from "@/features/dashboard/translator";
import { useDashboardDataSources } from "@/features/dashboard/use-dashboard-data-sources";
import { useAutoSync } from "@/hooks/use-auto-sync";
import type { UiLanguage } from "@/lib/i18n";
import {
    refreshBrowserRoute,
    type useBrowserRouteController,
} from "@/lib/platform/browser-router";
import { hasBrowserWindow } from "@/lib/platform/runtime";

/**
 * The sync with the sources as the page shows it: the worker's status, the
 * connected sources, the system banner and the button that starts a run.
 */
export function useDashboardSync({
    onListChanged,
    router,
    language,
    t,
}: {
    /** The library changed, the list should read it again. */
    onListChanged: () => void;
    router: ReturnType<typeof useBrowserRouteController>;
    language: UiLanguage;
    t: Translator;
}) {
    const {
        autoSyncEnabled,
        isAutoSyncing,
        lastSyncTime,
        nextSyncTime,
        lastSyncResult,
        manualSync,
        workerStatus,
        refreshStatus,
    } = useAutoSync({
        onSuccess: ({ queued, newRecordings }) => {
            if (queued) {
                toast.success(t("recordingDetail.syncQueued"));
                return;
            }
            if (newRecordings) onListChanged();
            toast.success(
                newRecordings && newRecordings > 0
                    ? t("recordingDetail.syncNewRecordings", {
                          count: newRecordings,
                      })
                    : t("recordingDetail.syncCompleteNoNew"),
            );
        },
        onError: (error) => {
            toast.error(error || t("recordingDetail.syncFailed"));
        },
    });
    const syncFinishedAt = workerStatus?.lastFinishedAt?.getTime() ?? null;
    const {
        dataSources,
        isLoading: dataSourcesLoading,
        load: loadDataSources,
        loadFailed: dataSourcesFailed,
    } = useDashboardDataSources(workerStatus ? syncFinishedAt : undefined);
    const observedSyncFinishedAtRef = useRef<number | null | undefined>(
        undefined,
    );
    useEffect(() => {
        if (!workerStatus) return;
        const previous = observedSyncFinishedAtRef.current;
        observedSyncFinishedAtRef.current = syncFinishedAt;
        if (
            previous !== undefined &&
            previous !== syncFinishedAt &&
            syncFinishedAt !== null
        ) {
            onListChanged();
        }
    }, [onListChanged, syncFinishedAt, workerStatus]);
    const syncSystemBannerKind = syncSystemBannerState(
        workerStatus?.lastErrorReason ?? lastSyncResult?.reason,
        workerStatus?.lastError ?? lastSyncResult?.error,
    );

    useEffect(() => {
        if (!hasBrowserWindow()) {
            return;
        }

        window.dispatchEvent(
            new CustomEvent("betterainote:system-banner", {
                detail: {
                    id: "source-sync-system",
                    state: syncSystemBannerKind,
                },
            }),
        );
    }, [syncSystemBannerKind]);

    const sync = describeSync({
        t,
        language,
        isAutoSyncing,
        autoSyncEnabled,
        lastSyncTime,
        nextSyncTime,
        lastSyncResult,
        workerStatus,
    });
    const [actionState, setActionState] = useState<
        "idle" | "busy" | "done" | "error"
    >("idle");

    const runManualSync = useCallback(async () => {
        if (sync.busy) return;
        setActionState("busy");
        const syncSucceeded = await manualSync();

        if (syncSucceeded) {
            await Promise.all([refreshStatus(), loadDataSources()]);
            refreshBrowserRoute(router);
            setActionState("done");
            return;
        }

        void loadDataSources();
        setActionState("error");
    }, [loadDataSources, manualSync, refreshStatus, router, sync.busy]);

    useEffect(() => {
        if (!hasBrowserWindow()) {
            return;
        }

        const handleSystemBannerAction = (event: Event) => {
            const detail = (
                event as CustomEvent<{ action?: string; id?: string }>
            ).detail;
            if (detail?.id !== "source-sync-system") return;
            if (detail.action === "retry-sync") void runManualSync();
        };

        window.addEventListener(
            "betterainote:system-banner-action",
            handleSystemBannerAction,
        );
        return () =>
            window.removeEventListener(
                "betterainote:system-banner-action",
                handleSystemBannerAction,
            );
    }, [runManualSync]);

    const onSync = () => void runManualSync();

    return {
        /** For the title bar and the head of the notices. */
        panel: {
            busy: sync.busy,
            onSync,
            status: sync.status,
            actionState,
        },
        /** For the status line at the foot of the sidebar. */
        pill: {
            busy: sync.busy,
            onSync,
            detail: sync.pillDetail,
            title: sync.pillTitle,
            state: sync.pillState,
        },
        busy: sync.busy,
        buttonState: sync.buttonState,
        hasError: sync.hasError,
        isAutoSyncing,
        lastSyncResult,
        workerStatus,
        /** `undefined` until the sync status is known. */
        syncFinishedAt: workerStatus ? syncFinishedAt : undefined,
        lastFinishedAt: syncFinishedAt,
        dataSources,
        dataSourcesLoading,
        dataSourcesFailed,
        runManualSync,
    };
}
