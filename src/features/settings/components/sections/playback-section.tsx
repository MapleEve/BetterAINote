"use client";

import { useEffect, useState } from "react";
import { SettingsSection } from "@/components/business/settings-pane";
import { ShortcutList } from "@/components/business/shortcut-list";
import { useLanguage } from "@/components/language-provider";
import { FieldNote, FieldRow } from "@/components/ui/field-row";
import { Select } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { SettingsSaveStatus } from "@/features/settings/components/settings-save";
import { usePlaybackSettingsStore } from "@/features/settings/playback-settings-store";
import { useSettingsSave } from "@/features/settings/use-settings-save";
import {
    PLAYBACK_SPEED_OPTIONS,
    type PlaybackSpeed,
} from "@/services/playback-settings";

const PLAYBACK_SHORTCUTS = [
    { en: "Play / pause", key: "Space", zh: "播放 / 暂停" },
    { en: "Back 5 seconds", key: "←", zh: "后退 5 秒" },
    { en: "Forward 5 seconds", key: "→", zh: "前进 5 秒" },
    { en: "Volume up", key: "↑", zh: "提高音量" },
    { en: "Volume down", key: "↓", zh: "降低音量" },
] as const;

export function PlaybackSection() {
    const { language } = useLanguage();
    const isZh = language === "zh-CN";
    const { isLoading, isSaving, settings, updatePlaybackSettings } =
        usePlaybackSettingsStore();
    const { saveState, trackSave } = useSettingsSave();
    const [volume, setVolume] = useState(settings.defaultVolume);
    const busy = isLoading || isSaving;

    useEffect(() => {
        setVolume(settings.defaultVolume);
    }, [settings.defaultVolume]);

    return (
        <SettingsSection
            description={
                isZh
                    ? "控制录音播放默认行为和常用快捷键。"
                    : "Control default recording playback and common shortcuts."
            }
            headingId="misc-playback-settings-heading"
            trailing={<SettingsSaveStatus state={saveState} />}
            title={isZh ? "播放设置" : "Playback Settings"}
        >
            <FieldRow
                variant="setting"
                htmlFor="playback-speed"
                description={
                    isZh
                        ? "新录音默认使用的播放速度"
                        : "Default speed used for newly opened recordings"
                }
                name={isZh ? "默认播放速度" : "Default playback speed"}
            >
                <Select
                    id="playback-speed"
                    aria-label={isZh ? "默认速度" : "Default speed"}
                    className="w-[72px]"
                    disabled={busy}
                    onValueChange={(value) =>
                        trackSave(
                            updatePlaybackSettings({
                                defaultPlaybackSpeed: Number(
                                    value,
                                ) as PlaybackSpeed,
                            }),
                        )
                    }
                    options={PLAYBACK_SPEED_OPTIONS.map((speed) => ({
                        label: `${speed}x`,
                        value: String(speed),
                    }))}
                    value={String(settings.defaultPlaybackSpeed)}
                />
            </FieldRow>
            <FieldRow
                variant="setting"
                htmlFor="playback-volume"
                description={
                    isZh ? "音频播放默认音量" : "Default audio playback volume"
                }
                name={isZh ? "默认音量" : "Default volume"}
            >
                <Slider
                    aria-label={isZh ? "默认音量" : "Default volume"}
                    className="w-[200px]"
                    disabled={busy}
                    id="playback-volume"
                    max={100}
                    min={0}
                    onValueChange={(values) => setVolume(values[0] ?? 0)}
                    onValueCommit={(values) => {
                        const defaultVolume = values[0] ?? 0;
                        if (defaultVolume !== settings.defaultVolume) {
                            trackSave(
                                updatePlaybackSettings({ defaultVolume }),
                            );
                        }
                    }}
                    value={[volume]}
                />
                <FieldNote className="w-9 text-right tabular-nums">
                    {volume}%
                </FieldNote>
            </FieldRow>
            <FieldRow
                variant="setting"
                htmlFor="playback-auto-next"
                description={
                    isZh
                        ? "当前录音结束后自动播放下一条"
                        : "Play the next recording after the current one ends."
                }
                name={isZh ? "自动播放下一条录音" : "Auto-play next recording"}
            >
                <Switch
                    id="playback-auto-next"
                    checked={settings.autoPlayNext}
                    disabled={busy}
                    onCheckedChange={(autoPlayNext) =>
                        trackSave(updatePlaybackSettings({ autoPlayNext }))
                    }
                />
            </FieldRow>
            <FieldRow
                variant="setting"
                description={
                    isZh
                        ? "播放器在聚焦时支持以下按键"
                        : "Supported while the player is focused"
                }
                name={isZh ? "键盘快捷键" : "Keyboard shortcuts"}
            >
                <ShortcutList
                    items={PLAYBACK_SHORTCUTS.map((shortcut) => ({
                        keys: shortcut.key,
                        label: isZh ? shortcut.zh : shortcut.en,
                    }))}
                />
            </FieldRow>
        </SettingsSection>
    );
}
