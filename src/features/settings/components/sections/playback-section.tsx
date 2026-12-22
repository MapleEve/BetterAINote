"use client";

import { useEffect, useState } from "react";
import { useLanguage } from "@/components/language-provider";
import { Select } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import {
    SettingsGroup,
    SettingsRow,
    useSettingsSave,
} from "@/features/settings/components/settings-section-primitives";
import { usePlaybackSettingsStore } from "@/features/settings/playback-settings-store";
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
        <SettingsGroup
            description={
                isZh
                    ? "控制录音播放默认行为和常用快捷键。"
                    : "Control default recording playback and common shortcuts."
            }
            headingId="misc-playback-settings-heading"
            saveState={saveState}
            title={isZh ? "播放设置" : "Playback Settings"}
        >
            <SettingsRow
                controlId="playback-speed"
                description={
                    isZh
                        ? "新录音默认使用的播放速度"
                        : "Default speed used for newly opened recordings"
                }
                label={isZh ? "默认播放速度" : "Default playback speed"}
            >
                <Select
                    id="playback-speed"
                    aria-label={isZh ? "默认速度" : "Default speed"}
                    className="h-[30px] px-2.5 text-xs"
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
            </SettingsRow>
            <SettingsRow
                controlId="playback-volume"
                description={
                    isZh ? "音频播放默认音量" : "Default audio playback volume"
                }
                label={isZh ? "默认音量" : "Default volume"}
                wide
            >
                <Slider
                    className="min-w-40 flex-1 sm:w-60"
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
                <span className="w-9 text-right text-xs text-muted-foreground tabular-nums">
                    {volume}%
                </span>
            </SettingsRow>
            <SettingsRow
                controlId="playback-auto-next"
                description={
                    isZh
                        ? "当前录音结束后自动播放下一条"
                        : "Play the next recording after the current one ends."
                }
                label={isZh ? "自动播放下一条录音" : "Auto-play next recording"}
            >
                <Switch
                    id="playback-auto-next"
                    checked={settings.autoPlayNext}
                    disabled={busy}
                    onCheckedChange={(autoPlayNext) =>
                        trackSave(updatePlaybackSettings({ autoPlayNext }))
                    }
                />
            </SettingsRow>
            <SettingsRow
                description={
                    isZh
                        ? "播放器在聚焦时支持以下按键"
                        : "Supported while the player is focused"
                }
                label={isZh ? "键盘快捷键" : "Keyboard shortcuts"}
                wide
            >
                <div className="grid grid-cols-2 gap-x-3.5 gap-y-1">
                    {PLAYBACK_SHORTCUTS.map((shortcut) => (
                        <div
                            key={shortcut.key}
                            className="flex items-center gap-2 py-1 text-xs font-medium text-foreground"
                        >
                            <kbd className="rounded-md border border-border bg-muted px-1.5 py-0.5 font-mono text-xs font-semibold text-muted-foreground">
                                {shortcut.key}
                            </kbd>
                            <span>{isZh ? shortcut.zh : shortcut.en}</span>
                        </div>
                    ))}
                </div>
            </SettingsRow>
        </SettingsGroup>
    );
}
