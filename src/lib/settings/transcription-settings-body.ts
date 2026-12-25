import { SettingsValidationError } from "@/lib/settings/validation";
import {
    normalizeBooleanSetting,
    normalizeStringOrNullSetting,
} from "@/lib/settings/value-normalization";

export const DEFAULT_TRANSCRIPTION_PROVIDERS = [
    "dingtalk-a1",
    "ticnote",
    "feishu-minutes",
] as const;

export type DefaultTranscriptionProvider =
    (typeof DEFAULT_TRANSCRIPTION_PROVIDERS)[number];

export const TRANSCRIPTION_ENGINES = ["voscript", "vstream"] as const;

export type TranscriptionEngine = (typeof TRANSCRIPTION_ENGINES)[number];

/** Strict npm package name allowlist (unscoped or @scope/name, never paths or schemes). */
export const VSTREAM_PACKAGE_NAME_PATTERN =
    /^(?:@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/;

const MAX_NPM_PACKAGE_NAME_LENGTH = 214;

export function isValidVstreamPackageName(value: string): boolean {
    if (
        value.length === 0 ||
        value.length > MAX_NPM_PACKAGE_NAME_LENGTH ||
        value.includes("..")
    ) {
        return false;
    }

    return VSTREAM_PACKAGE_NAME_PATTERN.test(value);
}

export function isDefaultTranscriptionProvider(
    value: unknown,
): value is DefaultTranscriptionProvider {
    return (
        typeof value === "string" &&
        (DEFAULT_TRANSCRIPTION_PROVIDERS as readonly string[]).includes(value)
    );
}

export function isTranscriptionEngine(
    value: unknown,
): value is TranscriptionEngine {
    return (
        typeof value === "string" &&
        (TRANSCRIPTION_ENGINES as readonly string[]).includes(value)
    );
}

function normalizeDefaultTranscriptionProvider(value: unknown) {
    if (value === null) {
        return null;
    }

    if (!isDefaultTranscriptionProvider(value)) {
        throw new SettingsValidationError(
            `defaultTranscriptionProvider must be one of ${DEFAULT_TRANSCRIPTION_PROVIDERS.join(", ")} or null`,
        );
    }

    return value;
}

function normalizeTranscriptionEngine(value: unknown): TranscriptionEngine {
    if (!isTranscriptionEngine(value)) {
        throw new SettingsValidationError(
            `transcriptionEngine must be one of ${TRANSCRIPTION_ENGINES.join(", ")}`,
        );
    }

    return value;
}

function normalizeVstreamModuleSpecifier(value: unknown): string | null {
    const normalized = normalizeStringOrNullSetting(
        "vstreamModuleSpecifier",
        value,
    );
    if (normalized === null) {
        return null;
    }
    if (!isValidVstreamPackageName(normalized)) {
        throw new SettingsValidationError(
            "vstreamModuleSpecifier must be a valid npm package name or null",
        );
    }
    return normalized;
}

function buildTranscriptionBehaviorUpdates(body: Record<string, unknown>) {
    const updates: Record<string, unknown> = {};

    if (body.autoTranscribe !== undefined) {
        updates.autoTranscribe = normalizeBooleanSetting(
            "autoTranscribe",
            body.autoTranscribe,
        );
    }

    if (body.defaultTranscriptionLanguage !== undefined) {
        updates.defaultTranscriptionLanguage = normalizeStringOrNullSetting(
            "defaultTranscriptionLanguage",
            body.defaultTranscriptionLanguage,
        );
    }

    if (body.defaultTranscriptionProvider !== undefined) {
        updates.defaultTranscriptionProvider =
            normalizeDefaultTranscriptionProvider(
                body.defaultTranscriptionProvider,
            );
    }

    if (body.transcriptionEngine !== undefined) {
        updates.transcriptionEngine = normalizeTranscriptionEngine(
            body.transcriptionEngine,
        );
    }

    if (body.vstreamModuleSpecifier !== undefined) {
        updates.vstreamModuleSpecifier = normalizeVstreamModuleSpecifier(
            body.vstreamModuleSpecifier,
        );
    }

    return updates;
}

export function buildCoreTranscriptionSettingsUpdates(
    body: Record<string, unknown>,
) {
    return buildTranscriptionBehaviorUpdates(body);
}
