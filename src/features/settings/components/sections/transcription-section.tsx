"use client";

import { Info } from "lucide-react";
import { type Ref, useEffect, useState } from "react";
import { SettingsButton } from "@/components/business/settings-actions";
import {
    SettingsPane,
    SettingsSection,
} from "@/components/business/settings-pane";
import { useLanguage } from "@/components/language-provider";
import { StatusPill } from "@/components/ui/badge";
import { Banner } from "@/components/ui/banner";
import { FieldRow } from "@/components/ui/field-row";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useSettingsSectionBusy } from "@/features/settings/components/settings-busy-context";
import { SettingsLoadError } from "@/features/settings/components/settings-load-error";
import { SettingsSaveStatus } from "@/features/settings/components/settings-save";
import { SettingsSectionSkeleton } from "@/features/settings/components/settings-section-skeleton";
import { useTranscriptionSettingsStore } from "@/features/settings/transcription-settings-store";
import { useSettingsSave } from "@/features/settings/use-settings-save";
import type { TranscriptionEngine } from "@/lib/settings/transcription-settings-body";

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

const TRANSCRIPTION_ENGINE_OPTIONS: ReadonlyArray<{
    en: string;
    value: TranscriptionEngine;
    zh: string;
}> = [
    {
        en: "VoScript (local private, supports speaker voiceprints)",
        value: "voscript",
        zh: "VoScript（本地私有，支持说话人声纹）",
    },
    {
        en: "vstream (streaming plugin, no speaker voiceprints)",
        value: "vstream",
        zh: "vstream（流式转写插件，不含说话人声纹）",
    },
];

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
    const [moduleDraft, setModuleDraft] = useState(
        settings.vstreamModuleSpecifier ?? "",
    );

    useEffect(() => {
        setModuleDraft(settings.vstreamModuleSpecifier ?? "");
    }, [settings.vstreamModuleSpecifier]);

    const busy = isLoading || isSaving;
    const title = isZh ? "转录设置" : "Transcription Settings";
    const isVstream = settings.transcriptionEngine === "vstream";
    const pluginReady = settings.vstreamPluginStatus.ready;
    const pluginStatusLabel = pluginReady
        ? isZh
            ? "已就绪"
            : "Ready"
        : settings.vstreamPluginStatus.reason === "invalid"
          ? isZh
              ? "插件不可用"
              : "Unavailable"
          : isZh
            ? "未安装"
            : "Not installed";
    const trimmedDraft = moduleDraft.trim();
    const moduleChanged =
        (trimmedDraft || null) !== (settings.vstreamModuleSpecifier ?? null);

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

    const saveModuleSpecifier = () => {
        if (busy) return;
        trackSave(
            updateTranscriptionSettings({
                vstreamModuleSpecifier: trimmedDraft || null,
            }),
        );
    };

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
                        ? "控制 BetterAINote 的公共转录策略与转写引擎。具体上游录音平台请去「数据源」，私有服务连接请去「VoScript 服务」或「AI 重命名服务」。"
                        : "Controls BetterAINote shared transcription policy and engine. Upstream recording platforms live under Data Sources; private services live under VoScript Service or AI Rename Service."
                }
                headingId="shared-transcription-behavior-heading"
                trailing={<SettingsSaveStatus state={saveState} />}
                title={isZh ? "公共转录行为" : "Shared Transcription Behavior"}
            >
                <FieldRow
                    variant="setting"
                    descriptionId="transcription-engine-description"
                    htmlFor="transcription-engine"
                    description={
                        isZh
                            ? "选择本地转写使用的引擎。VoScript 支持说话人声纹；vstream 为可选外部流式转写插件，不包含说话人识别与声纹。"
                            : "Choose the local transcription engine. VoScript supports speaker voiceprints; vstream is an optional external streaming plugin without speaker diarization or voiceprints."
                    }
                    name={isZh ? "转写引擎" : "Transcription engine"}
                >
                    <Select
                        id="transcription-engine"
                        aria-describedby="transcription-engine-description"
                        aria-label={isZh ? "转写引擎" : "Transcription engine"}
                        className="w-auto"
                        disabled={busy}
                        onValueChange={(value) => {
                            if (value === "voscript" || value === "vstream") {
                                trackSave(
                                    updateTranscriptionSettings({
                                        transcriptionEngine: value,
                                    }),
                                );
                            }
                        }}
                        options={TRANSCRIPTION_ENGINE_OPTIONS.map((option) => ({
                            label: isZh ? option.zh : option.en,
                            value: option.value,
                        }))}
                        value={settings.transcriptionEngine}
                    />
                </FieldRow>
                {isVstream ? (
                    <>
                        <Banner
                            className="my-2"
                            data-part="vstream-engine-notice"
                            description={
                                isZh
                                    ? "vstream 流式转写插件不包含说话人识别与声纹匹配。使用 vstream 转写的录音在详情页会自动隐藏「说话人」标签页。"
                                    : "The vstream streaming plugin does not include speaker identification or voiceprint matching. Recordings transcribed with vstream hide the Speakers tab."
                            }
                            icon={<Info />}
                            title={
                                isZh
                                    ? "流式转写插件模式（不含说话人声纹）"
                                    : "Streaming plugin mode (no speaker voiceprints)"
                            }
                            tone={pluginReady ? "info" : "warn"}
                            variant="note"
                        />
                        <FieldRow
                            variant="setting"
                            description={
                                pluginReady
                                    ? isZh
                                        ? "已检测到可用插件，无需额外配置即可直接使用；如需替换，可在下方填写其他 npm 包名或通过环境变量覆盖。"
                                        : "Plugin detected and ready to use with no extra configuration. You can optionally override the npm package name below or via environment variables."
                                    : isZh
                                      ? "当前环境未检测到可用插件。默认按顺序检测 vstream-asr 与 @mapleeve/vstream-asr，请确认插件已安装，或在下方填写已安装的 npm 包名 / 通过环境变量 BETTERAINOTE_VSTREAM_MODULE 或 VSTREAM_ASR_MODULE 指定。"
                                      : "No compatible plugin detected in this environment. Checks vstream-asr and @mapleeve/vstream-asr by default; install the plugin, enter an installed npm package name below, or set BETTERAINOTE_VSTREAM_MODULE / VSTREAM_ASR_MODULE."
                            }
                            name={isZh ? "插件状态" : "Plugin status"}
                        >
                            <StatusPill
                                busy={false}
                                data-part="vstream-plugin-status"
                                data-state={settings.vstreamPluginStatus.reason}
                                tone={pluginReady ? "ok" : "warn"}
                            >
                                {pluginStatusLabel}
                            </StatusPill>
                        </FieldRow>
                        <FieldRow
                            variant="setting"
                            descriptionId="transcription-vstream-module-description"
                            htmlFor="transcription-vstream-module"
                            description={
                                isZh
                                    ? "留空将自动使用内置或默认插件（vstream-asr / @mapleeve/vstream-asr）；如需使用其他已安装的 npm 包，可在此覆盖。本机自定义路径请通过服务端环境变量 BETTERAINOTE_VSTREAM_MODULE 或 VSTREAM_ASR_MODULE 配置。"
                                    : "Leave empty to use the bundled or default plugin (vstream-asr / @mapleeve/vstream-asr), or enter another installed npm package name. For a custom local file path, set BETTERAINOTE_VSTREAM_MODULE or VSTREAM_ASR_MODULE on the server."
                            }
                            name={
                                isZh
                                    ? "插件包名（可选）"
                                    : "Plugin package name (optional)"
                            }
                        >
                            <div className="flex items-center gap-2">
                                <Input
                                    id="transcription-vstream-module"
                                    aria-describedby="transcription-vstream-module-description"
                                    aria-label={
                                        isZh
                                            ? "插件包名（可选）"
                                            : "Plugin package name (optional)"
                                    }
                                    className="w-56"
                                    disabled={busy}
                                    onChange={(event) =>
                                        setModuleDraft(event.target.value)
                                    }
                                    onKeyDown={(event) => {
                                        if (
                                            event.key === "Enter" &&
                                            moduleChanged
                                        ) {
                                            event.preventDefault();
                                            saveModuleSpecifier();
                                        }
                                    }}
                                    placeholder="@mapleeve/vstream-asr"
                                    value={moduleDraft}
                                />
                                <SettingsButton
                                    disabled={busy || !moduleChanged}
                                    onClick={saveModuleSpecifier}
                                >
                                    {isZh ? "应用" : "Apply"}
                                </SettingsButton>
                            </div>
                        </FieldRow>
                    </>
                ) : null}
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
