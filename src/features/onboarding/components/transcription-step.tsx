import {
    SettingsActions,
    SettingsButton,
} from "@/components/business/settings-actions";
import { SetupNote } from "@/components/business/setup-card";
import { SourceMark } from "@/components/business/source-mark";
import { useLanguage } from "@/components/language-provider";
import { OptionRow, OptionRowGroup } from "@/components/ui/option-row";
import {
    DEFAULT_TRANSCRIPTION_SOURCES,
    type DefaultTranscriptionSource,
} from "@/features/onboarding/use-onboarding";
import type { SourceProvider } from "@/lib/data-sources/catalog";

export function TranscriptionStep({
    connectedProviders,
    defaultTranscriptionSource,
    isSaving,
    onBack,
    onNext,
    onSkip,
    setDefaultTranscriptionSource,
}: {
    connectedProviders: SourceProvider[];
    defaultTranscriptionSource: DefaultTranscriptionSource | null;
    isSaving: boolean;
    onBack: () => void;
    onNext: () => void;
    onSkip: () => void;
    setDefaultTranscriptionSource: (
        value: DefaultTranscriptionSource | null,
    ) => void;
}) {
    const { t } = useLanguage();
    const options = DEFAULT_TRANSCRIPTION_SOURCES.map((id) => ({
        connected: connectedProviders.includes(id),
        id,
        name: t(`onboarding.transcription.${id}`),
    }));

    const choose = (value: string) => {
        if (isSaving) return;
        if (!value) {
            setDefaultTranscriptionSource(null);
            return;
        }
        const option = options.find((item) => item.id === value);
        if (option?.connected) setDefaultTranscriptionSource(option.id);
    };

    const nothingToChoose = !options.some((option) => option.connected);

    return (
        <>
            <OptionRowGroup
                aria-label={t("onboarding.transcription.sources")}
                disabled={isSaving}
                onValueChange={choose}
                value={defaultTranscriptionSource ?? ""}
            >
                {options.map((option) => (
                    <OptionRow
                        key={option.id}
                        disabled={isSaving || !option.connected}
                        media={
                            <SourceMark
                                label={option.name}
                                provider={option.id}
                                size="row"
                            />
                        }
                        value={option.id}
                    >
                        {option.name} ·{" "}
                        {t(
                            option.connected
                                ? "onboarding.transcription.connected"
                                : "onboarding.transcription.notConnected",
                        )}
                    </OptionRow>
                ))}
            </OptionRowGroup>
            {options.every((option) => option.connected) ? null : (
                <SetupNote>
                    {t(
                        connectedProviders.length === 0
                            ? "onboarding.transcription.noSource"
                            : nothingToChoose
                              ? "onboarding.transcription.noneConnected"
                              : "onboarding.transcription.connectFirst",
                    )}
                </SetupNote>
            )}
            <SettingsActions
                className="mt-3.5"
                aria-label={t("onboarding.transcription.actions")}
            >
                <SettingsButton disabled={isSaving} onClick={onBack}>
                    {t("onboarding.back")}
                </SettingsButton>
                {nothingToChoose ? null : (
                    <SettingsButton disabled={isSaving} onClick={onSkip}>
                        {t("onboarding.skip")}
                    </SettingsButton>
                )}
                <SettingsButton
                    disabled={isSaving}
                    onClick={nothingToChoose ? onSkip : onNext}
                    variant="primary"
                >
                    {t("onboarding.next")}
                </SettingsButton>
            </SettingsActions>
        </>
    );
}
