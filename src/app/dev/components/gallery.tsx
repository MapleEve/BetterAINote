"use client";

import { useTheme } from "next-themes";
import { useEffect, useState } from "react";
import { SegmentedTabs } from "@/components/ui/segmented-tabs";
import styles from "./gallery.module.css";
import { ComposedSections } from "./sections/composed";
import { DetailSections } from "./sections/detail";
import { FeedbackSections } from "./sections/feedback";
import { LibrarySections } from "./sections/library";
import { NavigationSections } from "./sections/navigation";
import { PrimitiveSections } from "./sections/primitives";
import { SettingsSections } from "./sections/settings";
import { WindowSections } from "./sections/window";

const CONTENTS: { items: [id: string, title: string][]; label: string }[] = [
    {
        items: [
            ["button", "Button / IconButton"],
            ["badge", "Badge / StatusPill"],
            ["input", "Input / Select / Switch"],
            ["seg", "SegmentedTabs"],
            ["skeleton", "Skeleton"],
        ],
        label: "基础组件",
    },
    {
        items: [
            ["favnav", "FavoriteNavItem"],
            ["srcrow", "SourceRow"],
            ["stack", "FilterStack"],
        ],
        label: "侧栏",
    },
    {
        items: [
            ["listitem", "RecordingListItem"],
            ["tfilter", "TimelineFilter"],
            ["tagsel", "TagSelector"],
        ],
        label: "录音列表",
    },
    {
        items: [
            ["more", "MoreActionsMenu"],
            ["sysbanner", "SystemBanner"],
        ],
        label: "浮层与提示",
    },
    {
        items: [
            ["dhead", "DetailHeader"],
            ["rename", "RenameEditor"],
            ["player", "PlayerControls"],
            ["turn", "TranscriptTurn"],
            ["srcrow2", "SourceTranscriptRow"],
            ["spkr", "SpeakerRow"],
            ["retx", "Retranscribe"],
        ],
        label: "录音详情",
    },
    {
        items: [
            ["srail", "SettingsRailItem"],
            ["pcard", "ProviderCard"],
            ["pdetail", "ProviderDetail"],
            ["profiles", "SpeakerProfileRow"],
            ["setup", "SetupCard"],
            ["setctl", "Settings controls"],
            ["shells", "Dialog / Card / Field"],
        ],
        label: "设置与引导",
    },
    { items: [["window", "WindowTitlebar / Topbar"]], label: "窗口" },
    {
        items: [
            ["shell-parts", "Sidebar / ListHeader"],
            ["tag-controls", "UserTagButton / CopyButton"],
            ["speaker-parts", "SpeakerPanel"],
            ["source-report", "SourceReport"],
        ],
        label: "组合零件",
    },
];

const PENDING = [
    "SearchPopover",
    "ActivityItem",
    "TagManagerPopover",
    "AIRenamePopover",
    "ConfirmDialog",
    "Toast",
    "Drawer",
];

export function ComponentGallery() {
    const { resolvedTheme, setTheme } = useTheme();
    const [density, setDensity] = useState("comfy");
    const [mounted, setMounted] = useState(false);

    useEffect(() => {
        setMounted(true);
    }, []);
    useEffect(() => {
        document.documentElement.dataset.density = density;
    }, [density]);

    if (!mounted) return null;
    return (
        <div className={styles.shell}>
            <nav aria-label="组件目录" className={styles.toc}>
                {CONTENTS.map((group) => (
                    <div key={group.label}>
                        <div className={styles.tocLabel}>{group.label}</div>
                        {group.items.map(([id, title]) => (
                            <a href={`#${id}`} key={id}>
                                {title}
                            </a>
                        ))}
                    </div>
                ))}
            </nav>
            <main className={styles.main}>
                <header className={styles.head}>
                    <h1>组件预览</h1>
                    <div className={styles.controls}>
                        <SegmentedTabs
                            aria-label="密度"
                            items={[
                                { label: "舒适", value: "comfy" },
                                { label: "紧凑", value: "compact" },
                            ]}
                            onValueChange={setDensity}
                            value={density}
                        />
                        <SegmentedTabs
                            aria-label="主题"
                            items={[
                                { label: "浅色", value: "light" },
                                { label: "深色", value: "dark" },
                            ]}
                            onValueChange={setTheme}
                            value={resolvedTheme === "dark" ? "dark" : "light"}
                        />
                    </div>
                </header>
                <PrimitiveSections />
                <NavigationSections />
                <LibrarySections />
                <FeedbackSections />
                <DetailSections />
                <SettingsSections />
                <WindowSections />
                <ComposedSections />
                <section className={styles.section}>
                    <header className={styles.sectionHead}>
                        <h2>尚未还原</h2>
                        <span>下一个 PR</span>
                    </header>
                    <p className={styles.pending}>{PENDING.join("、")}</p>
                </section>
            </main>
        </div>
    );
}
