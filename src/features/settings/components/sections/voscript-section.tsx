"use client";

import { AlertCircle } from "lucide-react";
import { type ComponentProps, type Ref, useState } from "react";
import { SettingsButton } from "@/components/business/settings-actions";
import {
    SettingsPane,
    SettingsSection,
} from "@/components/business/settings-pane";
import { useLanguage } from "@/components/language-provider";
import { Banner } from "@/components/ui/banner";
import { FieldNote, FieldRow } from "@/components/ui/field-row";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { SpeakerProfilesPanel } from "@/features/settings/components/sections/speaker-profiles-panel";
import { useSettingsSectionBusy } from "@/features/settings/components/settings-busy-context";
import { SettingsLoadError } from "@/features/settings/components/settings-load-error";
import { SettingsSaveActions } from "@/features/settings/components/settings-save";
import { SettingsSectionSkeleton } from "@/features/settings/components/settings-section-skeleton";
import { useSettingsSave } from "@/features/settings/use-settings-save";
import { localizeVoScriptMessage } from "@/features/settings/voscript-messages";
import { useVoScriptSettingsStore } from "@/features/settings/voscript-settings-store";
import { PUBLIC_VOICEPRINT_AUTH_ERROR } from "@/lib/voice-transcribe/public-errors";
import type {
    VoScriptDenoiseModel,
    VoScriptSettings,
    VoScriptSettingsUpdate,
} from "@/services/voscript-settings";
import { testVoScriptConnection } from "@/services/voscript-settings";

type ConnectionTest =
    | { status: "idle" }
    | { status: "testing" }
    | { status: "success"; voiceprintCount: number }
    | { message: string; status: "error" };

/** Unsaved edits; a missing key shows the saved value. */
interface ConnectionDraft {
    apiKey?: string;
    apiKeyMode?: string;
    baseUrl?: string;
}

interface ParamsDraft {
    denoiseModel?: VoScriptDenoiseModel;
    maxInflightJobs?: string;
    maxSpeakers?: string;
    minSpeakers?: string;
    noRepeatNgram?: string;
    snrThreshold?: string;
}

const VOSCRIPT_API_KEY_KEEP = "__keep_voscript_key__";
const VOSCRIPT_API_KEY_CLEAR = "__clear_voscript_key__";

function toInteger(value: string) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? Math.floor(parsed) : 0;
}

function describedBy(...ids: Array<string | false | undefined>) {
    return ids.filter(Boolean).join(" ") || undefined;
}

function getSaveLabel(state: string, target: string, isZh: boolean) {
    if (state === "saving") {
        return isZh ? `${target}保存中` : `Saving ${target}`;
    }
    if (state === "saved") {
        return isZh ? `${target}已保存` : `${target} saved`;
    }
    return isZh ? `保存${target}` : `Save ${target}`;
}

function getParamErrors(
    values: {
        maxInflightJobs: string;
        maxSpeakers: string;
        minSpeakers: string;
        noRepeatNgram: string;
    },
    isZh: boolean,
) {
    const minSpeakers = Number(values.minSpeakers);
    const maxSpeakers = Number(values.maxSpeakers);
    const noRepeatNgram = Number(values.noRepeatNgram);
    const negative = isZh ? "不能为负数" : "Cannot be negative";

    return {
        minSpeakers: minSpeakers < 0 ? negative : undefined,
        maxSpeakers:
            maxSpeakers < 0
                ? negative
                : maxSpeakers > 0 && maxSpeakers < minSpeakers
                  ? isZh
                      ? "最多说话人数必须 ≥ 最少说话人数"
                      : "Maximum speakers must be ≥ minimum speakers"
                  : undefined,
        noRepeatNgram:
            noRepeatNgram < 0 || (noRepeatNgram > 0 && noRepeatNgram < 3)
                ? isZh
                    ? "只支持 0 或 ≥ 3"
                    : "Only 0 or ≥ 3 is supported"
                : undefined,
        maxInflightJobs:
            Number(values.maxInflightJobs) < 0 ? negative : undefined,
    };
}

function ParamInput({
    error,
    id,
    onValueChange,
    ...props
}: ComponentProps<typeof Input> & {
    error?: string;
    id: string;
    onValueChange: (value: string) => void;
}) {
    return (
        <Input
            id={id}
            type="number"
            className="w-[187px]"
            aria-describedby={describedBy(
                `${id}-description`,
                error && `${id}-error`,
            )}
            aria-invalid={Boolean(error)}
            onChange={(event) => onValueChange(event.target.value)}
            {...props}
        />
    );
}

function UnavailableBanner({
    isZh,
    testError,
}: {
    isZh: boolean;
    testError: string | null;
}) {
    return (
        <Banner
            id="voscript-connection-status"
            aria-live={testError ? "assertive" : "polite"}
            className="mb-3.5"
            description={
                testError ??
                (isZh
                    ? "服务地址或 API key 缺失，列表中将无法触发新转写。填好下面字段并保存后会自动重试。"
                    : "The service URL or API key is missing. New transcription jobs cannot start until you fill these fields and save.")
            }
            icon={<AlertCircle />}
            role={testError ? "alert" : "status"}
            title={isZh ? "VoScript 当前不可用" : "VoScript is unavailable"}
            tone={testError ? "err" : "neutral"}
            variant="notice"
        />
    );
}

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
    const { language } = useLanguage();
    const isZh = language === "zh-CN";
    const [connectionDraft, setConnectionDraft] = useState<ConnectionDraft>({});
    const [paramsDraft, setParamsDraft] = useState<ParamsDraft>({});
    const [connectionTest, setConnectionTest] = useState<ConnectionTest>({
        status: "idle",
    });
    const [baseUrlError, setBaseUrlError] = useState<string>();
    const [connectionRevision, setConnectionRevision] = useState(0);
    const connectionSave = useSettingsSave();
    const paramsSave = useSettingsSave();
    const isTesting = connectionTest.status === "testing";
    const busy =
        busyLoading ||
        isTesting ||
        connectionSave.saveState === "saving" ||
        paramsSave.saveState === "saving";

    useSettingsSectionBusy("voscript", busy);

    const baseUrl =
        connectionDraft.baseUrl ?? settings.privateTranscriptionBaseUrl ?? "";
    const apiKey = connectionDraft.apiKey ?? "";
    const apiKeyMode = connectionDraft.apiKeyMode ?? VOSCRIPT_API_KEY_KEEP;
    const isClearingApiKey = apiKeyMode === VOSCRIPT_API_KEY_CLEAR;
    const hasStoredApiKey = settings.privateTranscriptionApiKeySet;

    const params = {
        denoiseModel:
            paramsDraft.denoiseModel ??
            settings.privateTranscriptionDenoiseModel,
        maxInflightJobs:
            paramsDraft.maxInflightJobs ??
            String(settings.privateTranscriptionMaxInflightJobs),
        maxSpeakers:
            paramsDraft.maxSpeakers ??
            String(settings.privateTranscriptionMaxSpeakers),
        minSpeakers:
            paramsDraft.minSpeakers ??
            String(settings.privateTranscriptionMinSpeakers),
        noRepeatNgram:
            paramsDraft.noRepeatNgram ??
            String(settings.privateTranscriptionNoRepeatNgramSize),
        snrThreshold:
            paramsDraft.snrThreshold ??
            String(settings.privateTranscriptionSnrThreshold ?? ""),
    };
    const paramErrors = getParamErrors(params, isZh);

    const editConnection = (changes: ConnectionDraft) => {
        setConnectionDraft((current) => ({ ...current, ...changes }));
        setConnectionTest({ status: "idle" });
        setBaseUrlError(undefined);
        connectionSave.clearSaveError();
    };
    const editParams = (changes: ParamsDraft) => {
        setParamsDraft((current) => ({ ...current, ...changes }));
        paramsSave.clearSaveError();
    };

    const getBaseUrlError = (required: boolean) => {
        const value = baseUrl.trim();
        if (!value) {
            if (!required) return undefined;
            return isZh
                ? "请填入 VoScript 服务地址"
                : "Enter the VoScript service URL";
        }
        if (!/^https?:\/\//i.test(value)) {
            return isZh ? "需要 http(s):// 开头" : "Must start with http(s)://";
        }
        return undefined;
    };

    const saveConnection = () => {
        // An empty URL is only meaningful when it removes something stored.
        const error = getBaseUrlError(
            !settings.privateTranscriptionBaseUrl && !isClearingApiKey,
        );
        setBaseUrlError(error);
        if (error) {
            connectionSave.rejectSave(error);
            return;
        }

        const updates: VoScriptSettingsUpdate = {
            privateTranscriptionBaseUrl: baseUrl.trim() || null,
        };
        if (isClearingApiKey) {
            updates.privateTranscriptionApiKey = null;
        } else if (apiKey.trim()) {
            updates.privateTranscriptionApiKey = apiKey.trim();
        }

        connectionSave.trackSave(
            updateVoScriptSettings(updates).then(() => {
                setConnectionDraft({});
                setConnectionTest({ status: "idle" });
                setConnectionRevision((current) => current + 1);
            }),
        );
    };

    const saveParams = () => {
        const error = Object.values(paramErrors).find(Boolean);
        if (error) {
            paramsSave.rejectSave(error);
            return;
        }

        paramsSave.trackSave(
            updateVoScriptSettings({
                privateTranscriptionMinSpeakers: Math.min(
                    toInteger(params.minSpeakers),
                    99,
                ),
                privateTranscriptionMaxSpeakers: Math.min(
                    toInteger(params.maxSpeakers),
                    99,
                ),
                privateTranscriptionDenoiseModel: params.denoiseModel,
                privateTranscriptionSnrThreshold: params.snrThreshold.trim()
                    ? Number(params.snrThreshold)
                    : null,
                privateTranscriptionNoRepeatNgramSize: Math.min(
                    toInteger(params.noRepeatNgram),
                    20,
                ),
                // Blank means the default of one job; only a typed 0 is unlimited.
                privateTranscriptionMaxInflightJobs:
                    params.maxInflightJobs.trim()
                        ? Math.min(toInteger(params.maxInflightJobs), 20)
                        : 1,
            }).then(() => setParamsDraft({})),
        );
    };

    const testConnection = async () => {
        const error = getBaseUrlError(true);
        setBaseUrlError(error);
        if (error) {
            setConnectionTest({ status: "idle" });
            return;
        }

        setConnectionTest({ status: "testing" });
        try {
            const result = await testVoScriptConnection({
                privateTranscriptionBaseUrl: baseUrl.trim(),
                privateTranscriptionApiKey: isClearingApiKey
                    ? null
                    : apiKey.trim() || null,
            });
            setConnectionTest(
                result.available && result.success
                    ? {
                          status: "success",
                          voiceprintCount: result.voiceprintCount,
                      }
                    : {
                          message: "Failed to test VoScript connection",
                          status: "error",
                      },
            );
        } catch (testError) {
            setConnectionTest({
                message:
                    testError instanceof Error && testError.message.trim()
                        ? testError.message
                        : "Failed to test VoScript connection",
                status: "error",
            });
        }
    };

    const testedWithoutKey =
        hasStoredApiKey &&
        !isClearingApiKey &&
        !apiKey.trim() &&
        baseUrl.trim() !== settings.privateTranscriptionBaseUrl;
    const testError =
        connectionTest.status !== "error"
            ? null
            : // The stored key is never sent to an address it was not saved for.
              testedWithoutKey &&
                connectionTest.message === PUBLIC_VOICEPRINT_AUTH_ERROR
              ? isZh
                  ? "测试新地址时不会带上已存储的 key。请输入 API key 再测试，或保存后再测试。"
                  : "The stored key is not sent to a new address. Enter the API key to test it, or save first."
              : localizeVoScriptMessage(connectionTest.message, isZh);
    const showBanner =
        testError !== null ||
        !settings.privateTranscriptionBaseUrl ||
        !hasStoredApiKey;
    const bannerId = showBanner ? "voscript-connection-status" : undefined;
    const testLabel = isTesting
        ? isZh
            ? "正在测试 VoScript 连接"
            : "Testing VoScript connection"
        : connectionTest.status === "success"
          ? isZh
              ? "VoScript 连接正常"
              : "VoScript connection ready"
          : isZh
            ? "测试 VoScript 连接"
            : "Test VoScript connection";
    const connectionTarget = isZh ? "服务连接" : "service connection";
    const paramsTarget = isZh
        ? "转录运行参数"
        : "transcription runtime parameters";
    // The field itself says what is wrong.
    const notSavedLabel = isZh ? "还没有保存" : "Not saved yet";
    const getSaveErrorLabel = (error: string | null) =>
        localizeVoScriptMessage(
            error ?? "Failed to update VoScript settings",
            isZh,
        );

    return (
        <SettingsPane
            ref={scrollRef}
            aria-busy={busy}
            aria-label={title}
            title={title}
        >
            {showBanner ? (
                <UnavailableBanner isZh={isZh} testError={testError} />
            ) : null}
            <SettingsSection
                description={
                    isZh
                        ? "BetterAINote 会把录音提交到这里，并自动跟进处理进度。"
                        : "BetterAINote submits recordings here and follows processing progress automatically."
                }
                headingId="voscript-service-connection-heading"
                title={isZh ? "服务连接" : "Service Connection"}
            >
                <FieldRow
                    variant="setting"
                    htmlFor="voscript-base-url"
                    descriptionId="voscript-base-url-description"
                    description={
                        isZh
                            ? "私有部署的 VoScript 实例 URL"
                            : "Privately deployed VoScript instance URL"
                    }
                    error={baseUrlError}
                    errorId="voscript-base-url-error"
                    name={isZh ? "VoScript 服务地址" : "VoScript service URL"}
                >
                    <Input
                        id="voscript-base-url"
                        type="url"
                        className="w-60"
                        aria-describedby={describedBy(
                            "voscript-base-url-description",
                            baseUrlError && "voscript-base-url-error",
                            bannerId,
                        )}
                        aria-invalid={Boolean(baseUrlError)}
                        disabled={busy}
                        placeholder="https://voscript.example.com"
                        value={baseUrl}
                        onChange={(event) =>
                            editConnection({ baseUrl: event.target.value })
                        }
                    />
                </FieldRow>
                <FieldRow
                    variant="setting"
                    htmlFor="voscript-api-key"
                    descriptionId="voscript-api-key-description"
                    description={
                        hasStoredApiKey
                            ? isZh
                                ? "当前账号已保存一把 VoScript key。输入新 key 可替换。"
                                : "A VoScript key is stored. Enter a new key to replace it."
                            : isZh
                              ? "输入私有 VoScript 服务的 API key。"
                              : "Enter the API key for the private VoScript service."
                    }
                    name={isZh ? "VoScript API Key" : "VoScript API key"}
                >
                    {hasStoredApiKey ? (
                        <FieldNote id="voscript-api-key-status" role="status">
                            {isZh ? "已存储" : "Stored"}
                        </FieldNote>
                    ) : null}
                    <Input
                        id="voscript-api-key"
                        type="password"
                        autoComplete="new-password"
                        className="w-60"
                        aria-describedby={describedBy(
                            "voscript-api-key-description",
                            hasStoredApiKey && "voscript-api-key-status",
                        )}
                        disabled={busy || isClearingApiKey}
                        placeholder={
                            hasStoredApiKey
                                ? isZh
                                    ? "已存储。输入新 key 可替换。"
                                    : "Stored. Enter a new key to replace it."
                                : ""
                        }
                        value={apiKey}
                        onChange={(event) =>
                            editConnection({ apiKey: event.target.value })
                        }
                    />
                </FieldRow>
                {hasStoredApiKey ? (
                    <FieldRow
                        variant="setting"
                        htmlFor="voscript-api-key-mode"
                        descriptionId="voscript-api-key-mode-description"
                        description={
                            isZh
                                ? "需要移除已保存密钥时选择清除。"
                                : "Choose clear only when removing the saved key."
                        }
                        name={isZh ? "密钥操作" : "Key action"}
                    >
                        <Select
                            id="voscript-api-key-mode"
                            aria-label={isZh ? "密钥操作" : "Key action"}
                            aria-describedby="voscript-api-key-mode-description"
                            className="w-auto"
                            disabled={busy}
                            onValueChange={(mode) =>
                                editConnection({ apiKeyMode: mode })
                            }
                            options={[
                                {
                                    label: isZh
                                        ? "保留或替换"
                                        : "Keep or replace",
                                    value: VOSCRIPT_API_KEY_KEEP,
                                },
                                {
                                    label: isZh
                                        ? "清除已保存密钥"
                                        : "Clear saved key",
                                    value: VOSCRIPT_API_KEY_CLEAR,
                                },
                            ]}
                            value={apiKeyMode}
                        />
                    </FieldRow>
                ) : null}
                <SettingsSaveActions
                    disabled={busy}
                    errorLabel={
                        baseUrlError
                            ? notSavedLabel
                            : getSaveErrorLabel(connectionSave.saveError)
                    }
                    label={
                        isZh
                            ? `${connectionTarget}操作`
                            : `${connectionTarget} actions`
                    }
                    onSave={saveConnection}
                    saveLabel={getSaveLabel(
                        connectionSave.saveState,
                        connectionTarget,
                        isZh,
                    )}
                    state={connectionSave.saveState}
                >
                    <SettingsButton
                        busy={isTesting}
                        aria-describedby={bannerId}
                        aria-label={testLabel}
                        disabled={busy}
                        onClick={() => void testConnection()}
                    >
                        {isTesting
                            ? isZh
                                ? "正在测试…"
                                : "Testing…"
                            : connectionTest.status === "success"
                              ? isZh
                                  ? "连接正常"
                                  : "Ready"
                              : isZh
                                ? "测试连接"
                                : "Test connection"}
                    </SettingsButton>
                    <output className="sr-only">
                        {connectionTest.status === "success"
                            ? isZh
                                ? `连接正常 · ${connectionTest.voiceprintCount} 个声纹`
                                : `Connection ready · ${connectionTest.voiceprintCount} voiceprints`
                            : ""}
                    </output>
                </SettingsSaveActions>
            </SettingsSection>
            <SettingsSection
                description={
                    isZh
                        ? "这些参数会随每个转录任务一起发送给 VoScript。0 通常表示交给服务自行判断。"
                        : "These parameters are sent with each VoScript job. 0 usually lets the service decide."
                }
                headingId="voscript-runtime-parameters-heading"
                title={
                    isZh ? "转录运行参数" : "Transcription Runtime Parameters"
                }
            >
                <FieldRow
                    variant="setting"
                    htmlFor="voscript-min-speakers"
                    descriptionId="voscript-min-speakers-description"
                    description={isZh ? "0 为自动" : "0 means automatic"}
                    error={paramErrors.minSpeakers}
                    errorId="voscript-min-speakers-error"
                    name={isZh ? "最少说话人数" : "Minimum speakers"}
                >
                    <ParamInput
                        id="voscript-min-speakers"
                        disabled={busy}
                        error={paramErrors.minSpeakers}
                        min={0}
                        value={params.minSpeakers}
                        onValueChange={(minSpeakers) =>
                            editParams({ minSpeakers })
                        }
                    />
                </FieldRow>
                <FieldRow
                    variant="setting"
                    htmlFor="voscript-max-speakers"
                    descriptionId="voscript-max-speakers-description"
                    description={
                        isZh
                            ? "0 为自动 · 必须 ≥ 最少说话人数"
                            : "0 means automatic · must be ≥ minimum speakers"
                    }
                    error={paramErrors.maxSpeakers}
                    errorId="voscript-max-speakers-error"
                    name={isZh ? "最多说话人数" : "Maximum speakers"}
                >
                    <ParamInput
                        id="voscript-max-speakers"
                        disabled={busy}
                        error={paramErrors.maxSpeakers}
                        min={0}
                        value={params.maxSpeakers}
                        onValueChange={(maxSpeakers) =>
                            editParams({ maxSpeakers })
                        }
                    />
                </FieldRow>
                <FieldRow
                    variant="setting"
                    htmlFor="voscript-denoise-model"
                    descriptionId="voscript-denoise-model-description"
                    description={
                        isZh
                            ? "提交前对音频应用的降噪策略"
                            : "Denoise strategy applied before submission"
                    }
                    name={isZh ? "降噪模型" : "Denoise model"}
                >
                    <Select
                        id="voscript-denoise-model"
                        aria-label={isZh ? "降噪模型" : "Denoise model"}
                        aria-describedby="voscript-denoise-model-description"
                        className="w-[140px]"
                        disabled={busy}
                        onValueChange={(value) =>
                            editParams({
                                denoiseModel: value as VoScriptDenoiseModel,
                            })
                        }
                        options={[
                            {
                                label: isZh ? "不降噪" : "No denoising",
                                value: "none",
                            },
                            { label: "DeepFilterNet", value: "deepfilternet" },
                            { label: "noisereduce", value: "noisereduce" },
                        ]}
                        value={params.denoiseModel}
                    />
                </FieldRow>
                <FieldRow
                    variant="setting"
                    htmlFor="voscript-snr-threshold"
                    descriptionId="voscript-snr-threshold-description"
                    description={
                        isZh
                            ? "留空使用服务默认"
                            : "Leave blank to use the service default"
                    }
                    name={isZh ? "SNR 阈值" : "SNR threshold"}
                >
                    <ParamInput
                        id="voscript-snr-threshold"
                        disabled={busy}
                        placeholder={isZh ? "例如 10" : "e.g. 10"}
                        step="any"
                        value={params.snrThreshold}
                        onValueChange={(snrThreshold) =>
                            editParams({ snrThreshold })
                        }
                    />
                </FieldRow>
                <FieldRow
                    variant="setting"
                    htmlFor="voscript-no-repeat-ngram"
                    descriptionId="voscript-no-repeat-ngram-description"
                    description={
                        isZh
                            ? "0 表示关闭；只有 3 及以上的值才会发送给服务"
                            : "0 disables suppression; only values 3 and above are sent to the service."
                    }
                    error={paramErrors.noRepeatNgram}
                    errorId="voscript-no-repeat-ngram-error"
                    name={isZh ? "重复抑制 n-gram" : "No-repeat n-gram"}
                >
                    <ParamInput
                        id="voscript-no-repeat-ngram"
                        disabled={busy}
                        error={paramErrors.noRepeatNgram}
                        min={0}
                        placeholder={isZh ? "0 或 ≥ 3" : "0 or ≥ 3"}
                        value={params.noRepeatNgram}
                        onValueChange={(noRepeatNgram) =>
                            editParams({ noRepeatNgram })
                        }
                    />
                </FieldRow>
                <FieldRow
                    variant="setting"
                    htmlFor="voscript-max-inflight-jobs"
                    descriptionId="voscript-max-inflight-jobs-description"
                    description={
                        isZh
                            ? "只控制 BetterAINote 同时处理多少个 VoScript 任务，不会改动 VoScript 服务器本身。0 为不限制"
                            : "Only controls how many VoScript jobs BetterAINote handles concurrently. 0 means unlimited."
                    }
                    error={paramErrors.maxInflightJobs}
                    errorId="voscript-max-inflight-jobs-error"
                    name={
                        isZh ? "本地调度活跃任务上限" : "Local active job limit"
                    }
                >
                    <ParamInput
                        id="voscript-max-inflight-jobs"
                        disabled={busy}
                        error={paramErrors.maxInflightJobs}
                        min={0}
                        placeholder={isZh ? "默认 1" : "Default 1"}
                        value={params.maxInflightJobs}
                        onValueChange={(maxInflightJobs) =>
                            editParams({ maxInflightJobs })
                        }
                    />
                </FieldRow>
                <SettingsSaveActions
                    disabled={busy}
                    errorLabel={
                        Object.values(paramErrors).some(Boolean)
                            ? notSavedLabel
                            : getSaveErrorLabel(paramsSave.saveError)
                    }
                    label={
                        isZh ? `${paramsTarget}操作` : `${paramsTarget} actions`
                    }
                    onSave={saveParams}
                    saveLabel={getSaveLabel(
                        paramsSave.saveState,
                        paramsTarget,
                        isZh,
                    )}
                    state={paramsSave.saveState}
                />
            </SettingsSection>
            <SpeakerProfilesPanel connectionRevision={connectionRevision} />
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
