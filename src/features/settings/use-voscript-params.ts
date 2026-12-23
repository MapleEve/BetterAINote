"use client";

import { useState } from "react";
import { useLanguage } from "@/components/language-provider";
import { useSettingsSave } from "@/features/settings/use-settings-save";
import type {
    VoScriptDenoiseModel,
    VoScriptSettings,
    VoScriptSettingsUpdate,
} from "@/services/voscript-settings";

/** Unsaved edits; a missing key shows the saved value. */
interface ParamsDraft {
    denoiseModel?: VoScriptDenoiseModel;
    maxInflightJobs?: string;
    maxSpeakers?: string;
    minSpeakers?: string;
    noRepeatNgram?: string;
    snrThreshold?: string;
}

function toInteger(value: string) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? Math.floor(parsed) : 0;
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

/** Options sent with every job: the draft, its validation and its save. */
export function useVoScriptParams(
    settings: VoScriptSettings,
    updateVoScriptSettings: (updates: VoScriptSettingsUpdate) => Promise<void>,
) {
    const { language } = useLanguage();
    const isZh = language === "zh-CN";
    const [paramsDraft, setParamsDraft] = useState<ParamsDraft>({});
    const { clearSaveError, rejectSave, saveError, saveState, trackSave } =
        useSettingsSave();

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
    const errors = getParamErrors(params, isZh);

    const editParams = (changes: ParamsDraft) => {
        setParamsDraft((current) => ({ ...current, ...changes }));
        clearSaveError();
    };

    const saveParams = () => {
        const error = Object.values(errors).find(Boolean);
        if (error) {
            rejectSave(error);
            return;
        }

        trackSave(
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

    return {
        editParams,
        errors,
        isBusy: saveState === "saving",
        isInvalid: Object.values(errors).some(Boolean),
        params,
        saveError,
        saveParams,
        saveState,
    };
}

export type VoScriptParams = ReturnType<typeof useVoScriptParams>;
