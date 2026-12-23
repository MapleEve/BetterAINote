"use client";

import { LockKeyhole, ShieldX, WifiOff, X } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import {
    SystemBanner as SystemBannerView,
    type SystemBannerProps as SystemBannerViewProps,
} from "@/components/business/system-banner";
import { useLanguage } from "@/components/language-provider";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { hasBrowserWindow } from "@/lib/platform/runtime";

/** Only what the app can really detect. */
type SystemBannerState =
    | "offline"
    | "permission-denied"
    | "db-locked"
    | "runtime-unavailable";

interface SystemBannerEventDetail {
    id?: string;
    message?: string;
    state: SystemBannerState | null;
    title?: string;
}

type VisibleSystemBanner = SystemBannerEventDetail & {
    state: SystemBannerState;
};

interface SystemBannerProps {
    className?: string;
}

type BannerCopy = { message: string; title: string };

const BANNERS: Record<
    SystemBannerState,
    {
        en: BannerCopy;
        icon: ReactNode;
        /** Lower shows first. */
        priority: number;
        tone: SystemBannerViewProps["tone"];
        zh: BannerCopy;
    }
> = {
    offline: {
        en: {
            title: "Offline",
            message:
                "Downloaded recordings and transcripts remain readable. Source sync and new transcription are paused.",
        },
        icon: <WifiOff />,
        priority: 1,
        tone: "warning",
        zh: {
            title: "当前无网络连接",
            message:
                "所有已下载的录音与逐字稿可继续阅览 · 来源同步与新转写已暂停。",
        },
    },
    "permission-denied": {
        en: {
            title: "Recording folder permission denied",
            message:
                "The recording folder cannot be read. Allow BetterAINote in System Settings > Privacy & Security > Full Disk Access, then sync again.",
        },
        icon: <ShieldX />,
        priority: 0,
        tone: "danger",
        zh: {
            title: "未授权访问录音文件夹",
            message:
                "无法读取录音目录 · 请在「系统设置 · 隐私与安全性 · 完全磁盘访问」中允许 BetterAINote，再重试同步。",
        },
    },
    "db-locked": {
        en: {
            title: "Local database is in use",
            message:
                "Another BetterAINote instance may be writing to it. Close other windows, then sync again.",
        },
        icon: <LockKeyhole />,
        priority: 0,
        tone: "danger",
        zh: {
            title: "本地数据库正被占用",
            message:
                "可能有另一个 BetterAINote 实例正在写入 · 关闭其它窗口后重试同步。",
        },
    },
    "runtime-unavailable": {
        en: {
            title: "Sync runtime is temporarily unavailable",
            message:
                "Automatic sync is temporarily unavailable. Downloaded recordings remain readable and you can retry sync shortly.",
        },
        icon: <LockKeyhole />,
        priority: 0,
        tone: "danger",
        zh: {
            title: "同步运行时暂时不可用",
            message:
                "自动同步暂时无法运行。已下载的录音仍可阅览，稍后可重新尝试同步。",
        },
    },
};

function getPriority(state: SystemBannerState) {
    return BANNERS[state].priority;
}

/** The page that announced the problem runs the retry. */
function requestSyncRetry(banner: VisibleSystemBanner) {
    if (!hasBrowserWindow()) return;
    window.dispatchEvent(
        new CustomEvent("betterainote:system-banner-action", {
            detail: {
                action: "retry-sync",
                id: banner.id ?? banner.state,
                state: banner.state,
            },
        }),
    );
}

function SystemBannerItem({
    banner,
    className,
    isZh,
    onDismiss,
}: {
    banner: VisibleSystemBanner;
    className?: string;
    isZh: boolean;
    onDismiss: (banner: VisibleSystemBanner) => void;
}) {
    const { icon, tone, ...copies } = BANNERS[banner.state];
    const copy = isZh ? copies.zh : copies.en;
    const offline = banner.state === "offline";

    return (
        <SystemBannerView
            actions={
                <>
                    {offline ? null : (
                        <Button
                            onClick={() => requestSyncRetry(banner)}
                            size="sm"
                            type="button"
                            variant="ghost"
                        >
                            {isZh ? "重试同步" : "Retry sync"}
                        </Button>
                    )}
                    <IconButton
                        aria-label={isZh ? "收起" : "Dismiss"}
                        onClick={() => onDismiss(banner)}
                        size="close"
                    >
                        <X aria-hidden="true" />
                    </IconButton>
                </>
            }
            aria-live={offline ? "polite" : undefined}
            className={className}
            data-control="system-banner"
            data-state={banner.state}
            description={banner.message ?? copy.message}
            icon={icon}
            role={offline ? "status" : "alert"}
            title={banner.title ?? copy.title}
            tone={tone}
        />
    );
}

export function SystemBanner({ className }: SystemBannerProps) {
    const { language } = useLanguage();
    const isZh = language === "zh-CN";
    const [eventDetails, setEventDetails] = useState<SystemBannerEventDetail[]>(
        [],
    );
    const [online, setOnline] = useState(() =>
        hasBrowserWindow() ? navigator.onLine : true,
    );
    const [offlineDismissed, setOfflineDismissed] = useState(false);

    useEffect(() => {
        if (!hasBrowserWindow()) {
            return;
        }

        const handleOnline = () => {
            setOnline(true);
            setOfflineDismissed(false);
        };
        const handleOffline = () => {
            setOnline(false);
            setOfflineDismissed(false);
        };
        const handleSystemBanner = (event: Event) => {
            const detail = (event as CustomEvent<SystemBannerEventDetail>)
                .detail;
            setEventDetails((current) => {
                if (!detail?.state) {
                    if (detail?.id) {
                        return current.filter((item) => item.id !== detail.id);
                    }
                    return [];
                }

                const key = detail.id ?? detail.state;
                const next = current.filter(
                    (item) => (item.id ?? item.state) !== key,
                );
                next.push({ ...detail, id: key });
                return next;
            });
        };

        window.addEventListener("online", handleOnline);
        window.addEventListener("offline", handleOffline);
        window.addEventListener(
            "betterainote:system-banner",
            handleSystemBanner,
        );

        return () => {
            window.removeEventListener("online", handleOnline);
            window.removeEventListener("offline", handleOffline);
            window.removeEventListener(
                "betterainote:system-banner",
                handleSystemBanner,
            );
        };
    }, []);

    const visibleBanners = [
        ...(online
            ? []
            : [
                  ...(offlineDismissed
                      ? []
                      : [
                            {
                                id: "offline",
                                state: "offline" as const,
                            },
                        ]),
              ]),
        ...eventDetails.filter((detail): detail is VisibleSystemBanner =>
            Boolean(detail.state),
        ),
    ]
        .filter(
            (banner, index, banners) =>
                banners.findIndex(
                    (item) => (item.id ?? item.state) === banner.id,
                ) === index,
        )
        .sort((a, b) => getPriority(a.state) - getPriority(b.state))
        .slice(0, 2);

    if (visibleBanners.length === 0) {
        return null;
    }

    const dismissBanner = (banner: VisibleSystemBanner) => {
        if (banner.state === "offline") {
            setOfflineDismissed(true);
            return;
        }
        setEventDetails((current) =>
            current.filter(
                (item) =>
                    (item.id ?? item.state) !== (banner.id ?? banner.state),
            ),
        );
    };

    return (
        <>
            {visibleBanners.map((banner) => (
                <SystemBannerItem
                    banner={banner}
                    className={className}
                    isZh={isZh}
                    key={banner.id ?? banner.state}
                    onDismiss={dismissBanner}
                />
            ))}
        </>
    );
}
