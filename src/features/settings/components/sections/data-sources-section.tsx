"use client";

import { type Ref, useEffect, useRef, useState } from "react";
import {
    ProviderCard,
    ProviderList,
} from "@/components/business/provider-card";
import { ProviderLayout } from "@/components/business/provider-detail";
import { SettingsPane } from "@/components/business/settings-pane";
import { useLanguage } from "@/components/language-provider";
import { EmptyState } from "@/components/ui/empty-state";
import { Select } from "@/components/ui/select";
import { getDisplayedStatus } from "@/features/data-sources/data-source-copy";
import {
    getSourceActionFailedLabel,
    getSourceStatus,
    type SourceAction,
} from "@/features/data-sources/data-source-status";
import { useDataSourcesSettings } from "@/features/data-sources/use-data-sources-settings";
import { useSettingsSectionBusy } from "@/features/settings/components/settings-busy-context";
import { LoadErrorBanner } from "@/features/settings/components/settings-load-error";
import {
    isSourceProvider,
    type SourceProvider,
} from "@/lib/data-sources/catalog";
import {
    type DataSourceDisplayState,
    getSourceProviderSettingsLabel,
    getSourceProviderStatusHint,
} from "@/lib/data-sources/presentation";
import {
    readBrowserStorage,
    writeBrowserStorage,
} from "@/lib/platform/browser-shell";
import { SourceProviderDetail } from "./source-provider-detail";

const SETTINGS_DATA_SOURCE_PROVIDER_STORAGE_KEY =
    "settings-data-source-provider";
const SOURCE_PROVIDER_DETAIL_ID = "data-source-provider-detail";
const DIMMED_STATES = ["expired", "needs-setup", "paused", "planned"];

/** Status of one card; it has to report a failure while another is open. */
function getCardStatus(
    source: DataSourceDisplayState,
    action: SourceAction | null,
    isZh: boolean,
) {
    const status = getSourceStatus(source, isZh);
    if (action?.phase === "error" && action.errorCode !== "missing-fields") {
        return {
            dimmed: false,
            status: {
                label: getSourceActionFailedLabel(action.kind, isZh),
                tone: "err" as const,
            },
        };
    }
    const displayed = getDisplayedStatus(status, action, isZh);
    return {
        dimmed: !displayed.busy && DIMMED_STATES.includes(status.state),
        status: displayed,
    };
}

export function DataSourcesSection({
    scrollRef,
}: {
    scrollRef?: Ref<HTMLDivElement>;
}) {
    const { language } = useLanguage();
    const isZh = language === "zh-CN";
    const settings = useDataSourcesSettings();
    const {
        actions,
        isLoading,
        loadFailed,
        orderedSavedSources,
        orderedSources,
        refreshSources,
    } = settings;
    const [selectedProvider, setSelectedProvider] =
        useState<SourceProvider | null>(null);
    const restoredProviderRef = useRef(false);
    const providerDetailRef = useRef<HTMLElement | null>(null);

    const selectedSource =
        orderedSources.find((source) => source.provider === selectedProvider) ??
        orderedSources[0] ??
        null;
    const savedSource =
        orderedSavedSources.find(
            (source) => source.provider === selectedSource?.provider,
        ) ?? null;

    // A running sync continues on the server, so it does not hold the dialog.
    useSettingsSectionBusy(
        "data-sources",
        Object.values(actions).some(
            (action) => action?.phase === "busy" && action.kind !== "sync",
        ),
    );

    useEffect(() => {
        if (orderedSources.length === 0) return;

        if (!restoredProviderRef.current) {
            restoredProviderRef.current = true;
            const storedProvider = readBrowserStorage(
                SETTINGS_DATA_SOURCE_PROVIDER_STORAGE_KEY,
            );

            if (
                isSourceProvider(storedProvider) &&
                orderedSources.some(
                    (source) => source.provider === storedProvider,
                )
            ) {
                setSelectedProvider(storedProvider);
                return;
            }
        }

        if (!selectedProvider) setSelectedProvider(orderedSources[0].provider);
    }, [orderedSources, selectedProvider]);

    useEffect(() => {
        if (!selectedProvider) return;
        writeBrowserStorage(
            SETTINGS_DATA_SOURCE_PROVIDER_STORAGE_KEY,
            selectedProvider,
        );
    }, [selectedProvider]);

    useEffect(() => {
        if (!selectedSource?.provider) return;
        const node = providerDetailRef.current;
        if (!node) return;
        node.scrollTop = 0;
        node.scrollLeft = 0;
    }, [selectedSource?.provider]);

    const loadError = loadFailed ? (
        <LoadErrorBanner
            busy={isLoading}
            className="mb-4"
            message={
                isZh
                    ? "没有读到数据源状态，请重试。"
                    : "Data source status could not be loaded. Try again."
            }
            onRetry={() => void refreshSources()}
        />
    ) : null;
    const titleId = selectedSource
        ? `data-source-${selectedSource.provider}-title`
        : undefined;
    const selectedAction = selectedSource
        ? (actions[selectedSource.provider] ?? null)
        : null;
    const selectLabel = isZh ? "选择数据源" : "Select a data source";

    return (
        <ProviderLayout
            ref={scrollRef}
            aria-busy={isLoading}
            compactNavigation={
                <Select
                    id="data-source-provider-select"
                    aria-label={selectLabel}
                    options={orderedSources.map((source) => ({
                        label: getSourceProviderSettingsLabel(
                            source.provider,
                            language,
                        ),
                        value: source.provider,
                    }))}
                    placeholder={selectLabel}
                    value={selectedSource?.provider ?? ""}
                    onValueChange={(value) => {
                        if (isSourceProvider(value)) setSelectedProvider(value);
                    }}
                />
            }
            list={
                <ProviderList
                    aria-label={isZh ? "数据源列表" : "Data source list"}
                    title={`${isZh ? "来源" : "Data Sources"} · ${orderedSavedSources.length || "…"}`}
                >
                    {orderedSavedSources.map((source) => (
                        <ProviderCard
                            key={source.provider}
                            aria-controls={SOURCE_PROVIDER_DETAIL_ID}
                            hint={
                                getSourceProviderStatusHint(source, language) ??
                                (isZh ? "录音来源" : "Recording source")
                            }
                            name={getSourceProviderSettingsLabel(
                                source.provider,
                                language,
                            )}
                            onClick={() => setSelectedProvider(source.provider)}
                            provider={source.provider}
                            selected={
                                source.provider === selectedSource?.provider
                            }
                            {...getCardStatus(
                                source,
                                actions[source.provider] ?? null,
                                isZh,
                            )}
                        />
                    ))}
                </ProviderList>
            }
        >
            <SettingsPane
                ref={providerDetailRef}
                aria-busy={
                    selectedAction?.phase === "busy" &&
                    selectedAction.kind !== "sync"
                }
                aria-labelledby={titleId}
                data-panel="source-provider-detail"
                id={SOURCE_PROVIDER_DETAIL_ID}
            >
                {selectedSource && savedSource && titleId ? (
                    <SourceProviderDetail
                        action={selectedAction}
                        loadError={loadError}
                        saved={savedSource}
                        settings={settings}
                        source={selectedSource}
                        titleId={titleId}
                    />
                ) : (
                    (loadError ?? (
                        <EmptyState
                            aria-live="polite"
                            description={
                                isZh
                                    ? "请稍候，正在读取已保存的数据源状态。"
                                    : "Reading saved data source status."
                            }
                            role="status"
                            title={isZh ? "正在读取来源" : "Loading sources"}
                        />
                    ))
                )}
            </SettingsPane>
        </ProviderLayout>
    );
}
