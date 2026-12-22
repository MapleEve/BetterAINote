"use client";

import type { Ref } from "react";
import { useLanguage } from "@/components/language-provider";
import { useSettingsSectionBusy } from "@/features/settings/components/settings-busy-context";
import {
    SettingsLoadError,
    SettingsPanel,
} from "@/features/settings/components/settings-section-primitives";
import { SettingsSectionSkeleton } from "@/features/settings/components/settings-skeletons";
import { usePlaybackSettingsStore } from "@/features/settings/playback-settings-store";
import { useSyncSettingsStore } from "@/features/settings/sync-settings-store";
import { PlaybackSection } from "./playback-section";
import { SyncSection } from "./sync-section";

export function MiscSection({
    scrollRef,
}: {
    scrollRef?: Ref<HTMLDivElement>;
}) {
    const { language } = useLanguage();
    const isZh = language === "zh-CN";
    const sync = useSyncSettingsStore();
    const playback = usePlaybackSettingsStore();
    const busy =
        sync.isLoading ||
        sync.isSaving ||
        playback.isLoading ||
        playback.isSaving;
    const title = isZh ? "杂项" : "Misc";

    useSettingsSectionBusy("misc", busy);

    if (
        (sync.isLoading && !sync.hasLoaded) ||
        (playback.isLoading && !playback.hasLoaded)
    ) {
        return (
            <SettingsSectionSkeleton fieldsPerCard={2} scrollRef={scrollRef} />
        );
    }

    if (
        (sync.loadError && !sync.hasLoaded) ||
        (playback.loadError && !playback.hasLoaded)
    ) {
        return (
            <SettingsLoadError
                busy={busy}
                message={
                    isZh
                        ? "同步与播放设置加载失败，请重试。"
                        : "Sync and playback settings could not be loaded. Try again."
                }
                onRetry={() => {
                    void sync.ensureSyncSettingsLoaded().catch(() => {});
                    void playback
                        .ensurePlaybackSettingsLoaded()
                        .catch(() => {});
                }}
                scrollRef={scrollRef}
                title={title}
            />
        );
    }

    return (
        <SettingsPanel
            busy={busy}
            description={
                isZh
                    ? "同步、播放和其它非 provider 设置统一收敛在这里，避免继续新增平行设置页。"
                    : "Sync, playback, and other non-provider settings are collected here."
            }
            scrollRef={scrollRef}
            title={title}
        >
            <SyncSection />
            <PlaybackSection />
        </SettingsPanel>
    );
}
