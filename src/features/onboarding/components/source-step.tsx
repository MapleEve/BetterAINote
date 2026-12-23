import type { ComponentProps, ReactNode } from "react";
import {
    ProviderCard,
    ProviderList,
} from "@/components/business/provider-card";
import {
    ProviderFields,
    ProviderLayout,
} from "@/components/business/provider-detail";
import {
    SettingsActions,
    SettingsButton,
} from "@/components/business/settings-actions";
import {
    SettingsPane,
    SettingsSection,
} from "@/components/business/settings-pane";
import { useLanguage } from "@/components/language-provider";
import { StatusPill } from "@/components/ui/badge";
import { FieldRow, FieldValue } from "@/components/ui/field-row";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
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
    notices,
    onNext,
    paneProps,
    provider,
    providerFields,
    providerOptions,
    selectProvider,
    setAuthMode,
    setBaseUrl,
    sourceLabel,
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
    | "sourceLabel"
    | "updateField"
    | "usesCustomServerSelector"
> & {
    isConnecting: boolean;
    isSaving: boolean;
    notices: ReactNode;
    onNext: () => void;
    paneProps: ComponentProps<typeof SettingsPane>;
}) {
    const { language, t } = useLanguage();
    const connected = connectedProviders.includes(provider);

    return (
        <ProviderLayout
            compactNavigation={
                <Select
                    aria-label={t("onboarding.source.label")}
                    disabled={isSaving}
                    id="source-provider"
                    onValueChange={selectProvider}
                    options={providerOptions.map((item) => ({
                        label: item.label,
                        value: item.provider,
                    }))}
                    value={provider}
                />
            }
            list={
                <ProviderList
                    aria-label={t("onboarding.source.options")}
                    title={`${t("onboarding.source.label")} · ${providerOptions.length}`}
                >
                    {providerOptions.map((item) => (
                        <ProviderCard
                            key={item.provider}
                            disabled={isSaving}
                            hint={t(
                                item.provider === provider
                                    ? "onboarding.source.optionActive"
                                    : "onboarding.source.optionInactive",
                            )}
                            name={item.label}
                            onClick={() => selectProvider(item.provider)}
                            provider={item.provider}
                            selected={item.provider === provider}
                            status={
                                connectedProviders.includes(item.provider)
                                    ? {
                                          label: t(
                                              "onboarding.transcription.connected",
                                          ),
                                          tone: "ok",
                                      }
                                    : undefined
                            }
                        />
                    ))}
                </ProviderList>
            }
        >
            <SettingsPane {...paneProps}>
                {notices}
                <SettingsSection
                    description={t("onboarding.source.authModeHint")}
                    headingId="onboarding-source-heading"
                    title={sourceLabel}
                    trailing={
                        <StatusPill
                            size="detail"
                            tone={connected ? "ok" : "neu"}
                        >
                            {t(
                                connected
                                    ? "onboarding.transcription.connected"
                                    : "onboarding.transcription.notConnected",
                            )}
                        </StatusPill>
                    }
                >
                    <div className="pt-3">
                        {currentProviderCatalog.authModes.length > 1 ? (
                            <SourceAuthModePicker
                                authMode={currentDraft.authMode}
                                authModes={currentProviderCatalog.authModes}
                                disabled={isSaving}
                                onChange={setAuthMode}
                            />
                        ) : null}
                        <ProviderFields>
                            {currentProviderCatalog.authModes.length >
                            1 ? null : (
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
                </SettingsSection>
            </SettingsPane>
        </ProviderLayout>
    );
}
