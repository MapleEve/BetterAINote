"use client";

import type { Ref } from "react";
import {
    SettingsPane,
    SettingsSection,
} from "@/components/business/settings-pane";
import { useLanguage } from "@/components/language-provider";
import { FieldRow } from "@/components/ui/field-row";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useSettingsSectionBusy } from "@/features/settings/components/settings-busy-context";
import { SettingsLoadError } from "@/features/settings/components/settings-load-error";
import { SettingsSaveStatus } from "@/features/settings/components/settings-save";
import { SettingsSectionSkeleton } from "@/features/settings/components/settings-section-skeleton";
import { useTranscriptionSettingsStore } from "@/features/settings/transcription-settings-store";
import { useSettingsSave } from "@/features/settings/use-settings-save";

const TRANSCRIPTION_LANGUAGES = [
    { en: "Auto detect", value: "", zh: "自动检测" },
    { en: "Chinese", value: "zh", zh: "中文" },
    { en: "English", value: "en", zh: "英语" },
    { en: "Japanese", value: "ja", zh: "日语" },
    { en: "Korean", value: "ko", zh: "韩语" },
    { en: "French", value: "fr", zh: "法语" },
    { en: "German", value: "de", zh: "德语" },
    { en: "Spanish", value: "es", zh: "西班牙语" },
    { en: "Portuguese", value: "pt", zh: "葡萄牙语" },
    { en: "Italian", value: "it", zh: "意大利语" },
    { en: "Russian", value: "ru", zh: "俄语" },
] as const;

export function TranscriptionSection({
    scrollRef,
}: {
    scrollRef?: Ref<HTMLDivElement>;
}) {
    const { language } = useLanguage();
    const isZh = language === "zh-CN";
    const {
        ensureTranscriptionSettingsLoaded,
        hasLoaded,
        isLoading,
        isSaving,
        loadError,
        settings,
        updateTranscriptionSettings,
    } = useTranscriptionSettingsStore();
    const { saveState, trackSave } = useSettingsSave();
    const busy = isLoading || isSaving;
    const title = isZh ? "转录设置" : "Transcription Settings";

    useSettingsSectionBusy("transcription", busy);

    if (isLoading && !hasLoaded) {
        return <SettingsSectionSkeleton scrollRef={scrollRef} />;
    }

    if (loadError && !hasLoaded) {
        return (
            <SettingsLoadError
                busy={busy}
                message={
                    isZh
                        ? "转录设置加载失败，请重试。"
                        : "Transcription settings could not be loaded. Try again."
                }
                onRetry={() =>
                    void ensureTranscriptionSettingsLoaded().catch(() => {})
                }
                scrollRef={scrollRef}
                title={title}
            />
        );
    }

    return (
        <SettingsPane
            ref={scrollRef}
            aria-busy={busy}
            aria-label={title}
            title={title}
        >
            <SettingsSection
                description={
                    isZh
                        ? "只控制 BetterAINote 的公共转录策略。具体上游录音平台请去「数据源」，具体私有服务请去「VoScript 服务」或「AI 重命名服务」。"
                        : "Only controls BetterAINote shared transcription policy. Upstream recording platforms live under Data Sources; private services live under VoScript Service or AI Rename Service."
                }
                headingId="shared-transcription-behavior-heading"
                trailing={<SettingsSaveStatus state={saveState} />}
                title={isZh ? "公共转录行为" : "Shared Transcription Behavior"}
            >
                <FieldRow
                    variant="setting"
                    htmlFor="transcription-auto-transcribe"
                    description={
                        isZh
                            ? "录音从数据源同步下来后自动进入本地转录队列"
                            : "After recordings sync from data sources, automatically add them to the local transcription queue."
                    }
                    name={
                        isZh
                            ? "自动转录新录音"
                            : "Auto-transcribe new recordings"
                    }
                >
                    <Switch
                        id="transcription-auto-transcribe"
                        checked={settings.autoTranscribe}
                        disabled={busy}
                        onCheckedChange={(autoTranscribe) =>
                            trackSave(
                                updateTranscriptionSettings({ autoTranscribe }),
                            )
                        }
                    />
                </FieldRow>
                <FieldRow
                    variant="setting"
                    htmlFor="transcription-language"
                    description={
                        isZh
                            ? "指定 BetterAINote 期望传给转录服务的语言偏好，自动检测会省略 language 字段"
                            : "Language preference passed to transcription services. Auto detect omits the language field."
                    }
                    name={
                        isZh ? "默认转录语言" : "Default transcription language"
                    }
                >
                    <Select
                        id="transcription-language"
                        aria-label={
                            isZh
                                ? "默认转录语言"
                                : "Default transcription language"
                        }
                        className="w-auto"
                        disabled={busy}
                        onValueChange={(value) =>
                            trackSave(
                                updateTranscriptionSettings({
                                    defaultTranscriptionLanguage:
                                        value.trim() || null,
                                }),
                            )
                        }
                        options={TRANSCRIPTION_LANGUAGES.map((option) => ({
                            label: isZh ? option.zh : option.en,
                            value: option.value,
                        }))}
                        value={settings.defaultTranscriptionLanguage ?? ""}
                    />
                </FieldRow>
            </SettingsSection>
        </SettingsPane>
    );
}
