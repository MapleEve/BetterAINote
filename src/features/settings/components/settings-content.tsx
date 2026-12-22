"use client";

import { AlertCircle, CheckCircle2, RotateCw, XCircle } from "lucide-react";
import { type Ref, useEffect, useState } from "react";
import { useLanguage } from "@/components/language-provider";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
    Card,
    CardContent,
    CardDescription,
    CardFooter,
    CardHeader,
    CardTitle,
} from "@/components/ui/card";
import {
    Field,
    FieldContent,
    FieldControl,
    FieldDescription,
    FieldGroup,
    FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { useSettingsSectionBusy } from "@/features/settings/components/settings-busy-context";
import { SettingsSectionSkeleton } from "@/features/settings/components/settings-skeletons";
import { useTitleGenerationSettingsStore } from "@/features/settings/title-generation-settings-store";
import type {
    TitleGenerationSettings,
    TitleGenerationSettingsUpdate,
} from "@/services/title-generation-settings";
import type { SettingsSection } from "@/types/settings";
import { DataSourcesSection } from "./sections/data-sources-section";
import { DisplaySection } from "./sections/display-section";
import { MiscSection } from "./sections/misc-section";
import { TranscriptionSection } from "./sections/transcription-section";
import { VoScriptSection } from "./sections/voscript-section";

interface SettingsContentProps {
    activeSection: SettingsSection;
    scrollRef?: Ref<HTMLDivElement>;
}

type SectionSaveState = "idle" | "saving" | "saved" | "error";

const TITLE_API_KEY_KEEP = "__keep_title_generation_key__";
const TITLE_API_KEY_CLEAR = "__clear_title_generation_key__";

function getErrorMessage(error: unknown, defaultMessage: string) {
    return error instanceof Error && error.message.trim()
        ? error.message
        : defaultMessage;
}

function nullableText(value: string) {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
}

function useResettingSaveState() {
    const [saveState, setSaveState] = useState<SectionSaveState>("idle");
    const [saveError, setSaveError] = useState<string | null>(null);

    useEffect(() => {
        if (saveState !== "saved") return;
        const timeout = window.setTimeout(() => setSaveState("idle"), 2200);
        return () => window.clearTimeout(timeout);
    }, [saveState]);

    return { saveError, saveState, setSaveError, setSaveState };
}

function TitleGenerationSettingsPanel({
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
    const [apiKeyMode, setApiKeyMode] = useState(TITLE_API_KEY_KEEP);
    const { saveError, saveState, setSaveError, setSaveState } =
        useResettingSaveState();
    const busy = isLoading || isSaving || saveState === "saving";

    useSettingsSectionBusy("title-generation", busy);

    useEffect(() => {
        if (!hasLoaded || saveState === "saving" || saveState === "error") {
            return;
        }
        setDraft(settings);
        setApiKeyDraft("");
        setApiKeyMode(TITLE_API_KEY_KEEP);
    }, [hasLoaded, saveState, settings]);

    const save = async () => {
        const updates: TitleGenerationSettingsUpdate = {
            autoGenerateTitle: draft.autoGenerateTitle,
            titleGenerationBaseUrl: nullableText(
                draft.titleGenerationBaseUrl ?? "",
            ),
            titleGenerationModel: nullableText(
                draft.titleGenerationModel ?? "",
            ),
            titleGenerationPrompt: nullableText(
                draft.titleGenerationPrompt ?? "",
            ),
        };

        if (apiKeyMode === TITLE_API_KEY_CLEAR) {
            updates.titleGenerationApiKey = null;
        } else if (apiKeyDraft.trim()) {
            updates.titleGenerationApiKey = apiKeyDraft.trim();
        }

        setSaveState("saving");
        setSaveError(null);
        try {
            await updateTitleGenerationSettings(updates);
            setApiKeyDraft("");
            setApiKeyMode(TITLE_API_KEY_KEEP);
            setSaveState("saved");
        } catch (error) {
            setSaveError(
                getErrorMessage(
                    error,
                    "Failed to update title generation settings",
                ),
            );
            setSaveState("error");
        }
    };

    if (isLoading && !hasLoaded) {
        return (
            <SettingsSectionSkeleton fieldsPerCard={2} scrollRef={scrollRef} />
        );
    }

    if (loadError && !hasLoaded) {
        return (
            <section
                ref={scrollRef}
                aria-label={isZh ? "AI 重命名服务" : "AI Rename Service"}
                aria-busy={busy}
                className="min-h-0 overflow-y-auto px-4 py-4 [overscroll-behavior:contain] sm:px-[26px] sm:py-[22px]"
            >
                <Alert variant="destructiveSoft" density="comfortable">
                    <AlertCircle aria-hidden="true" />
                    <AlertTitle>{isZh ? "加载失败" : "Load failed"}</AlertTitle>
                    <AlertDescription>
                        <span>{loadError}</span>
                        <Button
                            type="button"
                            variant="default"
                            size="sm"
                            className="mt-3"
                            onClick={() =>
                                void ensureTitleGenerationSettingsLoaded().catch(
                                    () => {},
                                )
                            }
                        >
                            <RotateCw
                                data-icon="inline-start"
                                aria-hidden="true"
                            />
                            {isZh ? "重试" : "Retry"}
                        </Button>
                    </AlertDescription>
                </Alert>
            </section>
        );
    }

    // Reflect the settings store, not the unsaved draft, so typing alone does
    // not hide the notice.
    const serviceConfigured = Boolean(
        settings.titleGenerationApiKeySet &&
            settings.titleGenerationModel?.trim(),
    );
    const saveButtonLabel =
        saveState === "saving"
            ? isZh
                ? "保存中"
                : "Saving"
            : saveState === "saved"
              ? isZh
                  ? "已保存"
                  : "Saved"
              : isZh
                ? "保存"
                : "Save";

    return (
        <section
            ref={scrollRef}
            aria-label={isZh ? "AI 重命名服务" : "AI Rename Service"}
            aria-busy={busy}
            className="min-h-0 overflow-y-auto px-4 py-4 [overscroll-behavior:contain] sm:px-[26px] sm:py-[22px]"
        >
            <h3 className="mb-[18px] text-lg font-semibold text-foreground">
                {isZh ? "AI 重命名服务" : "AI Rename Service"}
            </h3>
            {serviceConfigured ? null : (
                <Alert
                    id="title-generation-service-status"
                    variant="default"
                    density="comfortable"
                    role="status"
                    aria-live="polite"
                    className="mb-4"
                    data-state="unavailable"
                >
                    <AlertCircle aria-hidden="true" />
                    <AlertTitle>
                        {isZh
                            ? "AI 重命名服务当前不可用"
                            : "AI rename is unavailable"}
                    </AlertTitle>
                    <AlertDescription>
                        {isZh
                            ? "重命名模型或 API key 缺失，录音详情里的 AI 重命名将无法生成标题。填好下面字段并保存后即可使用。"
                            : "The rename model or API key is missing, so AI rename cannot generate titles. Fill in these fields and save to enable it."}
                    </AlertDescription>
                </Alert>
            )}
            <section
                aria-labelledby="title-generation-service-heading"
                className="mb-[22px]"
            >
                <Card className="gap-0 py-0">
                    <CardHeader className="gap-1.5 border-b py-4">
                        <CardTitle>
                            <h4 id="title-generation-service-heading">
                                {isZh
                                    ? "标题生成服务"
                                    : "Title Generation Service"}
                            </h4>
                        </CardTitle>
                        <CardDescription>
                            {isZh
                                ? "这里单独配置本地 AI 重命名服务。它读取已经生成好的逐字稿，不参与上游录音抓取，也不影响 VoScript 的转录队列。"
                                : "Configure the local AI rename service. It reads completed transcripts and does not affect upstream import or VoScript transcription queues."}
                        </CardDescription>
                    </CardHeader>
                    <CardContent>
                        <FieldGroup className="gap-0">
                            <Field
                                orientation="responsive"
                                className="border-b border-border py-3 last:border-b-0 @md/field-group:gap-4"
                            >
                                <FieldContent className="min-w-0 gap-1">
                                    <FieldLabel htmlFor="title-generation-enabled">
                                        {isZh
                                            ? "基于逐字稿自动重命名"
                                            : "Automatically rename from transcripts"}
                                    </FieldLabel>
                                    <FieldDescription>
                                        {isZh
                                            ? "本地逐字稿生成后自动调用 AI rename 服务生成文件名"
                                            : "Call the AI rename service after a local transcript is ready."}
                                    </FieldDescription>
                                </FieldContent>
                                <FieldControl className="min-w-0 flex-wrap justify-end">
                                    <Switch
                                        id="title-generation-enabled"
                                        aria-label={
                                            isZh
                                                ? "基于逐字稿自动重命名"
                                                : "Automatically rename from transcripts"
                                        }
                                        checked={draft.autoGenerateTitle}
                                        disabled={busy}
                                        onCheckedChange={(checked) =>
                                            setDraft((current) => ({
                                                ...current,
                                                autoGenerateTitle: checked,
                                            }))
                                        }
                                    />
                                </FieldControl>
                            </Field>
                            <Field
                                orientation="responsive"
                                className="border-b border-border py-3 last:border-b-0 @md/field-group:gap-4"
                            >
                                <FieldContent className="min-w-0 gap-1">
                                    <FieldLabel htmlFor="title-generation-base-url">
                                        {isZh
                                            ? "重命名服务地址"
                                            : "Rename service URL"}
                                    </FieldLabel>
                                    <FieldDescription>
                                        {isZh
                                            ? "只用于文件名生成的 OpenAI 兼容接口"
                                            : "OpenAI-compatible endpoint used only for filename generation."}
                                    </FieldDescription>
                                </FieldContent>
                                <FieldControl className="min-w-0 flex-wrap justify-end">
                                    <Input
                                        className="min-w-60 max-w-full font-mono"
                                        id="title-generation-base-url"
                                        aria-label={
                                            isZh
                                                ? "重命名服务地址"
                                                : "Rename service URL"
                                        }
                                        value={
                                            draft.titleGenerationBaseUrl ?? ""
                                        }
                                        disabled={busy}
                                        placeholder="https://api.openai.com/v1"
                                        onChange={(event) =>
                                            setDraft((current) => ({
                                                ...current,
                                                titleGenerationBaseUrl:
                                                    event.target.value,
                                            }))
                                        }
                                    />
                                </FieldControl>
                            </Field>
                            <Field
                                orientation="responsive"
                                className="border-b border-border py-3 last:border-b-0 @md/field-group:gap-4"
                            >
                                <FieldContent className="min-w-0 gap-1">
                                    <FieldLabel htmlFor="title-generation-model">
                                        {isZh ? "重命名模型" : "Rename model"}
                                    </FieldLabel>
                                    <FieldDescription>
                                        {isZh
                                            ? "OpenAI 兼容的模型 ID"
                                            : "OpenAI-compatible model ID"}
                                    </FieldDescription>
                                </FieldContent>
                                <FieldControl className="min-w-0 flex-wrap justify-end">
                                    <Input
                                        className="min-w-60 max-w-full font-mono"
                                        id="title-generation-model"
                                        aria-label={
                                            isZh ? "重命名模型" : "Rename model"
                                        }
                                        value={draft.titleGenerationModel ?? ""}
                                        disabled={busy}
                                        placeholder="gpt-4.1-mini"
                                        onChange={(event) =>
                                            setDraft((current) => ({
                                                ...current,
                                                titleGenerationModel:
                                                    event.target.value,
                                            }))
                                        }
                                    />
                                </FieldControl>
                            </Field>
                            <Field
                                orientation="responsive"
                                className="border-b border-border py-3 last:border-b-0 @md/field-group:gap-4"
                            >
                                <FieldContent className="min-w-0 gap-1">
                                    <FieldLabel htmlFor="title-generation-api-key">
                                        {isZh
                                            ? "重命名服务 API Key"
                                            : "Rename service API key"}
                                    </FieldLabel>
                                    <FieldDescription>
                                        {draft.titleGenerationApiKeySet
                                            ? isZh
                                                ? "当前账号已存储一把仅用于 AI 重命名的 key。输入新 key 可替换。"
                                                : "A key for AI rename is stored. Enter a new key to replace it."
                                            : isZh
                                              ? "输入一把仅用于 AI 重命名的 key。"
                                              : "Enter a key used only for AI rename."}
                                    </FieldDescription>
                                </FieldContent>
                                <FieldControl className="min-w-0 flex-wrap justify-end">
                                    {draft.titleGenerationApiKeySet ? (
                                        <Badge
                                            variant="secondary"
                                            role="status"
                                        >
                                            <CheckCircle2
                                                aria-hidden="true"
                                                data-icon="inline-start"
                                            />
                                            {isZh ? "已存储" : "Stored"}
                                        </Badge>
                                    ) : null}
                                    <Input
                                        className="min-w-60 max-w-full font-mono"
                                        id="title-generation-api-key"
                                        aria-label={
                                            isZh
                                                ? "重命名服务 API Key"
                                                : "Rename service API key"
                                        }
                                        type="password"
                                        value={apiKeyDraft}
                                        disabled={busy}
                                        placeholder={
                                            draft.titleGenerationApiKeySet
                                                ? isZh
                                                    ? "已存储。输入新 key 可替换。"
                                                    : "Stored. Enter a new key to replace it."
                                                : ""
                                        }
                                        onChange={(event) =>
                                            setApiKeyDraft(event.target.value)
                                        }
                                    />
                                </FieldControl>
                            </Field>
                        </FieldGroup>
                    </CardContent>
                    <CardFooter className="flex-row-reverse gap-2 border-t py-4">
                        <Badge
                            id="title-generation-save-status"
                            variant={
                                saveState === "error"
                                    ? "destructive"
                                    : saveState === "idle"
                                      ? "secondary"
                                      : "default"
                            }
                            className="gap-1.5"
                            hidden={saveState === "idle"}
                            role={
                                saveState === "idle"
                                    ? undefined
                                    : saveState === "error"
                                      ? "alert"
                                      : "status"
                            }
                            aria-live={
                                saveState === "idle"
                                    ? undefined
                                    : saveState === "error"
                                      ? "assertive"
                                      : "polite"
                            }
                            aria-atomic={
                                saveState === "idle" ? undefined : "true"
                            }
                        >
                            {saveState === "saving" ? (
                                <Spinner size="2xs" aria-hidden="true" />
                            ) : saveState === "saved" ? (
                                <CheckCircle2 aria-hidden="true" />
                            ) : saveState === "error" ? (
                                <XCircle aria-hidden="true" />
                            ) : null}
                            {saveState === "error"
                                ? (saveError ??
                                  (isZh ? "保存失败" : "Save failed"))
                                : saveButtonLabel}
                        </Badge>
                        <Button
                            type="button"
                            variant="default"
                            size="sm"
                            disabled={busy}
                            aria-busy={saveState === "saving"}
                            aria-describedby={
                                saveState === "idle"
                                    ? undefined
                                    : "title-generation-save-status"
                            }
                            aria-label={saveButtonLabel}
                            onClick={() => void save()}
                        >
                            {saveState === "saving" ? (
                                <Spinner
                                    data-icon="inline-start"
                                    aria-hidden="true"
                                />
                            ) : null}
                            {saveButtonLabel}
                        </Button>
                    </CardFooter>
                </Card>
            </section>
        </section>
    );
}

export function SettingsContent({
    activeSection,
    scrollRef,
}: SettingsContentProps) {
    switch (activeSection) {
        case "transcription":
            return <TranscriptionSection scrollRef={scrollRef} />;
        case "title-generation":
            return <TitleGenerationSettingsPanel scrollRef={scrollRef} />;
        case "voscript":
            return <VoScriptSection scrollRef={scrollRef} />;
        case "data-sources":
            return <DataSourcesSection scrollRef={scrollRef} />;
        case "appearance":
            return <DisplaySection scrollRef={scrollRef} />;
        case "misc":
            return <MiscSection scrollRef={scrollRef} />;
        default:
            return null;
    }
}
