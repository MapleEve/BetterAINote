import { ProviderFields } from "@/components/business/provider-detail";
import {
    SettingsActions,
    SettingsButton,
} from "@/components/business/settings-actions";
import { SourceMark } from "@/components/business/source-mark";
import { useLanguage } from "@/components/language-provider";
import { FieldRow, FieldValue } from "@/components/ui/field-row";
import { Input } from "@/components/ui/input";
import { OptionRow, OptionRowGroup } from "@/components/ui/option-row";
import { DataSourceFieldControl } from "@/features/data-sources/data-source-field-control";
import { SourceAuthModePicker } from "@/features/data-sources/source-auth-mode-picker";
import type { useOnboardingDataSource } from "@/features/data-sources/use-onboarding-data-source";
import { getSourceAuthModeDisplayLabel } from "@/lib/data-sources/presentation";

type OnboardingSource = ReturnType<typeof useOnboardingDataSource>;

export function SourceStep({
    connectedProviders,
    currentDraft,
    currentProviderCatalog,
    isConnecting,
    isSaving,
    onNext,
    provider,
    providerFields,
    providerOptions,
    selectProvider,
    setAuthMode,
    setBaseUrl,
    updateField,
    usesCustomServerSelector,
}: Pick<
    OnboardingSource,
    | "connectedProviders"
    | "currentDraft"
    | "currentProviderCatalog"
    | "provider"
    | "providerFields"
    | "providerOptions"
    | "selectProvider"
    | "setAuthMode"
    | "setBaseUrl"
    | "updateField"
    | "usesCustomServerSelector"
> & {
    isConnecting: boolean;
    isSaving: boolean;
    onNext: () => void;
}) {
    const { language, t } = useLanguage();
    const hasAuthModes = currentProviderCatalog.authModes.length > 1;

    return (
        <>
            <OptionRowGroup
                aria-label={t("onboarding.source.options")}
                disabled={isSaving}
                onValueChange={(value) => {
                    // One source always stays chosen; its fields are below.
                    if (value) selectProvider(value);
                }}
                value={provider}
            >
                {providerOptions.map((item) => (
                    <OptionRow
                        key={item.provider}
                        media={
                            <SourceMark
                                label={item.label}
                                provider={item.provider}
                                size="row"
                            />
                        }
                        value={item.provider}
                    >
                        {item.label} ·{" "}
                        {t(
                            connectedProviders.includes(item.provider)
                                ? "onboarding.transcription.connected"
                                : "onboarding.transcription.notConnected",
                        )}
                    </OptionRow>
                ))}
            </OptionRowGroup>
            <div className="pt-3.5">
                {hasAuthModes ? (
                    <SourceAuthModePicker
                        authMode={currentDraft.authMode}
                        authModes={currentProviderCatalog.authModes}
                        disabled={isSaving}
                        onChange={setAuthMode}
                    />
                ) : null}
                <ProviderFields>
                    {currentProviderCatalog.authModes.length > 1 ? null : (
                        <FieldRow
                            name={t("onboarding.source.authMode")}
                            variant="setting"
                        >
                            <FieldValue>
                                {getSourceAuthModeDisplayLabel(
                                    currentDraft.authMode,
                                    language,
                                )}
                            </FieldValue>
                        </FieldRow>
                    )}
                    {usesCustomServerSelector ? (
                        <FieldRow
                            name={t("onboarding.source.serviceAddress")}
                            variant="setting"
                        >
                            <FieldValue>
                                {t("onboarding.source.serviceBySignIn")}
                            </FieldValue>
                        </FieldRow>
                    ) : (
                        <FieldRow
                            description={t(
                                "onboarding.source.serviceAddressHint",
                            )}
                            descriptionId="source-base-url-description"
                            htmlFor="source-base-url"
                            name={t("onboarding.source.serviceAddress")}
                            variant="setting"
                        >
                            <Input
                                aria-describedby="source-base-url-description"
                                className="w-60"
                                disabled={isSaving}
                                id="source-base-url"
                                onChange={(event) =>
                                    setBaseUrl(event.target.value)
                                }
                                value={currentDraft.baseUrl}
                            />
                        </FieldRow>
                    )}
                    {providerFields.map((field) => (
                        <DataSourceFieldControl
                            key={field.id}
                            disabled={isSaving}
                            field={field}
                            fieldId={field.id}
                            onValueChange={updateField}
                        />
                    ))}
                </ProviderFields>
            </div>
            <SettingsActions
                className="mt-3.5"
                aria-label={t("onboarding.source.actions")}
            >
                <SettingsButton
                    busy={isConnecting}
                    disabled={isSaving}
                    onClick={onNext}
                    variant="primary"
                >
                    {t(
                        isConnecting
                            ? "onboarding.source.connecting"
                            : "onboarding.next",
                    )}
                </SettingsButton>
            </SettingsActions>
        </>
    );
}
