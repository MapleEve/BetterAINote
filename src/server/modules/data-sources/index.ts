import { and, count, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { sourceConnections } from "@/db/schema/core";
import { recordings } from "@/db/schema/library";
import { isSourceProvider } from "@/lib/data-sources/catalog";
import {
    type DataSourcesRequestBody,
    SourceProviderSettingsError,
} from "@/lib/data-sources/types";
import { persistSourceDevicesForUser } from "./devices";
import { serializeDataSources } from "./serialize";
import {
    clearExpiredConnectionStatus,
    prepareSourceConnectionWrite,
} from "./settings";

export {
    getEnabledSourceConnectionsForUser,
    getResolvedSourceConnectionForUser,
    parseSourceSecretConfig,
    resolveSourceConnectionConfig,
} from "./connections";
export { waitForDataSourcesCoreReady } from "./readiness";
export type { SerializedSourceState } from "./serialize";
export { buildDataSourcesRouteErrorResponse } from "./serialize";
export {
    clearExpiredConnectionStatus,
    DEFAULT_SOURCE_STATE,
    getDataSourceSettingsErrorStatus,
    getSourceConnectionDefaults,
    getSourceDefaultBaseUrl,
    hasConfiguredSourceSecrets,
    prepareSourceConnectionWrite,
} from "./settings";
export {
    getDataSourceSyncStatusForUser,
    runManualDataSourceSyncForUser,
} from "./sync";
export {
    getSourceTitleWritebackRuntimeProviders,
    SourceTitleWritebackError,
    writeRecordingTitleToSource,
    writeRecordingTitleToSourceOrThrow,
} from "./title-writeback";

export async function getDataSourcesStateForUser(userId: string) {
    const rows = await db
        .select()
        .from(sourceConnections)
        .where(eq(sourceConnections.userId, userId));

    const countRows = await db
        .select({ provider: recordings.sourceProvider, total: count() })
        .from(recordings)
        .where(eq(recordings.userId, userId))
        .groupBy(recordings.sourceProvider);
    const recordingCounts = new Map(
        countRows.map((row) => [row.provider, row.total]),
    );

    return serializeDataSources(rows).map((state) => {
        const source = {
            ...state,
            recordingCount: recordingCounts.get(state.provider) ?? 0,
        };
        if (
            source.provider !== "dingtalk-a1" ||
            source.authMode !== "device-signin" ||
            source.secretsConfigured.deviceCredential !== undefined
        ) {
            return source;
        }

        return {
            ...source,
            secretsConfigured: {
                ...source.secretsConfigured,
                deviceCredential: false,
            },
        };
    });
}

export async function saveDataSourceForUser(
    userId: string,
    body: DataSourcesRequestBody,
) {
    if (!isSourceProvider(body.provider)) {
        throw new SourceProviderSettingsError(
            "provider must be one of the supported data sources",
            { status: 400 },
        );
    }

    const [existing] = await db
        .select()
        .from(sourceConnections)
        .where(
            and(
                eq(sourceConnections.userId, userId),
                eq(sourceConnections.provider, body.provider),
            ),
        )
        .limit(1);

    const enabled = body.enabled === true;
    const wasExpired =
        clearExpiredConnectionStatus(existing?.config ?? null) !==
        (existing?.config ?? null);
    // A healthy source saves unchanged details without going online. After a
    // refusal or a failed sync the sign-in has to be proven again.
    const forceValidate =
        enabled && (wasExpired || existing?.syncStatus === "error");
    const replacesSecret = Object.values(
        (body.secrets as Record<string, unknown> | null | undefined) ?? {},
    ).some((value) => typeof value === "string" && value.trim().length > 0);
    const next = await prepareSourceConnectionWrite({
        userId,
        provider: body.provider,
        existing: existing ?? null,
        body,
        ...(forceValidate ? { forceValidate } : {}),
    });
    const now = new Date();

    if (existing) {
        await db
            .update(sourceConnections)
            .set({
                enabled: next.enabled,
                authMode: next.authMode,
                baseUrl: next.baseUrl,
                // Pausing proves nothing, so an expired sign-in stays expired.
                config:
                    wasExpired && !enabled
                        ? { ...next.config, connectionStatus: "expired" }
                        : next.config,
                secretConfig: next.secretConfig,
                // An earlier sync error no longer describes this sign-in.
                ...(forceValidate || (enabled && replacesSecret)
                    ? {
                          lastSyncError: null,
                          syncStatus: sql`case when ${sourceConnections.syncStatus} = 'error' then 'idle' else ${sourceConnections.syncStatus} end`,
                      }
                    : {}),
                updatedAt: now,
            })
            .where(eq(sourceConnections.id, existing.id));
        await persistSourceDevicesForUser({
            userId,
            provider: body.provider,
            devices: next.sourceDevices,
        });
        return;
    }

    await db.insert(sourceConnections).values({
        userId,
        provider: body.provider,
        enabled: next.enabled,
        authMode: next.authMode,
        baseUrl: next.baseUrl,
        config: next.config,
        secretConfig: next.secretConfig,
        createdAt: now,
        updatedAt: now,
    });
    await persistSourceDevicesForUser({
        userId,
        provider: body.provider,
        devices: next.sourceDevices,
    });
}

export async function disconnectDataSourceForUser(
    userId: string,
    body: Pick<DataSourcesRequestBody, "provider">,
) {
    if (!isSourceProvider(body.provider)) {
        throw new SourceProviderSettingsError(
            "provider must be one of the supported data sources",
            { status: 400 },
        );
    }

    const [existing] = await db
        .select()
        .from(sourceConnections)
        .where(
            and(
                eq(sourceConnections.userId, userId),
                eq(sourceConnections.provider, body.provider),
            ),
        )
        .limit(1);

    if (!existing) {
        return;
    }

    const config = clearExpiredConnectionStatus(existing.config);

    await db
        .update(sourceConnections)
        .set({
            enabled: false,
            ...(config !== existing.config ? { config } : {}),
            secretConfig: null,
            syncStatus: "idle",
            lastSyncError: null,
            lastSyncStartedAt: null,
            lastSyncFinishedAt: null,
            updatedAt: new Date(),
        })
        .where(eq(sourceConnections.id, existing.id));
}

export async function reconnectDataSourceForUser(
    userId: string,
    body: DataSourcesRequestBody,
) {
    if (!isSourceProvider(body.provider)) {
        throw new SourceProviderSettingsError(
            "provider must be one of the supported data sources",
            { status: 400 },
        );
    }

    const [existing] = await db
        .select()
        .from(sourceConnections)
        .where(
            and(
                eq(sourceConnections.userId, userId),
                eq(sourceConnections.provider, body.provider),
            ),
        )
        .limit(1);

    const next = await prepareSourceConnectionWrite({
        userId,
        provider: body.provider,
        existing: existing ?? null,
        body: {
            ...body,
            enabled: true,
        },
        forceValidate: true,
    });
    const now = new Date();
    const resetSyncState = {
        syncStatus: "idle" as const,
        lastSyncError: null,
        lastSyncStartedAt: null,
        lastSyncFinishedAt: null,
    };

    if (existing) {
        await db
            .update(sourceConnections)
            .set({
                enabled: true,
                authMode: next.authMode,
                baseUrl: next.baseUrl,
                config: next.config,
                secretConfig: next.secretConfig,
                ...resetSyncState,
                updatedAt: now,
            })
            .where(eq(sourceConnections.id, existing.id));
        await persistSourceDevicesForUser({
            userId,
            provider: body.provider,
            devices: next.sourceDevices,
        });
        return;
    }

    await db.insert(sourceConnections).values({
        userId,
        provider: body.provider,
        enabled: true,
        authMode: next.authMode,
        baseUrl: next.baseUrl,
        config: next.config,
        secretConfig: next.secretConfig,
        ...resetSyncState,
        createdAt: now,
        updatedAt: now,
    });
    await persistSourceDevicesForUser({
        userId,
        provider: body.provider,
        devices: next.sourceDevices,
    });
}

export async function testDataSourceForUser(
    userId: string,
    body: DataSourcesRequestBody,
) {
    if (!isSourceProvider(body.provider)) {
        throw new SourceProviderSettingsError(
            "provider must be one of the supported data sources",
            { status: 400 },
        );
    }

    const [existing] = await db
        .select()
        .from(sourceConnections)
        .where(
            and(
                eq(sourceConnections.userId, userId),
                eq(sourceConnections.provider, body.provider),
            ),
        )
        .limit(1);

    await prepareSourceConnectionWrite({
        userId,
        provider: body.provider,
        existing: existing ?? null,
        body: {
            ...body,
            enabled: true,
        },
        forceValidate: true,
    });
}
