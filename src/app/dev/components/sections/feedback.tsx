import {
    Download,
    LockKeyhole,
    Package,
    Search,
    ShieldX,
    Upload,
    WifiOff,
    X,
} from "lucide-react";
import type { ReactNode } from "react";
import {
    MoreActionsMenu,
    type MoreActionsMenuProps,
} from "@/components/business/more-actions-menu";
import {
    SystemBanner,
    type SystemBannerProps,
} from "@/components/business/system-banner";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Demo, noop, Section } from "../demo";

const MENU_LABELS: MoreActionsMenuProps["labels"] = {
    aiRename: "AI 重命名",
    deleteLocal: "删除本地副本",
    open: "更多操作",
    rename: "重命名",
    retranscribe: "重新转写",
};

const MENUS: {
    deleteLocal: MoreActionsMenuProps["deleteLocal"];
    retranscribe: MoreActionsMenuProps["retranscribe"];
    title: string;
}[] = [
    {
        deleteLocal: { available: true, onRun: noop },
        retranscribe: { disabled: false, onRun: noop },
        title: "Local-only recording",
    },
    {
        deleteLocal: { available: false, hint: "来源持有正本", onRun: noop },
        retranscribe: { disabled: false, onRun: noop },
        title: "Upstream recording",
    },
    {
        deleteLocal: { available: true, hint: "上游已删除", onRun: noop },
        retranscribe: null,
        title: "Upstream deleted",
    },
];

function Actions({
    dismiss,
    labels,
    lead = "ghost",
}: {
    dismiss?: boolean;
    labels: string[];
    lead?: "ghost" | "glass";
}) {
    return (
        <>
            {labels.map((label, index) => (
                <Button
                    key={label}
                    size="sm"
                    variant={index === 0 ? lead : "ghost"}
                >
                    {label}
                </Button>
            ))}
            {dismiss ? (
                <IconButton aria-label="收起" size="close">
                    <X />
                </IconButton>
            ) : null}
        </>
    );
}

const BANNERS: {
    actions: ReactNode;
    description: string;
    icon: ReactNode;
    progress?: SystemBannerProps["progress"];
    title: string;
    tone: SystemBannerProps["tone"];
    demo: string;
}[] = [
    {
        actions: <Actions dismiss labels={["重试"]} />,
        demo: "Offline",
        description:
            "所有已下载的录音与逐字稿可继续阅览 · 来源同步与新转写已暂停。",
        icon: <WifiOff />,
        title: "当前无网络连接",
        tone: "warning",
    },
    {
        actions: <Actions labels={["打开系统设置", "稍后"]} />,
        demo: "Permission denied",
        description:
            "无法读取来源缓存目录 · 前往「系统设置 · 隐私与安全性 · 完全磁盘访问」打开开关。",
        icon: <ShieldX />,
        title: "未授权访问录音文件夹",
        tone: "danger",
    },
    {
        actions: <Actions labels={["重新连接", "只读继续"]} />,
        demo: "Database locked",
        description:
            "同时只允许一个实例写入 · 当前实例已切到只读模式 · 关闭其它窗口后点「重新连接」。",
        icon: <LockKeyhole />,
        title: "本地数据库被另一个 BetterAINote 实例占用",
        tone: "danger",
    },
    {
        actions: (
            <Actions
                dismiss
                labels={["重启并更新", "查看更新内容"]}
                lead="glass"
            />
        ),
        demo: "Update available",
        description:
            "新版本改进了 Plaud 同步稳定性与说话人合并提示 · 重启后生效。",
        icon: <Package />,
        title: "BetterAINote v0.42.0 已就绪",
        tone: "info",
    },
    {
        actions: <Actions labels={["暂停", "取消"]} />,
        demo: "Import · in progress",
        description: "85 / 213 条录音已写入 · 预计还需 1 分 12 秒",
        icon: <Upload />,
        progress: { label: "进度", value: 40 },
        title: "正在导入 BetterAINote 备份包",
        tone: "progress",
    },
    {
        actions: (
            <Button aria-busy="true" disabled size="sm" variant="ghost">
                取消
            </Button>
        ),
        demo: "Import · indeterminate",
        description: "读取清单 · 解析校验和 · 暂未开始写入",
        icon: <Search />,
        progress: { label: "处理中" },
        title: "正在扫描备份包结构",
        tone: "progress",
    },
    {
        actions: <Actions labels={["在 Finder 中显示", "取消"]} />,
        demo: "Export · in progress",
        description: "78 / 112 · 含逐字稿 · 含标签关系 · 不含来源 Cookie",
        icon: <Download />,
        progress: { label: "进度", value: 70 },
        title: "正在导出「全部录音 · 钉钉」",
        tone: "progress",
    },
];

export function FeedbackSections() {
    return (
        <>
            <Section
                description="录音的更多操作"
                id="more"
                title="MoreActionsMenu"
            >
                {MENUS.map(({ title, ...menu }) => (
                    <Demo key={title} stage="menu" state="open" title={title}>
                        <MoreActionsMenu
                            {...menu}
                            labels={MENU_LABELS}
                            onAiRename={noop}
                            onOpenChange={noop}
                            onRename={noop}
                            open
                        />
                    </Demo>
                ))}
            </Section>

            <Section
                columns="full"
                description="整个应用的提示"
                id="sysbanner"
                title="SystemBanner"
            >
                {BANNERS.map(({ demo, ...banner }) => (
                    <Demo
                        key={demo}
                        stage="canvas"
                        state={banner.tone}
                        title={demo}
                    >
                        <SystemBanner {...banner} />
                    </Demo>
                ))}
                <Demo
                    stage="canvas"
                    state="stacked"
                    title="Stacked · multiple banners"
                >
                    <SystemBanner
                        actions={<Actions labels={["重试"]} />}
                        description="来源同步已暂停 · 已下载的录音仍可阅览。"
                        icon={<WifiOff />}
                        title="当前无网络连接"
                        tone="warning"
                    />
                    <SystemBanner
                        actions={<Actions labels={["查看"]} />}
                        description="将在下次启动时应用。"
                        icon={<Package />}
                        title="v0.42.0 已就绪"
                        tone="info"
                    />
                </Demo>
            </Section>
        </>
    );
}
