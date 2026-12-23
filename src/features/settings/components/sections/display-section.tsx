"use client";

import type { Ref } from "react";
import {
    SettingsPane,
    SettingsSection,
} from "@/components/business/settings-pane";
import { useLanguage } from "@/components/language-provider";
import { FieldRow } from "@/components/ui/field-row";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Select } from "@/components/ui/select";
import { useSettingsSectionBusy } from "@/features/settings/components/settings-busy-context";
import { SettingsLoadError } from "@/features/settings/components/settings-load-error";
import { SettingsNumberInput } from "@/features/settings/components/settings-number-input";
import { SettingsSaveStatus } from "@/features/settings/components/settings-save";
import { SettingsSectionSkeleton } from "@/features/settings/components/settings-section-skeleton";
import { useDisplaySettingsStore } from "@/features/settings/display-settings-store";
import { useSettingsSave } from "@/features/settings/use-settings-save";
import type { UiLanguage } from "@/lib/i18n";
import type { RecordingListSortOrder } from "@/services/display-settings";

const ITEMS_PER_PAGE_MIN = 10;
const ITEMS_PER_PAGE_MAX = 200;

export function DisplaySection({
    scrollRef,
}: {
    scrollRef?: Ref<HTMLDivElement>;
}) {
    const { language } = useLanguage();
    const isZh = language === "zh-CN";
    const {
        ensureDisplaySettingsLoaded,
        hasLoaded,
        isLoading,
        isSaving,
        loadError,
        settings,
        updateDisplaySettings,
    } = useDisplaySettingsStore();
    const appearance = useSettingsSave();
    const list = useSettingsSave();
    const busy = isLoading || isSaving;
    const title = isZh ? "显示设置" : "Display Settings";

    useSettingsSectionBusy("appearance", busy);

    if (isLoading && !hasLoaded) {
        return <SettingsSectionSkeleton scrollRef={scrollRef} />;
    }

    if (loadError && !hasLoaded) {
        return (
            <SettingsLoadError
                busy={busy}
                message={
                    isZh
                        ? "显示设置加载失败，请重试。"
                        : "Display settings could not be loaded. Try again."
                }
                onRetry={() =>
                    void ensureDisplaySettingsLoaded().catch(() => {})
                }
                scrollRef={scrollRef}
                title={title}
            />
        );
    }

    return (
        <SettingsPane
            ref={scrollRef}
            aria-busy={busy}
            aria-label={title}
            title={title}
        >
            <SettingsSection
                description={
                    isZh
                        ? "跟随系统，或选择固定主题。"
                        : "Follow the system or choose a fixed theme."
                }
                headingId="display-theme-appearance-heading"
                trailing={<SettingsSaveStatus state={appearance.saveState} />}
                title={isZh ? "主题与外观" : "Theme and Appearance"}
            >
                <FieldRow
                    variant="setting"
                    description={
                        isZh
                            ? "深色 / 浅色 / 跟随系统"
                            : "Dark / light / system"
                    }
                    name={isZh ? "主题" : "Theme"}
                >
                    <SegmentedControl
                        disabled={busy}
                        aria-label={isZh ? "主题" : "Theme"}
                        onValueChange={(theme) =>
                            appearance.trackSave(
                                updateDisplaySettings({ theme }),
                            )
                        }
                        options={[
                            { label: isZh ? "自动" : "Auto", value: "system" },
                            { label: isZh ? "浅色" : "Light", value: "light" },
                            { label: isZh ? "深色" : "Dark", value: "dark" },
                        ]}
                        value={settings.theme}
                    />
                </FieldRow>
                <FieldRow
                    variant="setting"
                    htmlFor="display-ui-language"
                    description={
                        isZh
                            ? "应用界面显示语言"
                            : "Application interface language"
                    }
                    name={isZh ? "界面语言" : "Interface language"}
                >
                    <Select
                        className="w-auto"
                        id="display-ui-language"
                        aria-label={isZh ? "界面语言" : "Interface language"}
                        disabled={busy}
                        onValueChange={(value) =>
                            appearance.trackSave(
                                updateDisplaySettings({
                                    uiLanguage: value as UiLanguage,
                                }),
                            )
                        }
                        options={[
                            { label: "简体中文", value: "zh-CN" },
                            { label: "English", value: "en" },
                        ]}
                        value={settings.uiLanguage}
                    />
                </FieldRow>
            </SettingsSection>
            <SettingsSection
                description={
                    isZh
                        ? "录音列表的密度、时间显示和排序。"
                        : "Recording list density, time display, and ordering."
                }
                headingId="display-list-date-heading"
                trailing={<SettingsSaveStatus state={list.saveState} />}
                title={isZh ? "列表与日期" : "List and Date"}
            >
                <FieldRow
                    variant="setting"
                    description={
                        isZh
                            ? "列表与面板采用紧凑间距"
                            : "Controls list spacing and information density"
                    }
                    name={isZh ? "信息密度" : "Information density"}
                >
                    <SegmentedControl
                        disabled={busy}
                        aria-label={isZh ? "信息密度" : "Information density"}
                        onValueChange={(displayDensity) =>
                            list.trackSave(
                                updateDisplaySettings({ displayDensity }),
                            )
                        }
                        options={[
                            { label: isZh ? "宽松" : "Comfy", value: "comfy" },
                            {
                                label: isZh ? "紧凑" : "Compact",
                                value: "compact",
                            },
                        ]}
                        value={settings.displayDensity}
                    />
                </FieldRow>
                <FieldRow
                    variant="setting"
                    description={
                        isZh
                            ? "列表中录音时间的呈现方式"
                            : "How recording times appear in the list"
                    }
                    name={isZh ? "时间显示" : "Time display"}
                >
                    <SegmentedControl
                        disabled={busy}
                        aria-label={isZh ? "时间显示" : "Time display"}
                        onValueChange={(dateTimeFormat) =>
                            list.trackSave(
                                updateDisplaySettings({ dateTimeFormat }),
                            )
                        }
                        options={[
                            {
                                label: isZh ? "2 小时前" : "2 hours ago",
                                value: "relative",
                            },
                            { label: "14:00", value: "absolute" },
                        ]}
                        value={
                            settings.dateTimeFormat === "iso"
                                ? "absolute"
                                : settings.dateTimeFormat
                        }
                    />
                </FieldRow>
                <FieldRow
                    variant="setting"
                    htmlFor="display-recording-list-sort-order"
                    description={
                        isZh
                            ? "最新录音的默认呈现位置"
                            : "Default position for newest recordings"
                    }
                    name={isZh ? "列表排序" : "List order"}
                >
                    <Select
                        className="w-auto"
                        id="display-recording-list-sort-order"
                        aria-label={isZh ? "列表排序" : "List order"}
                        disabled={busy}
                        onValueChange={(value) =>
                            list.trackSave(
                                updateDisplaySettings({
                                    recordingListSortOrder:
                                        value as RecordingListSortOrder,
                                }),
                            )
                        }
                        options={[
                            {
                                label: isZh ? "最新在前" : "Newest first",
                                value: "newest",
                            },
                            {
                                label: isZh ? "最早在前" : "Oldest first",
                                value: "oldest",
                            },
                            {
                                label: isZh ? "按名称" : "By name",
                                value: "name",
                            },
                        ]}
                        value={settings.recordingListSortOrder}
                    />
                </FieldRow>
                <FieldRow
                    variant="setting"
                    htmlFor="display-items-per-page"
                    description={
                        isZh ? "列表分页大小" : "Recording list pagination size"
                    }
                    name={isZh ? "每页录音数" : "Recordings per page"}
                >
                    <SettingsNumberInput
                        className="w-[120px]"
                        disabled={busy}
                        id="display-items-per-page"
                        max={ITEMS_PER_PAGE_MAX}
                        min={ITEMS_PER_PAGE_MIN}
                        onCommit={(itemsPerPage) =>
                            list.trackSave(
                                updateDisplaySettings({ itemsPerPage }),
                            )
                        }
                        value={settings.itemsPerPage}
                    />
                </FieldRow>
            </SettingsSection>
        </SettingsPane>
    );
}
