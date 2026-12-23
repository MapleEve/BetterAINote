"use client";

import { AlertCircle } from "lucide-react";
import { type Ref, useEffect, useState } from "react";
import {
    SettingsPane,
    SettingsSection,
} from "@/components/business/settings-pane";
import { useLanguage } from "@/components/language-provider";
import { Banner } from "@/components/ui/banner";
import { FieldNote, FieldRow } from "@/components/ui/field-row";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useSettingsSectionBusy } from "@/features/settings/components/settings-busy-context";
import { SettingsLoadError } from "@/features/settings/components/settings-load-error";
import { SettingsSaveActions } from "@/features/settings/components/settings-save";
import { SettingsSectionSkeleton } from "@/features/settings/components/settings-section-skeleton";
import { readableMessage } from "@/features/settings/localized-message";
import { useTitleGenerationSettingsStore } from "@/features/settings/title-generation-settings-store";
import { useSettingsSave } from "@/features/settings/use-settings-save";
import { isTitleGenerationConfigured } from "@/lib/ai/title-generation-config";
import type {
    TitleGenerationSettings,
    TitleGenerationSettingsUpdate,
} from "@/services/title-generation-settings";

const SAVE_STATUS_ID = "title-generation-save-status";

function nullableText(value: string | null) {
    return value?.trim() || null;
}

export function TitleGenerationSection({
    scrollRef,
}: {
    scrollRef?: Ref<HTMLDivElement>;
}) {
    const { language } = useLanguage();
    const isZh = language === "zh-CN";
    const {
        settings,
        hasLoaded,
        isLoading,
        isSaving,
        loadError,
        ensureTitleGenerationSettingsLoaded,
        updateTitleGenerationSettings,
    } = useTitleGenerationSettingsStore();
    const [draft, setDraft] = useState<TitleGenerationSettings>(settings);
    const [apiKeyDraft, setApiKeyDraft] = useState("");
    const { saveError, saveState, trackSave } = useSettingsSave();
    const busy = isLoading || isSaving || saveState === "saving";
    const title = isZh ? "AI 重命名服务" : "AI Rename Service";

    useSettingsSectionBusy("title-generation", busy);

    useEffect(() => {
        // A failed save keeps what was typed.
        if (!hasLoaded || saveState === "saving" || saveState === "error") {
            return;
        }
        setDraft(settings);
        setApiKeyDraft("");
    }, [hasLoaded, saveState, settings]);

    const edit = (changes: Partial<TitleGenerationSettings>) =>
        setDraft((current) => ({ ...current, ...changes }));

    const save = () => {
        const updates: TitleGenerationSettingsUpdate = {
            autoGenerateTitle: draft.autoGenerateTitle,
            titleGenerationBaseUrl: nullableText(draft.titleGenerationBaseUrl),
            titleGenerationModel: nullableText(draft.titleGenerationModel),
            titleGenerationPrompt: nullableText(draft.titleGenerationPrompt),
        };
        if (apiKeyDraft.trim()) {
            updates.titleGenerationApiKey = apiKeyDraft.trim();
        }
        trackSave(
            updateTitleGenerationSettings(updates).then(() =>
                setApiKeyDraft(""),
            ),
        );
    };

    if (isLoading && !hasLoaded) {
        return <SettingsSectionSkeleton scrollRef={scrollRef} sections={1} />;
    }

    if (loadError && !hasLoaded) {
        return (
            <SettingsLoadError
                busy={busy}
                message={readableMessage(
                    loadError,
                    {
                        en: "AI rename settings could not be loaded. Try again.",
                        zh: "AI 重命名设置加载失败，请重试。",
                    },
                    isZh,
                )}
                onRetry={() =>
                    void ensureTitleGenerationSettingsLoaded().catch(() => {})
                }
                scrollRef={scrollRef}
                title={title}
            />
        );
    }

    // Reflect the settings store, not the unsaved draft, so typing alone does
    // not hide the notice.
    const serviceConfigured = isTitleGenerationConfigured(settings);

    return (
        <SettingsPane
            ref={scrollRef}
            aria-busy={busy}
            aria-label={title}
            title={title}
        >
            {serviceConfigured ? null : (
                <Banner
                    aria-live="polite"
                    className="mb-3.5"
                    data-state="unavailable"
                    description={
                        isZh
                            ? "缺少 API key，录音详情里的 AI 重命名将无法生成标题。填好并保存后即可使用。"
                            : "The API key is missing, so AI rename cannot generate titles. Add it and save to enable it."
                    }
                    icon={<AlertCircle />}
                    id="title-generation-service-status"
                    role="status"
                    title={
                        isZh
                            ? "AI 重命名服务当前不可用"
                            : "AI rename is unavailable"
                    }
                    variant="notice"
                />
            )}
            <SettingsSection
                description={
                    isZh
                        ? "这里单独配置本地 AI 重命名服务。它读取已经生成好的逐字稿，不参与上游录音抓取，也不影响 VoScript 的转录队列。"
                        : "Configure the local AI rename service. It reads completed transcripts and does not affect upstream import or VoScript transcription queues."
                }
                headingId="title-generation-service-heading"
                title={isZh ? "标题生成服务" : "Title Generation Service"}
            >
                <FieldRow
                    description={
                        isZh
                            ? "本地逐字稿生成后自动调用 AI rename 服务生成文件名"
                            : "Call the AI rename service after a local transcript is ready."
                    }
                    htmlFor="title-generation-enabled"
                    name={
                        isZh
                            ? "基于逐字稿自动重命名"
                            : "Automatically rename from transcripts"
                    }
                    variant="setting"
                >
                    <Switch
                        id="title-generation-enabled"
                        checked={draft.autoGenerateTitle}
                        disabled={busy}
                        onCheckedChange={(autoGenerateTitle) =>
                            edit({ autoGenerateTitle })
                        }
                    />
                </FieldRow>
                <FieldRow
                    description={
                        isZh
                            ? "只用于文件名生成的 OpenAI 兼容接口"
                            : "OpenAI-compatible endpoint used only for filename generation."
                    }
                    htmlFor="title-generation-base-url"
                    name={isZh ? "重命名服务地址" : "Rename service URL"}
                    variant="setting"
                >
                    <Input
                        className="w-60"
                        id="title-generation-base-url"
                        disabled={busy}
                        placeholder="https://api.openai.com/v1"
                        value={draft.titleGenerationBaseUrl ?? ""}
                        onChange={(event) =>
                            edit({ titleGenerationBaseUrl: event.target.value })
                        }
                    />
                </FieldRow>
                <FieldRow
                    description={
                        isZh
                            ? "OpenAI 兼容的模型 ID"
                            : "OpenAI-compatible model ID"
                    }
                    htmlFor="title-generation-model"
                    name={isZh ? "重命名模型" : "Rename model"}
                    variant="setting"
                >
                    <Input
                        className="w-60"
                        id="title-generation-model"
                        disabled={busy}
                        placeholder="gpt-4.1-mini"
                        value={draft.titleGenerationModel ?? ""}
                        onChange={(event) =>
                            edit({ titleGenerationModel: event.target.value })
                        }
                    />
                </FieldRow>
                <FieldRow
                    description={
                        draft.titleGenerationApiKeySet
                            ? isZh
                                ? "当前账号已存储一把仅用于 AI 重命名的 key。输入新 key 可替换。"
                                : "A key for AI rename is stored. Enter a new key to replace it."
                            : isZh
                              ? "输入一把仅用于 AI 重命名的 key。"
                              : "Enter a key used only for AI rename."
                    }
                    htmlFor="title-generation-api-key"
                    name={
                        isZh ? "重命名服务 API Key" : "Rename service API key"
                    }
                    variant="setting"
                >
                    {draft.titleGenerationApiKeySet ? (
                        <FieldNote role="status">
                            {isZh ? "已存储" : "Stored"}
                        </FieldNote>
                    ) : null}
                    <Input
                        className="w-60"
                        id="title-generation-api-key"
                        type="password"
                        disabled={busy}
                        placeholder={
                            draft.titleGenerationApiKeySet
                                ? isZh
                                    ? "已存储。输入新 key 可替换。"
                                    : "Stored. Enter a new key to replace it."
                                : ""
                        }
                        value={apiKeyDraft}
                        onChange={(event) => setApiKeyDraft(event.target.value)}
                    />
                </FieldRow>
                <SettingsSaveActions
                    disabled={busy}
                    errorLabel={readableMessage(
                        saveError,
                        {
                            en: "Save failed. Your changes are still in the form.",
                            zh: "保存失败，已保留填写内容",
                        },
                        isZh,
                    )}
                    label={isZh ? "标题生成服务操作" : "Title service actions"}
                    onSave={save}
                    saveLabel={isZh ? "保存" : "Save"}
                    state={saveState}
                    statusId={SAVE_STATUS_ID}
                />
            </SettingsSection>
        </SettingsPane>
    );
}
