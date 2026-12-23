import {
    SettingsActions,
    SettingsButton,
} from "@/components/business/settings-actions";
import { useLanguage } from "@/components/language-provider";
import { FieldRow, FieldValue } from "@/components/ui/field-row";
import type {
    ConnectedSource,
    DefaultTranscriptionSource,
    SpeakerSaveState,
} from "@/features/onboarding/use-onboarding";
import type { SourceProvider } from "@/lib/data-sources/catalog";
import {
    getSourceAuthModeDisplayLabel,
    getSourceProviderSettingsLabel,
} from "@/lib/data-sources/presentation";

const SPEAKER_STATE_KEYS: Record<SpeakerSaveState, string> = {
    error: "onboarding.finish.failed",
    idle: "onboarding.finish.pending",
    saved: "onboarding.finish.saved",
    saving: "onboarding.finish.saving",
};

export function FinishStep({
    connectedSource,
    defaultTranscriptionSource,
    finishError,
    isFinishing,
    isSaving,
    onBack,
    onFinish,
    pendingSources,
    speakerName,
    speakerState,
    transcriptionChanged,
}: {
    connectedSource: ConnectedSource | null;
    defaultTranscriptionSource: DefaultTranscriptionSource | null;
    finishError: string | null;
    isFinishing: boolean;
    isSaving: boolean;
    onBack: () => void;
    onFinish: () => void;
    /** Sources whose credentials were typed but not saved yet. */
    pendingSources: SourceProvider[];
    speakerName: string;
    speakerState: SpeakerSaveState;
    transcriptionChanged: boolean;
}) {
    const { language, t } = useLanguage();
    const notConnected = t("onboarding.finish.notConnected");
    const busy = isSaving || isFinishing;
    const name = speakerName.trim();

    return (
        <>
            <section aria-label={t("onboarding.finish.summary")}>
                <FieldRow
                    name={t("onboarding.finish.source")}
                    variant="setting"
                >
                    <FieldValue>
                        {connectedSource
                            ? getSourceProviderSettingsLabel(
                                  connectedSource.provider,
                                  language,
                              )
                            : notConnected}
                        {pendingSources.map((source) => (
                            <span className="block" key={source}>
                                {getSourceProviderSettingsLabel(
                                    source,
                                    language,
                                )}
                                {t("onboarding.finish.pending")}
                            </span>
                        ))}
                    </FieldValue>
                </FieldRow>
                <FieldRow name={t("onboarding.finish.auth")} variant="setting">
                    <FieldValue>
                        {connectedSource?.authMode
                            ? getSourceAuthModeDisplayLabel(
                                  connectedSource.authMode,
                                  language,
                              )
                            : notConnected}
                    </FieldValue>
                </FieldRow>
                <FieldRow
                    name={t("onboarding.finish.transcription")}
                    variant="setting"
                >
                    <FieldValue aria-live="polite">
                        {t(
                            defaultTranscriptionSource
                                ? `onboarding.transcription.${defaultTranscriptionSource}`
                                : "onboarding.finish.notSelected",
                        )}
                        {transcriptionChanged || defaultTranscriptionSource ? (
                            <span className="sr-only">
                                {t(
                                    transcriptionChanged
                                        ? "onboarding.finish.pending"
                                        : "onboarding.finish.saved",
                                )}
                            </span>
                        ) : null}
                    </FieldValue>
                </FieldRow>
                <FieldRow
                    name={t("onboarding.finish.speaker")}
                    variant="setting"
                >
                    <FieldValue aria-live="polite">
                        {name || t("onboarding.finish.noProfile")}
                        {name ? (
                            <span className="sr-only">
                                {t(SPEAKER_STATE_KEYS[speakerState])}
                            </span>
                        ) : null}
                    </FieldValue>
                </FieldRow>
            </section>
            <SettingsActions
                className="mt-3.5"
                aria-label={t("onboarding.finish.actions")}
                data-step-actions="finish"
            >
                <SettingsButton disabled={isSaving} onClick={onBack}>
                    {t("onboarding.back")}
                </SettingsButton>
                <SettingsButton
                    aria-describedby={
                        finishError ? "onboarding-finish-error" : undefined
                    }
                    busy={busy}
                    disabled={busy}
                    onClick={onFinish}
                    variant="primary"
                >
                    {t(
                        busy
                            ? "onboarding.finish.submitting"
                            : "onboarding.finish.submit",
                    )}
                </SettingsButton>
            </SettingsActions>
        </>
    );
}
