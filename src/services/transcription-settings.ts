import type {
    DefaultTranscriptionProvider,
    TranscriptionEngine,
} from "@/lib/settings/transcription-settings-body";

const TRANSCRIPTION_SETTINGS_ENDPOINT = "/api/settings/transcription";

export type VstreamPluginStatusReason = "ready" | "not-installed" | "invalid";

export interface VstreamPluginStatus {
    ready: boolean;
    reason: VstreamPluginStatusReason;
}

const DEFAULT_VSTREAM_PLUGIN_STATUS: VstreamPluginStatus = {
    ready: false,
    reason: "not-installed",
};

const DEFAULT_TRANSCRIPTION_SETTINGS = {
    autoTranscribe: true,
    defaultTranscriptionLanguage: null,
    defaultTranscriptionProvider: null,
    transcriptionEngine: "voscript" as TranscriptionEngine,
    vstreamModuleSpecifier: null,
    vstreamPluginStatus: DEFAULT_VSTREAM_PLUGIN_STATUS,
} as const;

export interface TranscriptionSettings {
    autoTranscribe: boolean;
    defaultTranscriptionLanguage: string | null;
    defaultTranscriptionProvider: DefaultTranscriptionProvider | null;
    transcriptionEngine: TranscriptionEngine;
    vstreamModuleSpecifier: string | null;
    vstreamPluginStatus: VstreamPluginStatus;
}

export type TranscriptionSettingsUpdate = Partial<
    Omit<TranscriptionSettings, "vstreamPluginStatus">
>;

function normalizeNullableString(value: unknown): string | null {
    if (typeof value !== "string") {
        return null;
    }

    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
}

function normalizeDefaultTranscriptionProvider(
    value: unknown,
): DefaultTranscriptionProvider | null {
    if (
        value === "dingtalk-a1" ||
        value === "ticnote" ||
        value === "feishu-minutes"
    ) {
        return value;
    }

    return null;
}

function normalizeTranscriptionEngine(value: unknown): TranscriptionEngine {
    return value === "vstream" ? "vstream" : "voscript";
}

function normalizeVstreamPluginStatus(value: unknown): VstreamPluginStatus {
    if (!value || typeof value !== "object") {
        return { ...DEFAULT_VSTREAM_PLUGIN_STATUS };
    }
    const candidate = value as Record<string, unknown>;
    const ready = candidate.ready === true;
    const reason =
        candidate.reason === "ready" ||
        candidate.reason === "not-installed" ||
        candidate.reason === "invalid"
            ? candidate.reason
            : ready
              ? "ready"
              : "not-installed";

    return { ready, reason };
}

function normalizeTranscriptionSettingsResponse(
    payload: unknown,
): TranscriptionSettings {
    const data =
        typeof payload === "object" && payload !== null
            ? (payload as Record<string, unknown>)
            : {};

    return {
        autoTranscribe:
            typeof data.autoTranscribe === "boolean"
                ? data.autoTranscribe
                : DEFAULT_TRANSCRIPTION_SETTINGS.autoTranscribe,
        defaultTranscriptionLanguage: normalizeNullableString(
            data.defaultTranscriptionLanguage,
        ),
        defaultTranscriptionProvider: normalizeDefaultTranscriptionProvider(
            data.defaultTranscriptionProvider,
        ),
        transcriptionEngine: normalizeTranscriptionEngine(
            data.transcriptionEngine,
        ),
        vstreamModuleSpecifier: normalizeNullableString(
            data.vstreamModuleSpecifier,
        ),
        vstreamPluginStatus: normalizeVstreamPluginStatus(
            data.vstreamPluginStatus,
        ),
    };
}

async function createResponseError(
    response: Response,
    fallbackMessage: string,
) {
    try {
        const data = (await response.json()) as { error?: string };
        return new Error(data.error || fallbackMessage);
    } catch {
        return new Error(fallbackMessage);
    }
}

export function getDefaultTranscriptionSettings(): TranscriptionSettings {
    return {
        ...DEFAULT_TRANSCRIPTION_SETTINGS,
        vstreamPluginStatus: { ...DEFAULT_VSTREAM_PLUGIN_STATUS },
    };
}

export async function fetchTranscriptionSettings() {
    const response = await fetch(TRANSCRIPTION_SETTINGS_ENDPOINT, {
        cache: "no-store",
    });

    if (!response.ok) {
        throw await createResponseError(
            response,
            "Failed to fetch transcription settings",
        );
    }

    return normalizeTranscriptionSettingsResponse(await response.json());
}

export async function updateTranscriptionSettings(
    updates: TranscriptionSettingsUpdate,
): Promise<{ vstreamPluginStatus?: VstreamPluginStatus } | undefined> {
    if (Object.keys(updates).length === 0) {
        return undefined;
    }

    const response = await fetch(TRANSCRIPTION_SETTINGS_ENDPOINT, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(updates),
    });

    if (!response.ok) {
        throw await createResponseError(
            response,
            "Failed to update transcription settings",
        );
    }

    try {
        const data = (await response.json()) as {
            vstreamPluginStatus?: unknown;
        };
        if (data && typeof data === "object" && "vstreamPluginStatus" in data) {
            return {
                vstreamPluginStatus: normalizeVstreamPluginStatus(
                    data.vstreamPluginStatus,
                ),
            };
        }
    } catch {
        // Allow empty 200 responses in tests or legacy mocks.
    }

    return undefined;
}
