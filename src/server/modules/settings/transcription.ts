import { eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { userSettings } from "@/db/schema/core";
import {
    getTranscriptionSettingsResponse,
    getVoScriptSettingsResponse,
} from "@/lib/settings/defaults";
import { buildTranscriptionSettingsUpdates } from "@/lib/settings/transcription-settings";
import {
    type DefaultTranscriptionProvider,
    isTranscriptionEngine,
    type TranscriptionEngine,
} from "@/lib/settings/transcription-settings-body";
import { SettingsValidationError } from "@/lib/settings/validation";
import {
    buildVoScriptApiKeyUpdate,
    buildVoScriptSettingsUpdates,
} from "@/lib/settings/voscript-settings";
import { probeVstreamPluginStatus } from "@/lib/transcription/providers/vstream-provider";
import {
    hasStoredPrivateTranscriptionCredential,
    syncStoredPrivateTranscriptionBaseUrl,
    upsertStoredPrivateTranscriptionCredential,
} from "@/server/modules/api-credentials/private-transcription";
import {
    getResolvedSourceConnectionForUser,
    hasConfiguredSourceSecrets,
} from "@/server/modules/data-sources";
import type {
    TranscriptionRuntimeSettings,
    TranscriptionRuntimeSettingsRow,
} from "./shared";

const transcriptionRuntimeSettingsSelection = {
    defaultTranscriptionLanguage: userSettings.defaultTranscriptionLanguage,
    transcriptionEngine: userSettings.transcriptionEngine,
    vstreamModuleSpecifier: userSettings.vstreamModuleSpecifier,
    speakerDiarization: userSettings.speakerDiarization,
    diarizationSpeakers: userSettings.diarizationSpeakers,
    privateTranscriptionBaseUrl: userSettings.privateTranscriptionBaseUrl,
    privateTranscriptionMinSpeakers:
        userSettings.privateTranscriptionMinSpeakers,
    privateTranscriptionMaxSpeakers:
        userSettings.privateTranscriptionMaxSpeakers,
    privateTranscriptionDenoiseModel:
        userSettings.privateTranscriptionDenoiseModel,
    privateTranscriptionSnrThreshold:
        userSettings.privateTranscriptionSnrThreshold,
    privateTranscriptionNoRepeatNgramSize:
        userSettings.privateTranscriptionNoRepeatNgramSize,
    privateTranscriptionMaxInflightJobs:
        userSettings.privateTranscriptionMaxInflightJobs,
};

async function loadUserSettingsOps() {
    return import("@/lib/settings/user-settings");
}

async function validateDefaultTranscriptionProviderForUser(
    userId: string,
    provider: DefaultTranscriptionProvider,
) {
    const connection = await getResolvedSourceConnectionForUser(
        userId,
        provider,
    );

    if (
        !connection?.enabled ||
        !hasConfiguredSourceSecrets({
            authMode: connection?.authMode,
            secrets: connection?.secrets ?? {},
        })
    ) {
        throw new SettingsValidationError(
            "defaultTranscriptionProvider must reference an enabled source connection with configured credentials",
        );
    }
}

export function getConfiguredPrivateTranscriptionBaseUrl(
    settings: Pick<
        TranscriptionRuntimeSettings,
        "privateTranscriptionBaseUrl"
    > | null,
) {
    return settings?.privateTranscriptionBaseUrl?.trim() || null;
}

export function getConfiguredTranscriptionEngine(
    settings: Partial<
        Pick<TranscriptionRuntimeSettings, "transcriptionEngine">
    > | null,
): TranscriptionEngine {
    return isTranscriptionEngine(settings?.transcriptionEngine)
        ? settings.transcriptionEngine
        : "voscript";
}

export async function getTranscriptionRuntimeSettingsForUser(
    userId: string,
): Promise<TranscriptionRuntimeSettings | null> {
    const [settings] = await db
        .select(transcriptionRuntimeSettingsSelection)
        .from(userSettings)
        .where(eq(userSettings.userId, userId))
        .limit(1);

    return settings ?? null;
}

export async function listTranscriptionRuntimeSettingsForUsers(
    userIds: string[],
): Promise<TranscriptionRuntimeSettingsRow[]> {
    if (userIds.length === 0) {
        return [];
    }

    return db
        .select({
            userId: userSettings.userId,
            ...transcriptionRuntimeSettingsSelection,
        })
        .from(userSettings)
        .where(inArray(userSettings.userId, userIds));
}

const UNPROBED_VSTREAM_STATUS = {
    ready: false,
    reason: "not-installed",
} as const;

export async function getTranscriptionSettingsStateForUser(userId: string) {
    const { getUserSettingsRow } = await loadUserSettingsOps();
    const settings = await getUserSettingsRow(userId);
    const response = getTranscriptionSettingsResponse(settings);
    return {
        ...response,
        vstreamPluginStatus:
            response.transcriptionEngine === "vstream"
                ? probeVstreamPluginStatus(response.vstreamModuleSpecifier)
                : { ...UNPROBED_VSTREAM_STATUS },
    };
}

export async function saveTranscriptionSettingsForUser(
    userId: string,
    body: Record<string, unknown>,
) {
    const { getUserSettingsRow, upsertUserSettings } =
        await loadUserSettingsOps();
    const updates = buildTranscriptionSettingsUpdates(body);

    if (
        updates.defaultTranscriptionProvider !== undefined &&
        updates.defaultTranscriptionProvider !== null
    ) {
        await validateDefaultTranscriptionProviderForUser(
            userId,
            updates.defaultTranscriptionProvider as DefaultTranscriptionProvider,
        );
    }

    await upsertUserSettings(userId, updates);
    const stored =
        updates.transcriptionEngine === undefined ||
        updates.vstreamModuleSpecifier === undefined
            ? await getUserSettingsRow(userId)
            : null;
    const nextEngine =
        updates.transcriptionEngine !== undefined
            ? (updates.transcriptionEngine as TranscriptionEngine)
            : getConfiguredTranscriptionEngine(stored);
    const nextModuleSpecifier =
        updates.vstreamModuleSpecifier !== undefined
            ? (updates.vstreamModuleSpecifier as string | null)
            : (stored?.vstreamModuleSpecifier ?? null);

    return {
        vstreamPluginStatus:
            nextEngine === "vstream"
                ? probeVstreamPluginStatus(nextModuleSpecifier)
                : { ...UNPROBED_VSTREAM_STATUS },
    };
}

export async function getVoScriptSettingsStateForUser(userId: string) {
    const { getUserSettingsRow } = await loadUserSettingsOps();
    const [settings, privateTranscriptionApiKeySet] = await Promise.all([
        getUserSettingsRow(userId),
        hasStoredPrivateTranscriptionCredential(userId),
    ]);

    return getVoScriptSettingsResponse(settings, privateTranscriptionApiKeySet);
}

export async function saveVoScriptSettingsForUser(
    userId: string,
    body: Record<string, unknown>,
) {
    const { getUserSettingsRow, upsertUserSettings } =
        await loadUserSettingsOps();
    const existing = await getUserSettingsRow(userId);
    const updates = buildVoScriptSettingsUpdates(body, existing);
    const apiKeyUpdate = buildVoScriptApiKeyUpdate(body);
    const nextBaseUrl =
        updates.privateTranscriptionBaseUrl === undefined
            ? (existing?.privateTranscriptionBaseUrl ?? null)
            : (updates.privateTranscriptionBaseUrl as string | null);

    await upsertUserSettings(userId, updates);
    if (apiKeyUpdate !== undefined) {
        await upsertStoredPrivateTranscriptionCredential({
            userId,
            apiKey: apiKeyUpdate,
            baseUrl: nextBaseUrl,
        });
    } else if (updates.privateTranscriptionBaseUrl !== undefined) {
        await syncStoredPrivateTranscriptionBaseUrl(userId, nextBaseUrl);
    }
}
