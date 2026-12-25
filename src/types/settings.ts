/**
 * Settings types
 */

export type CanonicalSettingsSection =
    | "transcription"
    | "title-generation"
    | "voscript"
    | "data-sources"
    | "appearance"
    | "misc";

export type SettingsSection = CanonicalSettingsSection;

/** Remembers which provider tab to focus when opening Data Sources settings. */
export const SETTINGS_DATA_SOURCE_PROVIDER_STORAGE_KEY =
    "settings-data-source-provider";
