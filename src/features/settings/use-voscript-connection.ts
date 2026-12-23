"use client";

import { useState } from "react";
import { useLanguage } from "@/components/language-provider";
import { useSettingsSave } from "@/features/settings/use-settings-save";
import { localizeVoScriptMessage } from "@/features/settings/voscript-messages";
import { PUBLIC_VOICEPRINT_AUTH_ERROR } from "@/lib/voice-transcribe/public-errors";
import type {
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

export const VOSCRIPT_API_KEY_KEEP = "__keep_voscript_key__";
export const VOSCRIPT_API_KEY_CLEAR = "__clear_voscript_key__";

/** Address and key of the service: the draft, its test and its save. */
export function useVoScriptConnection(
    settings: VoScriptSettings,
    updateVoScriptSettings: (updates: VoScriptSettingsUpdate) => Promise<void>,
) {
    const { language } = useLanguage();
    const isZh = language === "zh-CN";
    const [connectionDraft, setConnectionDraft] = useState<ConnectionDraft>({});
    const [connectionTest, setConnectionTest] = useState<ConnectionTest>({
        status: "idle",
    });
    const [baseUrlError, setBaseUrlError] = useState<string>();
    /** Changes once a connection is stored. */
    const [revision, setRevision] = useState(0);
    const { clearSaveError, rejectSave, saveError, saveState, trackSave } =
        useSettingsSave();

    const baseUrl =
        connectionDraft.baseUrl ?? settings.privateTranscriptionBaseUrl ?? "";
    const apiKey = connectionDraft.apiKey ?? "";
    const apiKeyMode = connectionDraft.apiKeyMode ?? VOSCRIPT_API_KEY_KEEP;
    const isClearingApiKey = apiKeyMode === VOSCRIPT_API_KEY_CLEAR;
    const hasStoredApiKey = settings.privateTranscriptionApiKeySet;

    const editConnection = (changes: ConnectionDraft) => {
        setConnectionDraft((current) => ({ ...current, ...changes }));
        setConnectionTest({ status: "idle" });
        setBaseUrlError(undefined);
        clearSaveError();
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
            rejectSave(error);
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

        trackSave(
            updateVoScriptSettings(updates).then(() => {
                setConnectionDraft({});
                setConnectionTest({ status: "idle" });
                setRevision((current) => current + 1);
            }),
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

    return {
        apiKey,
        apiKeyMode,
        baseUrl,
        baseUrlError,
        editConnection,
        hasStoredApiKey,
        isBusy: connectionTest.status === "testing" || saveState === "saving",
        isClearingApiKey,
        /** Without an address and a key no recording can be submitted. */
        isIncomplete: !settings.privateTranscriptionBaseUrl || !hasStoredApiKey,
        revision,
        saveConnection,
        saveError,
        saveState,
        test: connectionTest,
        testConnection,
        testError,
    };
}

export type VoScriptConnection = ReturnType<typeof useVoScriptConnection>;
