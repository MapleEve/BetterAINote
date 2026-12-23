"use client";

import type { Ref } from "react";
import { SettingsPane } from "@/components/business/settings-pane";
import { useLanguage } from "@/components/language-provider";
import { SpeakerProfilesPanel } from "@/features/settings/components/sections/speaker-profiles-panel";
import {
    VoScriptConnectionForm,
    VoScriptConnectionStatus,
} from "@/features/settings/components/sections/voscript-connection";
import { VoScriptParamsForm } from "@/features/settings/components/sections/voscript-params";
import { useSettingsSectionBusy } from "@/features/settings/components/settings-busy-context";
import { SettingsLoadError } from "@/features/settings/components/settings-load-error";
import { SettingsSectionSkeleton } from "@/features/settings/components/settings-section-skeleton";
import { useVoScriptConnection } from "@/features/settings/use-voscript-connection";
import { useVoScriptParams } from "@/features/settings/use-voscript-params";
import { localizeVoScriptMessage } from "@/features/settings/voscript-messages";
import { useVoScriptSettingsStore } from "@/features/settings/voscript-settings-store";
import type {
    VoScriptSettings,
    VoScriptSettingsUpdate,
} from "@/services/voscript-settings";

function VoScriptSettingsForm({
    busyLoading,
    scrollRef,
    settings,
    title,
    updateVoScriptSettings,
}: {
    busyLoading: boolean;
    scrollRef?: Ref<HTMLDivElement>;
    settings: VoScriptSettings;
    title: string;
    updateVoScriptSettings: (updates: VoScriptSettingsUpdate) => Promise<void>;
}) {
    const connection = useVoScriptConnection(settings, updateVoScriptSettings);
    const runtime = useVoScriptParams(settings, updateVoScriptSettings);
    const busy = busyLoading || connection.isBusy || runtime.isBusy;
    const showStatus = connection.testError !== null || connection.isIncomplete;

    useSettingsSectionBusy("voscript", busy);

    return (
        <SettingsPane
            ref={scrollRef}
            aria-busy={busy}
            aria-label={title}
            title={title}
        >
            {showStatus ? (
                <VoScriptConnectionStatus testError={connection.testError} />
            ) : null}
            <VoScriptConnectionForm
                busy={busy}
                connection={connection}
                hasStatus={showStatus}
            />
            <VoScriptParamsForm busy={busy} runtime={runtime} />
            <SpeakerProfilesPanel connectionRevision={connection.revision} />
        </SettingsPane>
    );
}

export function VoScriptSection({
    scrollRef,
}: {
    scrollRef?: Ref<HTMLDivElement>;
}) {
    const { language } = useLanguage();
    const isZh = language === "zh-CN";
    const {
        ensureVoScriptSettingsLoaded,
        hasLoaded,
        isLoading,
        isSaving,
        loadError,
        settings,
        updateVoScriptSettings,
    } = useVoScriptSettingsStore();
    const title = isZh ? "VoScript 服务" : "VoScript Service";

    if (isLoading && !hasLoaded) {
        return <VoScriptSectionSkeleton scrollRef={scrollRef} />;
    }

    if (loadError && !hasLoaded) {
        return (
            <SettingsLoadError
                busy={isLoading}
                message={localizeVoScriptMessage(loadError, isZh)}
                onRetry={() =>
                    void ensureVoScriptSettingsLoaded().catch(() => {})
                }
                scrollRef={scrollRef}
                title={title}
            />
        );
    }

    return (
        <VoScriptSettingsForm
            busyLoading={isLoading || isSaving}
            scrollRef={scrollRef}
            settings={settings}
            title={title}
            updateVoScriptSettings={updateVoScriptSettings}
        />
    );
}

function VoScriptSectionSkeleton({
    scrollRef,
}: {
    scrollRef?: Ref<HTMLDivElement>;
}) {
    useSettingsSectionBusy("voscript", true);

    return <SettingsSectionSkeleton scrollRef={scrollRef} />;
}
