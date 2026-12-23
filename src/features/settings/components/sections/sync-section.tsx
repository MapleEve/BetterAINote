"use client";

import { SettingsSection } from "@/components/business/settings-pane";
import { useLanguage } from "@/components/language-provider";
import { FieldNote, FieldRow } from "@/components/ui/field-row";
import { Switch } from "@/components/ui/switch";
import { SettingsNumberInput } from "@/features/settings/components/settings-number-input";
import { SettingsSaveStatus } from "@/features/settings/components/settings-save";
import { useSyncSettingsStore } from "@/features/settings/sync-settings-store";
import { useSettingsSave } from "@/features/settings/use-settings-save";
import { MIN_SYNC_INTERVAL_SECONDS } from "@/services/sync-settings";

export function SyncSection() {
    const { language } = useLanguage();
    const isZh = language === "zh-CN";
    const { isLoading, isSaving, settings, updateSyncSettings } =
        useSyncSettingsStore();
    const { saveState, trackSave } = useSettingsSave();
    const busy = isLoading || isSaving;

    return (
        <SettingsSection
            description={
                isZh
                    ? "控制后台同步检查，不直接绑定某一个数据源。"
                    : "Control background sync checks without binding to one data source."
            }
            headingId="misc-sync-settings-heading"
            trailing={<SettingsSaveStatus state={saveState} />}
            title={isZh ? "同步设置" : "Sync Settings"}
        >
            <FieldRow
                variant="setting"
                htmlFor="sync-auto-enabled"
                description={
                    isZh
                        ? "系统会按设定间隔自动检查各数据源是否有新录音或更新"
                        : "The system checks enabled data sources for new or updated recordings on the configured interval."
                }
                name={isZh ? "启用后台同步" : "Enable background sync"}
            >
                <Switch
                    id="sync-auto-enabled"
                    checked={settings.autoSyncEnabled}
                    disabled={busy}
                    onCheckedChange={(autoSyncEnabled) =>
                        trackSave(updateSyncSettings({ autoSyncEnabled }))
                    }
                />
            </FieldRow>
            <FieldRow
                variant="setting"
                htmlFor="sync-interval-seconds"
                description={
                    isZh
                        ? `单位为秒，最低 ${MIN_SYNC_INTERVAL_SECONDS} 秒。手动同步不会受这个间隔限制。`
                        : `Seconds. Minimum ${MIN_SYNC_INTERVAL_SECONDS}. Manual sync is not limited by this interval.`
                }
                name={isZh ? "自动检查间隔" : "Automatic check interval"}
            >
                <SettingsNumberInput
                    className="w-[187px]"
                    disabled={busy}
                    id="sync-interval-seconds"
                    min={MIN_SYNC_INTERVAL_SECONDS}
                    onCommit={(syncIntervalSeconds) =>
                        trackSave(updateSyncSettings({ syncIntervalSeconds }))
                    }
                    value={settings.syncIntervalSeconds}
                />
                <FieldNote>{isZh ? "秒" : "sec"}</FieldNote>
            </FieldRow>
        </SettingsSection>
    );
}
