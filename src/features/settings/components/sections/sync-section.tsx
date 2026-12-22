"use client";

import { useLanguage } from "@/components/language-provider";
import { Switch } from "@/components/ui/switch";
import {
    SettingsGroup,
    SettingsNumberInput,
    SettingsRow,
    useSettingsSave,
} from "@/features/settings/components/settings-section-primitives";
import { useSyncSettingsStore } from "@/features/settings/sync-settings-store";
import { MIN_SYNC_INTERVAL_SECONDS } from "@/services/sync-settings";

export function SyncSection() {
    const { language } = useLanguage();
    const isZh = language === "zh-CN";
    const { isLoading, isSaving, settings, updateSyncSettings } =
        useSyncSettingsStore();
    const { saveState, trackSave } = useSettingsSave();
    const busy = isLoading || isSaving;

    return (
        <SettingsGroup
            description={
                isZh
                    ? "控制后台同步检查，不直接绑定某一个数据源。"
                    : "Control background sync checks without binding to one data source."
            }
            headingId="misc-sync-settings-heading"
            saveState={saveState}
            title={isZh ? "同步设置" : "Sync Settings"}
        >
            <SettingsRow
                controlId="sync-auto-enabled"
                description={
                    isZh
                        ? "系统会按设定间隔自动检查各数据源是否有新录音或更新"
                        : "The system checks enabled data sources for new or updated recordings on the configured interval."
                }
                label={isZh ? "启用后台同步" : "Enable background sync"}
            >
                <Switch
                    id="sync-auto-enabled"
                    checked={settings.autoSyncEnabled}
                    disabled={busy}
                    onCheckedChange={(autoSyncEnabled) =>
                        trackSave(updateSyncSettings({ autoSyncEnabled }))
                    }
                />
            </SettingsRow>
            <SettingsRow
                controlId="sync-interval-seconds"
                description={
                    isZh
                        ? `单位为秒，最低 ${MIN_SYNC_INTERVAL_SECONDS} 秒。手动同步不会受这个间隔限制。`
                        : `Seconds. Minimum ${MIN_SYNC_INTERVAL_SECONDS}. Manual sync is not limited by this interval.`
                }
                label={isZh ? "自动检查间隔" : "Automatic check interval"}
            >
                <SettingsNumberInput
                    disabled={busy}
                    id="sync-interval-seconds"
                    min={MIN_SYNC_INTERVAL_SECONDS}
                    onCommit={(syncIntervalSeconds) =>
                        trackSave(updateSyncSettings({ syncIntervalSeconds }))
                    }
                    value={settings.syncIntervalSeconds}
                />
                <span className="text-xs text-muted-foreground">
                    {isZh ? "秒" : "sec"}
                </span>
            </SettingsRow>
        </SettingsGroup>
    );
}
