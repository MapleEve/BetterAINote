"use client";

import {
    AlertCircle,
    CheckCircle2,
    Info,
    type LucideIcon,
    TriangleAlert,
} from "lucide-react";
import type { ReactNode } from "react";
import {
    ProviderDetailHeader,
    ProviderFields,
} from "@/components/business/provider-detail";
import { SettingsButton } from "@/components/business/settings-actions";
import { SettingsDivider } from "@/components/business/settings-pane";
import { useLanguage } from "@/components/language-provider";
import { Banner } from "@/components/ui/banner";
import { EmptyState } from "@/components/ui/empty-state";
import { FieldRow } from "@/components/ui/field-row";
import { Switch } from "@/components/ui/switch";
import {
    formatSyncInterval,
    getDisplayedStatus,
    getReconnectCopy,
} from "@/features/data-sources/data-source-copy";
import { DataSourceFieldControl } from "@/features/data-sources/data-source-field-control";
import {
    getMissingSourceFields,
    getSourceActionMessage,
    getSourceStatus,
    hasSavedSecrets,
    type SourceAction,
    type SourceTone,
} from "@/features/data-sources/data-source-status";
import { SourceAuthModePicker } from "@/features/data-sources/source-auth-mode-picker";
import type { useDataSourcesSettings } from "@/features/data-sources/use-data-sources-settings";
import { SettingsSaveActions } from "@/features/settings/components/settings-save";
import { useSyncSettingsStore } from "@/features/settings/sync-settings-store";
import {
    type DataSourceDisplayState,
    type DataSourceFormField,
    getProviderFormFields,
    getProviderServiceAddressDisplay,
    getSourceAuthModeDisplayLabel,
    getSourceProviderSettingsLabel,
    providerUsesCustomServerSelector,
} from "@/lib/data-sources/presentation";

const BANNER_ICONS: Record<SourceTone, LucideIcon> = {
    err: AlertCircle,
    info: Info,
    neu: Info,
    ok: CheckCircle2,
    warn: TriangleAlert,
};

function SourceBanner({
    action,
    description,
    title,
    tone,
}: {
    action?: ReactNode;
    description: string;
    title: string;
    tone: SourceTone;
}) {
    const Icon = BANNER_ICONS[tone];
    return (
        <Banner
            actions={action}
            aria-label={title}
            aria-live={tone === "err" ? "assertive" : "polite"}
            className="mb-4"
            description={description}
            icon={<Icon />}
            role={tone === "err" ? "alert" : "status"}
            title={title}
            tone={tone === "neu" ? "info" : tone}
            variant="detail"
        />
    );
}

function getSaveState(action: SourceAction | null) {
    if (action?.kind !== "save") return "idle";
    if (action.phase === "busy") return "saving";
    return action.phase === "done" ? "saved" : "error";
}

/** Everything that can be set or done for the provider chosen in the list. */
export function SourceProviderDetail({
    action,
    loadError,
    saved,
    settings,
    source,
    titleId,
}: {
    action: SourceAction | null;
    loadError: ReactNode;
    /** The stored state; `source` carries the unsaved edits. */
    saved: DataSourceDisplayState;
    settings: ReturnType<typeof useDataSourcesSettings>;
    source: DataSourceDisplayState;
    titleId: string;
}) {
    const { language } = useLanguage();
    const isZh = language === "zh-CN";
    const { settings: syncSettings } = useSyncSettingsStore();
    const { secretDrafts, updateField } = settings;
    const formBusy = action?.phase === "busy" && action.kind !== "sync";
    const displayName = getSourceProviderSettingsLabel(
        source.provider,
        language,
    );
    const status = getSourceStatus(saved, isZh);
    const displayed = getDisplayedStatus(status, action, isZh);
    const actionMessage = getSourceActionMessage(action, isZh);
    const interactionDisabled = status.state === "planned" || formBusy;
    const fields = getProviderFormFields(
        source,
        secretDrafts,
        language,
        "settings",
    );
    const titleWritebackField = fields.find(
        (field) => field.key === "syncTitleToSource",
    );
    const advancedFields = fields.filter(
        (field) => field.id === "source-org-id",
    );
    const primaryFields = fields.filter(
        (field) =>
            field !== titleWritebackField && !advancedFields.includes(field),
    );
    const serviceAddress = providerUsesCustomServerSelector(source.provider)
        ? null
        : getProviderServiceAddressDisplay(source, language);
    const [reconnectTitle, reconnectDescription, reconnectLabel] =
        getReconnectCopy(status, isZh);
    const isAction = (
        kind: SourceAction["kind"],
        phase: SourceAction["phase"],
    ) => action?.kind === kind && action.phase === phase;
    const hasMissingFields = getMissingSourceFields(source, fields).length > 0;
    const setEnabled = (enabled: boolean) =>
        settings.updateSource(source.provider, (current) => ({
            ...current,
            enabled,
        }));

    const testSource = () => {
        if (hasMissingFields) settings.rejectAction(source.provider, "test");
        else void settings.testSourceSettings(source);
    };
    const reconnectSource = () => {
        if (hasMissingFields)
            settings.rejectAction(source.provider, "reconnect");
        else void settings.reconnectSourceSettings(source);
    };
    const focusSignInField = () => {
        const field = fields.find(
            (candidate) => candidate.target === "secret" && !candidate.readOnly,
        );
        if (field) {
            document.getElementById(`${source.provider}-${field.id}`)?.focus();
        }
    };
    const renderField = (field: DataSourceFormField) => (
        <DataSourceFieldControl
            disabled={interactionDisabled}
            field={field}
            fieldId={`${source.provider}-${field.id}`}
            key={field.id}
            onValueChange={(nextField, value) =>
                settings.updateField(source, nextField, value)
            }
        />
    );

    const canRetrySync =
        ["error", "permission"].includes(status.state) ||
        isAction("sync", "error");
    const bannerAction = canRetrySync ? (
        <SettingsButton
            variant="primary"
            onClick={() => void settings.syncSource(source)}
        >
            {isZh ? "重试同步" : "Retry sync"}
        </SettingsButton>
    ) : status.state === "expired" && !actionMessage ? (
        <SettingsButton variant="primary" onClick={focusSignInField}>
            {isZh ? "填写登录信息" : "Update sign-in"}
        </SettingsButton>
    ) : null;
    const enabledId = `${source.provider}-enabled`;
    const automaticUpdatesId = `${source.provider}-automatic-updates`;
    const titleWritebackId = titleWritebackField
        ? `${source.provider}-${titleWritebackField.id}`
        : undefined;

    return (
        <>
            <ProviderDetailHeader
                name={displayName}
                status={displayed}
                summary={[
                    getSourceAuthModeDisplayLabel(source.authMode, language),
                    saved.connected && saved.recordingCount
                        ? isZh
                            ? `已导入 ${saved.recordingCount} 条录音`
                            : `${saved.recordingCount} imported`
                        : null,
                ]
                    .filter(Boolean)
                    .join(" · ")}
                titleId={titleId}
            />

            {loadError}

            {actionMessage ? (
                <SourceBanner {...actionMessage} action={bannerAction} />
            ) : status.state !== "connected" && action?.phase !== "busy" ? (
                <SourceBanner
                    {...status}
                    action={bannerAction}
                    tone={status.tone === "ok" ? "info" : status.tone}
                />
            ) : isAction("sync", "busy") ? (
                <SourceBanner
                    description={
                        isZh
                            ? "正在读取所有已启用来源的新录音，完成后会自动更新。"
                            : "Reading new recordings from every enabled source. This updates when it finishes."
                    }
                    title={isZh ? "正在拉取最新录音" : "Fetching recordings"}
                    tone="info"
                />
            ) : null}

            {source.authModes.length > 1 ? (
                <SourceAuthModePicker
                    authMode={source.authMode}
                    authModes={source.authModes}
                    disabled={interactionDisabled}
                    onChange={(authMode) =>
                        settings.updateSource(source.provider, (current) => ({
                            ...current,
                            authMode,
                        }))
                    }
                />
            ) : null}

            <ProviderFields>
                {serviceAddress
                    ? renderField({
                          description: serviceAddress.description ?? undefined,
                          id: "base-url",
                          key: "baseUrl",
                          kind: "text",
                          label: serviceAddress.label,
                          readOnly: serviceAddress.readOnly,
                          target: "root",
                          value: serviceAddress.value,
                      })
                    : null}
                {primaryFields.map(renderField)}
            </ProviderFields>
            {advancedFields.length > 0 ? (
                <ProviderFields
                    label={isZh ? "高级选项（可选）" : "Advanced (optional)"}
                >
                    {advancedFields.map(renderField)}
                </ProviderFields>
            ) : null}

            <SettingsDivider />

            <ProviderFields>
                <FieldRow
                    description={
                        syncSettings.autoSyncEnabled
                            ? formatSyncInterval(
                                  syncSettings.syncIntervalSeconds,
                                  isZh,
                              )
                            : isZh
                              ? "「杂项」里的自动同步已关闭，只能手动同步"
                              : "Auto sync is off under Misc, so only manual syncs run"
                    }
                    descriptionId={`${automaticUpdatesId}-description`}
                    htmlFor={automaticUpdatesId}
                    name={isZh ? "自动更新" : "Automatic updates"}
                    variant="setting"
                >
                    <Switch
                        id={automaticUpdatesId}
                        aria-describedby={`${automaticUpdatesId}-description`}
                        checked={source.enabled}
                        disabled={interactionDisabled}
                        onCheckedChange={setEnabled}
                    />
                </FieldRow>
                {titleWritebackField ? (
                    <FieldRow
                        description={
                            isZh
                                ? `本机重命名录音后，把新标题写回 ${displayName}`
                                : `After renaming locally, write the new title back to ${displayName}.`
                        }
                        descriptionId={`${titleWritebackId}-description`}
                        htmlFor={titleWritebackId}
                        name={
                            isZh ? "标题更新回来源" : "Title updates to source"
                        }
                        variant="setting"
                    >
                        <Switch
                            id={titleWritebackId}
                            aria-describedby={`${titleWritebackId}-description`}
                            checked={Boolean(titleWritebackField.value)}
                            disabled={interactionDisabled}
                            onCheckedChange={(checked) =>
                                updateField(
                                    source,
                                    titleWritebackField,
                                    checked,
                                )
                            }
                        />
                    </FieldRow>
                ) : null}
                <FieldRow
                    description={
                        isZh
                            ? "关闭并保存后，不再从此来源读取任何新录音"
                            : "Turn off and save to stop reading new recordings from this source."
                    }
                    descriptionId={`${enabledId}-description`}
                    htmlFor={enabledId}
                    name={isZh ? "启用同步" : "Enable sync"}
                    variant="setting"
                >
                    <Switch
                        id={enabledId}
                        aria-describedby={`${enabledId}-description`}
                        checked={source.enabled}
                        disabled={interactionDisabled}
                        onCheckedChange={setEnabled}
                    />
                </FieldRow>
            </ProviderFields>

            <SettingsDivider />

            <SettingsSaveActions
                disabled={interactionDisabled}
                errorLabel={isZh ? "保存失败" : "Save failed"}
                label={isZh ? "测试与保存" : "Test and save"}
                onSave={() => void settings.saveSourceSettings(source)}
                saveLabel={isZh ? "保存" : "Save"}
                state={getSaveState(action)}
            >
                <SettingsButton
                    busy={isAction("test", "busy")}
                    disabled={interactionDisabled}
                    onClick={testSource}
                >
                    {isAction("test", "busy")
                        ? isZh
                            ? "测试中"
                            : "Testing"
                        : isAction("test", "done")
                          ? isZh
                              ? "连接正常"
                              : "Ready"
                          : isZh
                            ? "测试连接"
                            : "Test"}
                </SettingsButton>
            </SettingsSaveActions>

            <ProviderFields>
                <FieldRow
                    description={reconnectDescription}
                    name={reconnectTitle}
                    variant="setting"
                >
                    <SettingsButton
                        busy={isAction("reconnect", "busy")}
                        disabled={interactionDisabled}
                        onClick={reconnectSource}
                        variant={
                            ["needs-setup", "paused"].includes(status.state)
                                ? "primary"
                                : "ghost"
                        }
                    >
                        {isAction("reconnect", "busy")
                            ? isZh
                                ? "连接中"
                                : "Connecting"
                            : reconnectLabel}
                    </SettingsButton>
                </FieldRow>
                {saved.enabled || hasSavedSecrets(saved) ? (
                    <FieldRow
                        description={
                            isZh
                                ? `删除已保存的 ${displayName} 登录信息；已导入的录音会保留`
                                : `Delete the saved ${displayName} sign-in details. Imported recordings stay.`
                        }
                        name={isZh ? "断开连接" : "Disconnect"}
                        variant="setting"
                    >
                        <SettingsButton
                            busy={isAction("disconnect", "busy")}
                            disabled={interactionDisabled}
                            onClick={() =>
                                void settings.disconnectSourceSettings(source)
                            }
                            variant="ghost-danger"
                        >
                            {isAction("disconnect", "busy")
                                ? isZh
                                    ? "断开中"
                                    : "Disconnecting"
                                : isZh
                                  ? "断开连接"
                                  : "Disconnect"}
                        </SettingsButton>
                    </FieldRow>
                ) : null}
            </ProviderFields>

            {status.state === "connected-empty" ? (
                <EmptyState
                    className="mt-4"
                    description={
                        isZh
                            ? "录制后会在下次同步时出现在录音列表里。"
                            : "New recordings show up in the library after the next sync."
                    }
                    title={
                        isZh
                            ? "这个来源还没有录音"
                            : "No recordings from this source yet"
                    }
                    variant="hint"
                />
            ) : status.state === "paused" ? (
                <EmptyState
                    className="mt-4"
                    description={
                        isZh
                            ? "打开「启用同步」并保存，或点「重新启用」即可恢复。"
                            : "Turn on Enable sync and save, or choose Enable to resume."
                    }
                    title={isZh ? "同步已暂停" : "Sync is paused"}
                    variant="hint"
                />
            ) : null}
        </>
    );
}
