import type { Translator } from "@/features/dashboard/translator";
import type { SyncWorkerErrorReason } from "@/hooks/use-auto-sync";
import { formatTimeAgo, formatTimeUntil } from "@/lib/format-date";
import type { UiLanguage } from "@/lib/i18n";

type SyncButtonState = "idle" | "queued" | "running" | "success" | "error";

function syncStateLabel(state: SyncButtonState, t: Translator) {
    switch (state) {
        case "queued":
            return t("activityOverlay.actions.queued");
        case "running":
            return t("activityOverlay.actions.updatingShort");
        case "success":
            return t("activityOverlay.actions.done");
        case "error":
            return t("activityOverlay.actions.retry");
        case "idle":
            return t("activityOverlay.actions.update");
    }
}

export function syncSystemBannerState(
    reason: SyncWorkerErrorReason | null | undefined,
    error: string | null | undefined,
) {
    if (reason === "database-locked") return "db-locked" as const;
    if (reason === "permission-denied") return "permission-denied" as const;
    if (reason === "runtime-unavailable") {
        return "runtime-unavailable" as const;
    }
    if (!error) return null;
    const normalized = error.toLowerCase();
    if (
        normalized.includes("sqlite_busy") ||
        normalized.includes("database is locked") ||
        normalized.includes("database locked") ||
        normalized.includes("db locked") ||
        normalized.includes("数据库") ||
        normalized.includes("占用")
    ) {
        return "db-locked" as const;
    }
    if (
        normalized.includes("eacces") ||
        normalized.includes("eperm") ||
        normalized.includes("permission denied") ||
        normalized.includes("permission") ||
        normalized.includes("denied") ||
        normalized.includes("权限") ||
        normalized.includes("未授权") ||
        normalized.includes("完全磁盘访问")
    ) {
        return "permission-denied" as const;
    }
    return null;
}

/** When sources are read next. Nothing is made up when that is not known. */
export function nextSyncText(
    t: Translator,
    language: UiLanguage,
    {
        autoSyncEnabled,
        nextSyncTime,
    }: { autoSyncEnabled: boolean; nextSyncTime: Date | null },
) {
    if (!autoSyncEnabled) {
        return t("activityOverlay.status.manualCheckAvailable");
    }
    const time = nextSyncTime ? formatTimeUntil(nextSyncTime, language) : "";
    return time
        ? t("activityOverlay.status.nextUpdateAt", { time })
        : t("activityOverlay.status.waitingForAutoUpdate");
}

/** The sync button, the sidebar pill and the status line of the notices. */
export function describeSync({
    t,
    language,
    isAutoSyncing,
    autoSyncEnabled,
    lastSyncTime,
    nextSyncTime,
    lastSyncResult,
    workerStatus,
}: {
    t: Translator;
    language: UiLanguage;
    isAutoSyncing: boolean;
    autoSyncEnabled: boolean;
    lastSyncTime: Date | null;
    nextSyncTime: Date | null;
    lastSyncResult: { success?: boolean; error?: string | null } | null;
    workerStatus: {
        isRunning?: boolean;
        manualTriggerRequestedAt?: Date | null;
        lastError?: string | null;
        lastSummary?: { errorCount?: number | null } | null;
    } | null;
}) {
    const hasError = Boolean(
        lastSyncResult?.success === false ||
            workerStatus?.lastError ||
            (workerStatus?.lastSummary?.errorCount ?? 0) > 0,
    );
    const buttonState: SyncButtonState = isAutoSyncing
        ? workerStatus?.manualTriggerRequestedAt && !workerStatus.isRunning
            ? "queued"
            : "running"
        : hasError
          ? "error"
          : lastSyncResult?.success
            ? "success"
            : "idle";
    const busy = buttonState === "queued" || buttonState === "running";
    const partialErrorCount = workerStatus?.lastSummary?.errorCount ?? 0;
    const statusLabel =
        buttonState === "error" && partialErrorCount > 0
            ? t("activityOverlay.status.partialUpdateFailedTitle")
            : buttonState === "error"
              ? t("activityOverlay.status.lastUpdateFailed")
              : buttonState === "idle"
                ? t(
                      autoSyncEnabled
                          ? "activityOverlay.status.autoUpdate"
                          : "activityOverlay.status.autoUpdatePaused",
                  )
                : syncStateLabel(buttonState, t);
    const errorText =
        partialErrorCount > 0
            ? t("activityOverlay.status.partialUpdateFailed", {
                  count: partialErrorCount,
              })
            : workerStatus?.lastError ||
              lastSyncResult?.error ||
              t("activityOverlay.status.updateRequestFailed");

    const pillTitle = busy
        ? syncStateLabel(buttonState, t)
        : buttonState === "error"
          ? statusLabel
          : [
                t(
                    autoSyncEnabled
                        ? "activityOverlay.status.autoUpdate"
                        : "activityOverlay.status.autoUpdatePaused",
                ),
                lastSyncTime
                    ? formatTimeAgo(
                          lastSyncTime,
                          language,
                          t("activityOverlay.justNow"),
                      )
                    : null,
            ]
                .filter(Boolean)
                .join(" · ");
    const pillDetail =
        buttonState !== "error"
            ? nextSyncText(t, language, { autoSyncEnabled, nextSyncTime })
            : partialErrorCount > 0
              ? t("activityOverlay.status.partialUpdateRetry", {
                    count: partialErrorCount,
                })
              : errorText;

    const pillState: "syncing" | "error" | "ok" | "paused" = busy
        ? "syncing"
        : buttonState === "error"
          ? "error"
          : autoSyncEnabled
            ? "ok"
            : "paused";

    return {
        buttonState,
        busy,
        errorText,
        hasError,
        pillDetail,
        pillState,
        pillTitle,
        /** The status line at the top of the notices. */
        status: {
            line: pillTitle,
            paused: !autoSyncEnabled,
            state: buttonState,
            sub: buttonState === "error" ? errorText : pillDetail,
        },
    };
}
