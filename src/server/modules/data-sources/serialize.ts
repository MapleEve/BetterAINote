import { NextResponse } from "next/server";
import type { sourceConnections } from "@/db/schema/core";
import {
    DATA_SOURCE_CATALOG,
    DATA_SOURCE_PROVIDERS,
    getSourceCapabilitiesForAuthMode,
    type SourceAuthMode,
    type SourceProvider,
} from "@/lib/data-sources/catalog";
import { resolveDingTalkServerBaseUrl } from "@/lib/data-sources/providers/dingtalk-a1/base-url";
import {
    DINGTALK_DEVICE_CREDENTIAL_KEY,
    DINGTALK_LEGACY_DEVICE_CREDENTIAL_KEY,
    normalizeDingTalkAuthMode,
} from "@/lib/data-sources/providers/dingtalk-a1/constants";
import {
    getPublicDataSourceErrorMessage,
    PUBLIC_DATA_SOURCE_CONNECTION_ERROR,
} from "@/lib/data-sources/public-errors";
import {
    type GenericSourceConfig,
    type GenericSourceSecrets,
    SourceProviderSettingsError,
    type SourceSyncStatus,
} from "@/lib/data-sources/types";
import {
    parseSourceSecretConfig,
    resolveSourceConnectionConfig,
} from "./connections";
import {
    DATA_SOURCE_SYNC_PUBLIC_REASON,
    getDataSourceSyncPublicReason,
} from "./data-source-sync-public-errors";
import {
    getDataSourceSettingsErrorStatus,
    getSourceConnectionDefaults,
    getSourceDefaultBaseUrl,
    hasConfiguredSourceSecrets,
} from "./settings";

export type SerializedSourceState = {
    provider: SourceProvider;
    displayName: string;
    runtimeStatus: (typeof DATA_SOURCE_CATALOG)[SourceProvider]["runtimeStatus"];
    connectionStatus: "ready" | "expired";
    authModes: (typeof DATA_SOURCE_CATALOG)[SourceProvider]["authModes"];
    capabilities: (typeof DATA_SOURCE_CATALOG)[SourceProvider]["capabilities"];
    enabled: boolean;
    connected: boolean;
    authMode: SourceAuthMode;
    baseUrl: string | null;
    config: GenericSourceConfig;
    secretsConfigured: Record<string, boolean>;
    lastSync: string | null;
    syncStatus: SourceSyncStatus;
    lastSyncError: string | null;
    lastSyncStartedAt: string | null;
    lastSyncFinishedAt: string | null;
};

type SourceConnectionRow = typeof sourceConnections.$inferSelect;

function buildSecretPresence(
    provider: SourceProvider,
    secrets: GenericSourceSecrets,
) {
    const presence = Object.fromEntries(
        Object.entries(secrets).map(([key, value]) => [key, Boolean(value)]),
    );

    if (
        provider === "dingtalk-a1" &&
        !presence[DINGTALK_DEVICE_CREDENTIAL_KEY] &&
        secrets[DINGTALK_LEGACY_DEVICE_CREDENTIAL_KEY]
    ) {
        presence[DINGTALK_DEVICE_CREDENTIAL_KEY] = true;
    }

    return presence;
}

function getSerializedDefaults(provider: SourceProvider) {
    const defaults = getSourceConnectionDefaults(provider);

    return {
        authMode: defaults.authMode,
        config: { ...defaults.config },
        baseUrl: getSourceDefaultBaseUrl(provider),
    };
}

function resolveConnectionStatus(config: Record<string, unknown>) {
    for (const key of [
        "connectionStatus",
        "authStatus",
        "sessionStatus",
        "uiStatus",
    ]) {
        if (config[key] === "expired") {
            return "expired" as const;
        }
    }

    return "ready" as const;
}

function resolveSourceSyncStatus(
    status: string | null | undefined,
): SourceSyncStatus {
    if (status === "syncing" || status === "error") {
        return status;
    }

    return "idle";
}

function toISOStringOrNull(value: Date | null | undefined) {
    return value?.toISOString() ?? null;
}

function serializeSourceState(
    provider: SourceProvider,
    row: SourceConnectionRow | null,
): SerializedSourceState {
    const catalog = DATA_SOURCE_CATALOG[provider];
    const defaults = getSerializedDefaults(provider);
    const rawAuthMode = row?.authMode ?? defaults.authMode;
    const authMode = (
        provider === "dingtalk-a1"
            ? normalizeDingTalkAuthMode(rawAuthMode)
            : rawAuthMode
    ) as SourceAuthMode;
    const baseUrl =
        provider === "dingtalk-a1"
            ? resolveDingTalkServerBaseUrl(row?.baseUrl)
            : (row?.baseUrl ?? defaults.baseUrl);
    const secrets = row ? parseSourceSecretConfig(row.secretConfig) : {};
    const persistedConfig =
        (row?.config as Record<string, unknown> | null | undefined) ?? {};

    return {
        provider,
        displayName: catalog.displayName,
        runtimeStatus: catalog.runtimeStatus,
        connectionStatus: resolveConnectionStatus(persistedConfig),
        authModes: catalog.authModes,
        capabilities: getSourceCapabilitiesForAuthMode(provider, authMode),
        enabled: row?.enabled ?? false,
        connected:
            (row?.enabled ?? false) &&
            hasConfiguredSourceSecrets({
                authMode,
                secrets,
            }),
        authMode,
        baseUrl,
        config: {
            ...defaults.config,
            ...persistedConfig,
            ...resolveSourceConnectionConfig(
                provider,
                baseUrl,
                persistedConfig,
            ),
        },
        secretsConfigured: buildSecretPresence(provider, secrets),
        lastSync: toISOStringOrNull(row?.lastSync),
        syncStatus: resolveSourceSyncStatus(row?.syncStatus),
        lastSyncError: row?.lastSyncError ?? null,
        lastSyncStartedAt: toISOStringOrNull(row?.lastSyncStartedAt),
        lastSyncFinishedAt: toISOStringOrNull(row?.lastSyncFinishedAt),
    };
}

export function serializeDataSources(
    rows: SourceConnectionRow[],
): SerializedSourceState[] {
    const rowMap = new Map(rows.map((row) => [row.provider, row]));

    return DATA_SOURCE_PROVIDERS.map((provider) =>
        serializeSourceState(provider, rowMap.get(provider) ?? null),
    );
}

/** Loggable form of a failure; provider messages may quote upstream replies. */
export function summarizeDataSourceError(error: unknown) {
    return error instanceof SourceProviderSettingsError
        ? { code: error.code, name: error.name, reason: error.reason }
        : error;
}

export function buildDataSourcesRouteErrorResponse(error: unknown) {
    const status = getDataSourceSettingsErrorStatus(error);
    if (status && error instanceof Error) {
        const code =
            error instanceof SourceProviderSettingsError
                ? (error.reason ?? error.code)
                : "invalid-base-url";
        return NextResponse.json(
            {
                code,
                error: getPublicDataSourceErrorMessage(
                    error,
                    PUBLIC_DATA_SOURCE_CONNECTION_ERROR,
                ),
            },
            { status },
        );
    }

    return NextResponse.json(
        {
            // A generic failure stays opaque; a lock is worth telling apart
            // because retrying the same request is the right response.
            code:
                getDataSourceSyncPublicReason(error) ===
                DATA_SOURCE_SYNC_PUBLIC_REASON.DATABASE_LOCKED
                    ? "database-locked"
                    : "server-error",
            error: "Failed to save data sources",
        },
        { status: 500 },
    );
}
