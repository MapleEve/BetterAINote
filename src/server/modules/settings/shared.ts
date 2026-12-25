import type { userSettings } from "@/db/schema/core";

export type TranscriptionRuntimeSettings = Pick<
    typeof userSettings.$inferSelect,
    | "defaultTranscriptionLanguage"
    | "transcriptionEngine"
    | "vstreamModuleSpecifier"
    | "speakerDiarization"
    | "diarizationSpeakers"
    | "privateTranscriptionBaseUrl"
    | "privateTranscriptionMinSpeakers"
    | "privateTranscriptionMaxSpeakers"
    | "privateTranscriptionDenoiseModel"
    | "privateTranscriptionSnrThreshold"
    | "privateTranscriptionNoRepeatNgramSize"
    | "privateTranscriptionMaxInflightJobs"
>;

export type TranscriptionRuntimeSettingsRow = TranscriptionRuntimeSettings & {
    userId: string;
};
