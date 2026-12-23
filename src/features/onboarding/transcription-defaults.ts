import type { UiLanguage } from "@/lib/i18n";
import type { DefaultTranscriptionProvider } from "@/lib/settings/transcription-settings-body";
import {
    getDefaultTranscriptionSettings,
    type TranscriptionSettings,
} from "@/services/transcription-settings";

/**
 * Whether setup may fill in transcription settings nobody has chosen yet.
 *
 * The settings route answers with the factory values both when nothing is
 * stored and when somebody chose exactly those. A source that was connected
 * before setup opened marks a returning user, whose choice is left alone.
 */
export function canSeedTranscriptionSettings(
    settings: Partial<TranscriptionSettings>,
    hasConnectedSource: boolean,
) {
    if (hasConnectedSource) return false;
    const factory = getDefaultTranscriptionSettings();
    return (Object.keys(factory) as Array<keyof TranscriptionSettings>).every(
        (key) => (settings[key] ?? factory[key]) === factory[key],
    );
}

/** What to send for the chosen source, or null when nothing has to change. */
export function getTranscriptionDefaultsUpdate({
    canSeed,
    language,
    provider,
    savedProvider,
}: {
    canSeed: boolean;
    language: UiLanguage;
    provider: DefaultTranscriptionProvider | null;
    savedProvider: DefaultTranscriptionProvider | null;
}): Partial<TranscriptionSettings> | null {
    if (canSeed) {
        const isFeishu = provider === "feishu-minutes";
        return {
            autoTranscribe: !isFeishu,
            defaultTranscriptionLanguage: isFeishu
                ? null
                : language === "zh-CN"
                  ? "zh"
                  : "en",
            defaultTranscriptionProvider: provider,
        };
    }
    return provider === savedProvider
        ? null
        : { defaultTranscriptionProvider: provider };
}
