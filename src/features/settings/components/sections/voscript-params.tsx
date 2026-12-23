import type { ComponentProps } from "react";
import { SettingsSection } from "@/components/business/settings-pane";
import { useLanguage } from "@/components/language-provider";
import { FieldRow } from "@/components/ui/field-row";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { SettingsSaveActions } from "@/features/settings/components/settings-save";
import type { VoScriptParams } from "@/features/settings/use-voscript-params";
import {
    describedBy,
    getSaveErrorLabel,
    getSaveLabel,
} from "@/features/settings/voscript-form";
import type { VoScriptDenoiseModel } from "@/services/voscript-settings";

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

export function VoScriptParamsForm({
    busy,
    runtime,
}: {
    busy: boolean;
    runtime: VoScriptParams;
}) {
    const { language } = useLanguage();
    const isZh = language === "zh-CN";
    const {
        editParams,
        errors,
        isInvalid,
        params,
        saveError,
        saveParams,
        saveState,
    } = runtime;
    const target = isZh ? "转录运行参数" : "transcription runtime parameters";

    return (
        <SettingsSection
            description={
                isZh
                    ? "这些参数会随每个转录任务一起发送给 VoScript。0 通常表示交给服务自行判断。"
                    : "These parameters are sent with each VoScript job. 0 usually lets the service decide."
            }
            headingId="voscript-runtime-parameters-heading"
            title={isZh ? "转录运行参数" : "Transcription Runtime Parameters"}
        >
            <FieldRow
                variant="setting"
                htmlFor="voscript-min-speakers"
                descriptionId="voscript-min-speakers-description"
                description={isZh ? "0 为自动" : "0 means automatic"}
                error={errors.minSpeakers}
                errorId="voscript-min-speakers-error"
                name={isZh ? "最少说话人数" : "Minimum speakers"}
            >
                <ParamInput
                    id="voscript-min-speakers"
                    disabled={busy}
                    error={errors.minSpeakers}
                    min={0}
                    value={params.minSpeakers}
                    onValueChange={(minSpeakers) => editParams({ minSpeakers })}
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
                error={errors.maxSpeakers}
                errorId="voscript-max-speakers-error"
                name={isZh ? "最多说话人数" : "Maximum speakers"}
            >
                <ParamInput
                    id="voscript-max-speakers"
                    disabled={busy}
                    error={errors.maxSpeakers}
                    min={0}
                    value={params.maxSpeakers}
                    onValueChange={(maxSpeakers) => editParams({ maxSpeakers })}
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
                error={errors.noRepeatNgram}
                errorId="voscript-no-repeat-ngram-error"
                name={isZh ? "重复抑制 n-gram" : "No-repeat n-gram"}
            >
                <ParamInput
                    id="voscript-no-repeat-ngram"
                    disabled={busy}
                    error={errors.noRepeatNgram}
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
                error={errors.maxInflightJobs}
                errorId="voscript-max-inflight-jobs-error"
                name={isZh ? "本地调度活跃任务上限" : "Local active job limit"}
            >
                <ParamInput
                    id="voscript-max-inflight-jobs"
                    disabled={busy}
                    error={errors.maxInflightJobs}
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
                errorLabel={getSaveErrorLabel(saveError, isInvalid, isZh)}
                label={isZh ? `${target}操作` : `${target} actions`}
                onSave={saveParams}
                saveLabel={getSaveLabel(saveState, target, isZh)}
                state={saveState}
            />
        </SettingsSection>
    );
}
