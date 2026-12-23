"use client";

import { useCallback, useMemo, useState } from "react";
import { toast } from "sonner";
import {
    DATA_SOURCE_CATALOG,
    DATA_SOURCE_PROVIDERS,
    type SourceProvider,
} from "@/lib/data-sources/catalog";
import {
    buildDataSourceSavePayload,
    createDefaultSourceDrafts,
    type DataSourceDraftState,
    type DataSourceFormField,
    getProviderFormFields,
    getSourceProviderLabel,
    getSourceProviderSettingsLabel,
    providerUsesCustomServerSelector,
} from "@/lib/data-sources/presentation";
import type { DataSourceUiState } from "@/lib/data-sources/presentation-definition-types";
import type { UiLanguage } from "@/lib/i18n";
import { saveDataSource } from "@/services/data-sources";

interface UseOnboardingDataSourceOptions {
    endpoint: string;
    language: UiLanguage;
}

export const INITIAL_ONBOARDING_SOURCE_PROVIDER: SourceProvider = "plaud";

function getEmptySecretPresence(
    draft: DataSourceDraftState[SourceProvider],
): Record<string, boolean> {
    return Object.fromEntries(
        Object.keys(draft.secrets).map((key) => [key, false]),
    ) as Record<string, boolean>;
}

function buildOnboardingSourceState(
    provider: SourceProvider,
    draft: DataSourceDraftState[SourceProvider],
): DataSourceUiState {
    return {
        provider,
        enabled: true,
        authMode: draft.authMode,
        baseUrl: draft.baseUrl,
        config: draft.config,
        secretsConfigured: getEmptySecretPresence(draft),
    };
}

function updateDraftFieldValue(
    draft: DataSourceDraftState[SourceProvider],
    field: DataSourceFormField,
    value: string | boolean,
): DataSourceDraftState[SourceProvider] {
    if (field.target === "root") {
        return {
            ...draft,
            [field.key]: value,
        };
    }

    if (field.target === "config") {
        return {
            ...draft,
            config: {
                ...draft.config,
                [field.key]: value,
            },
        };
    }

    return {
        ...draft,
        secrets: {
            ...draft.secrets,
            [field.key]: String(value),
        },
    };
}

export function useOnboardingDataSource({
    endpoint,
    language,
}: UseOnboardingDataSourceOptions) {
    const isZh = language === "zh-CN";
    const [provider, setProvider] = useState<SourceProvider>(
        INITIAL_ONBOARDING_SOURCE_PROVIDER,
    );
    const [drafts, setDrafts] = useState<DataSourceDraftState>(
        createDefaultSourceDrafts(),
    );
    const [isSaving, setIsSaving] = useState(false);
    const [connectedProvider, setConnectedProvider] =
        useState<SourceProvider | null>(null);
    const [connectedProviders, setConnectedProviders] = useState<
        SourceProvider[]
    >([]);

    const currentDraft = drafts[provider];
    const currentProviderCatalog = DATA_SOURCE_CATALOG[provider];
    const currentState = useMemo(
        () => buildOnboardingSourceState(provider, currentDraft),
        [currentDraft, provider],
    );

    const sourceLabel = useMemo(
        () => getSourceProviderLabel(provider, language),
        [language, provider],
    );
    const providerOptions = useMemo(
        () =>
            DATA_SOURCE_PROVIDERS.map((item) => ({
                provider: item,
                label: getSourceProviderSettingsLabel(item, language),
            })),
        [language],
    );
    const connectedSourceLabel = useMemo(
        () =>
            connectedProvider
                ? getSourceProviderLabel(connectedProvider, language)
                : null,
        [connectedProvider, language],
    );

    const providerFields = useMemo(
        () =>
            getProviderFormFields(
                currentState,
                { [provider]: currentDraft.secrets },
                language,
                "onboarding",
            ),
        [currentDraft.secrets, currentState, language, provider],
    );

    const updateDraft = useCallback(
        (
            nextProvider: SourceProvider,
            updater: (
                draft: DataSourceDraftState[SourceProvider],
            ) => DataSourceDraftState[SourceProvider],
        ) => {
            setDrafts((current) => ({
                ...current,
                [nextProvider]: updater(current[nextProvider]),
            }));
        },
        [],
    );

    const setAuthMode = useCallback(
        (authMode: string) => {
            updateDraft(provider, (draft) => ({
                ...draft,
                authMode,
            }));
        },
        [provider, updateDraft],
    );

    const setBaseUrl = useCallback(
        (baseUrl: string) => {
            updateDraft(provider, (draft) => ({
                ...draft,
                baseUrl,
            }));
        },
        [provider, updateDraft],
    );

    const selectProvider = useCallback((nextProvider: string) => {
        setProvider(nextProvider as SourceProvider);
    }, []);

    const updateField = useCallback(
        (field: DataSourceFormField, value: string | boolean) => {
            updateDraft(provider, (draft) =>
                updateDraftFieldValue(draft, field, value),
            );
        },
        [provider, updateDraft],
    );

    // Only the fields of the chosen sign-in method: what was typed for another
    // method stays in the draft but is neither shown nor saved.
    const getSecretFields = useCallback(
        (target: SourceProvider) =>
            getProviderFormFields(
                buildOnboardingSourceState(target, drafts[target]),
                { [target]: drafts[target].secrets },
                language,
                "onboarding",
            ).filter((field) => field.target === "secret"),
        [drafts, language],
    );
    // Saved credentials are cleared from the draft, so anything left is new.
    const unsavedProviders = useMemo(
        () =>
            DATA_SOURCE_PROVIDERS.filter((item) =>
                getSecretFields(item).some((field) =>
                    String(field.value).trim(),
                ),
            ),
        [getSecretFields],
    );

    const connectSource = useCallback(
        async (target: SourceProvider = provider) => {
            const draft = drafts[target];
            const state = buildOnboardingSourceState(target, draft);
            const secretFields = getSecretFields(target);
            const missingSecret = secretFields.find(
                (field) => !field.optional && !String(field.value).trim(),
            );

            if (missingSecret) {
                toast.error(
                    isZh
                        ? `请填写${missingSecret.label}`
                        : `Please enter ${missingSecret.label}`,
                );
                return false;
            }

            const payload = buildDataSourceSavePayload(
                state,
                { [target]: draft.secrets },
                language,
            );

            setIsSaving(true);
            try {
                await saveDataSource(payload, {
                    endpoint,
                    fallbackMessage: isZh
                        ? "保存数据源失败"
                        : "Failed to save data source",
                });

                setConnectedProvider(target);
                // Saved credentials must not be sent again by a later step.
                updateDraft(target, (current) => ({
                    ...current,
                    secrets: {
                        ...current.secrets,
                        ...Object.fromEntries(
                            secretFields.map((field) => [field.key, ""]),
                        ),
                    },
                }));
                setConnectedProviders((current) =>
                    current.includes(target) ? current : [...current, target],
                );
                const label = getSourceProviderLabel(target, language);
                toast.success(isZh ? `${label} 已连接` : `${label} connected`);
                return true;
            } catch (error) {
                toast.error(
                    error instanceof Error
                        ? error.message
                        : isZh
                          ? "保存数据源失败"
                          : "Failed to save data source",
                );
                return false;
            } finally {
                setIsSaving(false);
            }
        },
        [
            drafts,
            endpoint,
            getSecretFields,
            isZh,
            language,
            provider,
            updateDraft,
        ],
    );

    return {
        connectedProvider,
        connectedProviders,
        connectedSourceLabel,
        connectSource,
        currentDraft,
        currentProviderCatalog,
        drafts,
        isSaving,
        provider,
        providerFields,
        providerOptions,
        setAuthMode,
        setBaseUrl,
        setConnectedProviders,
        selectProvider,
        sourceLabel,
        unsavedProviders,
        updateField,
        usesCustomServerSelector: providerUsesCustomServerSelector(provider),
    };
}
