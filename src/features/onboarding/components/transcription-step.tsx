import {
    SettingsActions,
    SettingsButton,
} from "@/components/business/settings-actions";
import { SourceMark } from "@/components/business/source-mark";
import { useLanguage } from "@/components/language-provider";
import { Banner } from "@/components/ui/banner";
import { ChoiceCard, ChoiceCardGroup } from "@/components/ui/choice-card";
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

    return (
        <section aria-label={t("onboarding.transcription.section")}>
            {options.some((option) => !option.connected) ? (
                <Banner
                    className="mb-4"
                    title={t("onboarding.transcription.connectFirst")}
                    variant="notice"
                />
            ) : null}
            <ChoiceCardGroup
                aria-label={t("onboarding.transcription.sources")}
                columns={1}
                disabled={isSaving}
                onValueChange={choose}
                value={defaultTranscriptionSource ?? ""}
            >
                {options.map((option) => {
                    const status = t(
                        option.connected
                            ? "onboarding.transcription.connected"
                            : "onboarding.transcription.notConnected",
                    );
                    return (
                        <ChoiceCard
                            key={option.id}
                            aria-label={`${option.name} · ${status}`}
                            description={status}
                            disabled={isSaving || !option.connected}
                            media={
                                <SourceMark
                                    label={option.name}
                                    provider={option.id}
                                    size="card"
                                />
                            }
                            title={option.name}
                            value={option.id}
                        />
                    );
                })}
            </ChoiceCardGroup>
            <SettingsActions aria-label={t("onboarding.transcription.actions")}>
                <SettingsButton disabled={isSaving} onClick={onBack}>
                    {t("onboarding.back")}
                </SettingsButton>
                <SettingsButton disabled={isSaving} onClick={onSkip}>
                    {t("onboarding.skip")}
                </SettingsButton>
                <SettingsButton
                    disabled={isSaving}
                    onClick={onNext}
                    variant="primary"
                >
                    {t("onboarding.next")}
                </SettingsButton>
            </SettingsActions>
        </section>
    );
}
