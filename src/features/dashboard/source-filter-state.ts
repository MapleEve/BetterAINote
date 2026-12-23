import { SOURCE_PROVIDER_MARKS } from "@/components/business/source-providers";
import type { SourceRowState } from "@/components/business/source-row";
import type { Translator } from "@/features/dashboard/translator";
import {
    type DataSourceDisplayState,
    getSourceProviderLabel,
} from "@/lib/data-sources/presentation";
import type { UiLanguage } from "@/lib/i18n";

export const DASHBOARD_SOURCE_FILTER_STORAGE_KEY =
    "dashboard-source-filter-provider";

const DASHBOARD_SOURCE_PROVIDERS = [
    "dingtalk-a1",
    "ticnote",
    "plaud",
    "feishu-minutes",
    "iflyrec",
] as const;

export type DashboardSourceFilter =
    | "all"
    | (typeof DASHBOARD_SOURCE_PROVIDERS)[number];

function isDashboardSourceProvider(
    value: string | null,
): value is Exclude<DashboardSourceFilter, "all"> {
    return (
        value !== null &&
        DASHBOARD_SOURCE_PROVIDERS.some((provider) => provider === value)
    );
}

export function parseDashboardSourceFilter(
    value: string | null,
): DashboardSourceFilter {
    if (value === "all" || isDashboardSourceProvider(value)) {
        return value;
    }

    return "all";
}

export function resolveConnectedSourceStatus({
    active,
    currentResultCount,
    hasNarrowingFilter,
    providerCount,
    settled,
}: {
    active: boolean;
    currentResultCount: number;
    hasNarrowingFilter: boolean;
    providerCount: number;
    settled: boolean;
}): "connected" | "connected-empty" | "no-results" {
    if (
        active &&
        settled &&
        currentResultCount === 0 &&
        (providerCount > 0 || hasNarrowingFilter)
    ) {
        return "no-results";
    }

    return providerCount > 0 ? "connected" : "connected-empty";
}

/**
 * Marks the sources that failed to update. The worker names them; when only
 * the run as a whole is known to have failed, every source is in doubt.
 */
export function hasSourceSyncFailed(
    source: { lastSyncError?: string | null } | undefined,
    sources: readonly { lastSyncError?: string | null }[],
    runFailed: boolean,
) {
    return sources.some((item) => item.lastSyncError)
        ? Boolean(source?.lastSyncError)
        : runFailed;
}

export type SourceStatus =
    | "loading"
    | "connected"
    | "connected-empty"
    | "syncing"
    | "sync-error"
    | "no-results"
    | "needs-setup"
    | "expired"
    | "paused"
    | "planned";

export function providerLabel(provider: string, language: UiLanguage) {
    return (
        getSourceProviderLabel(provider, language) ??
        SOURCE_PROVIDER_MARKS.find((source) => source.key === provider)
            ?.label ??
        provider
    );
}

export function getSourceRowState(
    status: SourceStatus,
    active: boolean,
): SourceRowState {
    if (status === "syncing" || status === "loading") {
        return "syncing";
    }
    if (status === "sync-error") {
        return "sync-error";
    }
    if (status === "expired") {
        return "expired";
    }
    if (status === "no-results") {
        return "no-results";
    }
    if (status === "planned" || status === "paused") {
        return "disabled";
    }
    if (status === "needs-setup") {
        return "needs-setup";
    }
    return active ? "connected-active" : "connected-idle";
}

export function sourceRowDisabled(status: SourceStatus) {
    return status === "planned" || status === "paused";
}

export function sourceActionKind(status: SourceStatus) {
    if (status === "sync-error") return "retry";
    if (status === "needs-setup") return "connect";
    if (status === "expired") return "reauth";
    return null;
}

export function getSourceStatusLabel(status: SourceStatus, t: Translator) {
    switch (status) {
        case "loading":
            return t("sourceProviderRows.status.loading");
        case "connected":
            return t("sourceProviderRows.status.connected");
        case "connected-empty":
            return t("sourceProviderRows.status.connectedEmpty");
        case "syncing":
            return t("sourceProviderRows.status.syncing");
        case "sync-error":
            return t("sourceProviderRows.status.syncError");
        case "no-results":
            return t("sourceProviderRows.status.noResults");
        case "expired":
            return t("sourceProviderRows.status.expired");
        case "paused":
            return t("sourceProviderRows.status.paused");
        case "planned":
            return t("sourceProviderRows.status.planned");
        case "needs-setup":
            return t("sourceProviderRows.status.needsSetup");
    }
}

export function sourceNeedsSettings(status: SourceStatus) {
    return status === "needs-setup" || status === "expired";
}

/** One sidebar row per provider, connected or not. */
export function buildSourceRows({
    dataSources,
    dataSourcesLoading,
    sourceCounts,
    source,
    isAutoSyncing,
    hasSyncError,
    currentResultCount,
    hasNarrowingFilter,
    settled,
    language,
    t,
}: {
    dataSources: readonly DataSourceDisplayState[];
    dataSourcesLoading: boolean;
    sourceCounts: ReadonlyMap<string, number>;
    source: DashboardSourceFilter;
    isAutoSyncing: boolean;
    hasSyncError: boolean;
    currentResultCount: number;
    hasNarrowingFilter: boolean;
    /** Whether the list has answered, so that no result means none. */
    settled: boolean;
    language: UiLanguage;
    t: Translator;
}) {
    const dataSourceByProvider = new Map(
        dataSources.map((dataSource) => [dataSource.provider, dataSource]),
    );
    return SOURCE_PROVIDER_MARKS.map((item) => {
        const dataSource = dataSourceByProvider.get(item.key);
        const count = sourceCounts.get(item.key) ?? 0;
        const active = source === item.key;
        const connected = Boolean(dataSource?.connected);
        const enabled = dataSource?.enabled ?? false;
        const hasSavedCredentials = Boolean(
            dataSource &&
                Object.values(dataSource.secretsConfigured).some(Boolean),
        );
        const planned = dataSource?.runtimeStatus === "planned";
        const status: SourceStatus =
            dataSourcesLoading && !dataSource
                ? "loading"
                : planned
                  ? "planned"
                  : !enabled && hasSavedCredentials
                    ? "paused"
                    : !connected
                      ? "needs-setup"
                      : dataSource?.connectionStatus === "expired"
                        ? "expired"
                        : isAutoSyncing
                          ? "syncing"
                          : hasSourceSyncFailed(
                                  dataSource,
                                  // Paused ones too: the error that is known
                                  // is theirs, not that of others.
                                  dataSources,
                                  hasSyncError,
                              )
                            ? "sync-error"
                            : resolveConnectedSourceStatus({
                                  active,
                                  currentResultCount,
                                  hasNarrowingFilter,
                                  providerCount: count,
                                  settled,
                              });

        return {
            ...item,
            active,
            connected,
            count,
            label: providerLabel(item.key, language),
            status,
            statusLabel: getSourceStatusLabel(status, t),
        };
    });
}

export type SourceRowModel = ReturnType<typeof buildSourceRows>[number];

/** The strip above the list: what the selected source needs, if anything. */
export function sourceFilterStackState(
    source: DashboardSourceFilter,
    row: SourceRowModel | null,
): SourceStatus | "idle" | "active" {
    if (source === "all") return "idle";
    if (row?.status === "sync-error") return "sync-error";
    if (row?.status === "no-results") return "no-results";
    if (sourceNeedsSettings(row?.status ?? "connected")) {
        return row?.status ?? "needs-setup";
    }
    return "active";
}

export function sourceFilterStackMessage(
    row: SourceRowModel | null,
    t: Translator,
) {
    if (!row) return "";
    const provider = row.label;
    switch (row.status) {
        case "sync-error":
            return t("sourceFilterStack.syncErrorMessage", { provider });
        case "no-results":
            return t("sourceFilterStack.noResultsMessage", {
                count: row.count,
                provider,
            });
        case "paused":
            return t("sourceFilterStack.pausedMessage", { provider });
        case "expired":
            return t("sourceFilterStack.expiredMessage", { provider });
        case "planned":
            return t("sourceFilterStack.plannedMessage", { provider });
        case "needs-setup":
            return t("sourceFilterStack.needsSetupMessage", { provider });
        default:
            return "";
    }
}
