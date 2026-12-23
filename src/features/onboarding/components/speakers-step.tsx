import {
    SettingsActions,
    SettingsButton,
} from "@/components/business/settings-actions";
import { useLanguage } from "@/components/language-provider";
import { FieldRow, FieldValue } from "@/components/ui/field-row";
import { Input } from "@/components/ui/input";
import type { SpeakerSaveState } from "@/features/onboarding/use-onboarding";

export function SpeakersStep({
    isSaving,
    onBack,
    onNext,
    onSkip,
    setSpeakerName,
    setSpeakerVoiceprint,
    speakerName,
    speakerState,
    speakerVoiceprint,
}: {
    isSaving: boolean;
    onBack: () => void;
    onNext: () => void;
    onSkip: () => void;
    setSpeakerName: (value: string) => void;
    setSpeakerVoiceprint: (value: string) => void;
    speakerName: string;
    speakerState: SpeakerSaveState;
    speakerVoiceprint: string;
}) {
    const { t } = useLanguage();
    const locked = isSaving || speakerState === "saving";
    const name = speakerName.trim();

    return (
        <>
            <div>
                <FieldRow
                    description={t("onboarding.speakers.nameHint")}
                    descriptionId="speaker-name-description"
                    htmlFor="speaker-name"
                    name={t("onboarding.speakers.name")}
                    variant="setting"
                >
                    <Input
                        aria-describedby="speaker-name-description"
                        className="w-60"
                        disabled={locked}
                        id="speaker-name"
                        onChange={(event) => setSpeakerName(event.target.value)}
                        placeholder={t("onboarding.speakers.namePlaceholder")}
                        value={speakerName}
                    />
                </FieldRow>
                <FieldRow
                    description={t("onboarding.speakers.voiceprintHint")}
                    descriptionId="speaker-voiceprint-description"
                    htmlFor="speaker-voiceprint"
                    name={t("onboarding.speakers.voiceprint")}
                    variant="setting"
                >
                    <Input
                        aria-describedby="speaker-voiceprint-description"
                        className="w-60"
                        disabled={locked}
                        id="speaker-voiceprint"
                        onChange={(event) =>
                            setSpeakerVoiceprint(event.target.value)
                        }
                        placeholder="voiceprint-local-1"
                        value={speakerVoiceprint}
                    />
                </FieldRow>
                <FieldRow
                    name={t("onboarding.speakers.status")}
                    variant="setting"
                >
                    <FieldValue>
                        {name
                            ? t(
                                  speakerState === "saved"
                                      ? "onboarding.speakers.created"
                                      : "onboarding.speakers.willCreate",
                                  { name },
                              )
                            : t("onboarding.speakers.empty")}
                    </FieldValue>
                </FieldRow>
            </div>
            <SettingsActions
                className="mt-3.5"
                aria-label={t("onboarding.speakers.actions")}
            >
                <SettingsButton disabled={locked} onClick={onBack}>
                    {t("onboarding.back")}
                </SettingsButton>
                <SettingsButton disabled={locked} onClick={onSkip}>
                    {t("onboarding.skip")}
                </SettingsButton>
                <SettingsButton
                    busy={speakerState === "saving"}
                    disabled={locked}
                    onClick={onNext}
                    variant="primary"
                >
                    {t(
                        speakerState === "saving"
                            ? "onboarding.speakers.saving"
                            : "onboarding.speakers.save",
                    )}
                </SettingsButton>
            </SettingsActions>
        </>
    );
}
