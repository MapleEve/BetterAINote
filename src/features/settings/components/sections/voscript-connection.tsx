import { AlertCircle } from "lucide-react";
import { SettingsButton } from "@/components/business/settings-actions";
import { SettingsSection } from "@/components/business/settings-pane";
import { useLanguage } from "@/components/language-provider";
import { Banner } from "@/components/ui/banner";
import { FieldNote, FieldRow } from "@/components/ui/field-row";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { SettingsSaveActions } from "@/features/settings/components/settings-save";
import {
    VOSCRIPT_API_KEY_CLEAR,
    VOSCRIPT_API_KEY_KEEP,
    type VoScriptConnection,
} from "@/features/settings/use-voscript-connection";
import {
    describedBy,
    getSaveErrorLabel,
    getSaveLabel,
} from "@/features/settings/voscript-form";

const CONNECTION_STATUS_ID = "voscript-connection-status";

/** Says why jobs cannot start, or what the last test ran into. */
export function VoScriptConnectionStatus({
    testError,
}: {
    testError: string | null;
}) {
    const { language } = useLanguage();
    const isZh = language === "zh-CN";

    return (
        <Banner
            id={CONNECTION_STATUS_ID}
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

export function VoScriptConnectionForm({
    busy,
    connection,
    hasStatus,
}: {
    busy: boolean;
    connection: VoScriptConnection;
    /** `VoScriptConnectionStatus` is on the page and describes the fields. */
    hasStatus: boolean;
}) {
    const { language } = useLanguage();
    const isZh = language === "zh-CN";
    const {
        apiKey,
        apiKeyMode,
        baseUrl,
        baseUrlError,
        editConnection,
        hasStoredApiKey,
        isClearingApiKey,
        saveConnection,
        saveError,
        saveState,
        test,
        testConnection,
    } = connection;
    const isTesting = test.status === "testing";
    const statusId = hasStatus ? CONNECTION_STATUS_ID : undefined;
    const testLabel = isTesting
        ? isZh
            ? "正在测试 VoScript 连接"
            : "Testing VoScript connection"
        : test.status === "success"
          ? isZh
              ? "VoScript 连接正常"
              : "VoScript connection ready"
          : isZh
            ? "测试 VoScript 连接"
            : "Test VoScript connection";
    const target = isZh ? "服务连接" : "service connection";

    return (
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
                        statusId,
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
                                label: isZh ? "保留或替换" : "Keep or replace",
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
                errorLabel={getSaveErrorLabel(
                    saveError,
                    Boolean(baseUrlError),
                    isZh,
                )}
                label={isZh ? `${target}操作` : `${target} actions`}
                onSave={saveConnection}
                saveLabel={getSaveLabel(saveState, target, isZh)}
                state={saveState}
            >
                <SettingsButton
                    busy={isTesting}
                    aria-describedby={statusId}
                    aria-label={testLabel}
                    disabled={busy}
                    onClick={() => void testConnection()}
                >
                    {isTesting
                        ? isZh
                            ? "正在测试…"
                            : "Testing…"
                        : test.status === "success"
                          ? isZh
                              ? "连接正常"
                              : "Ready"
                          : isZh
                            ? "测试连接"
                            : "Test connection"}
                </SettingsButton>
                <output className="sr-only">
                    {test.status === "success"
                        ? isZh
                            ? `连接正常 · ${test.voiceprintCount} 个声纹`
                            : `Connection ready · ${test.voiceprintCount} voiceprints`
                        : ""}
                </output>
            </SettingsSaveActions>
        </SettingsSection>
    );
}
