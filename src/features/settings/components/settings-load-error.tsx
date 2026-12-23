"use client";

import { AlertCircle } from "lucide-react";
import type { ComponentProps } from "react";
import { SettingsButton } from "@/components/business/settings-actions";
import { SettingsPane } from "@/components/business/settings-pane";
import { useLanguage } from "@/components/language-provider";
import { Banner } from "@/components/ui/banner";

export function LoadErrorBanner({
    busy,
    className,
    message,
    onRetry,
}: {
    busy: boolean;
    className?: string;
    message: string;
    onRetry: () => void;
}) {
    const { language } = useLanguage();
    const isZh = language === "zh-CN";

    return (
        <Banner
            actions={
                <SettingsButton
                    disabled={busy}
                    onClick={onRetry}
                    variant="primary"
                >
                    {isZh ? "重试" : "Retry"}
                </SettingsButton>
            }
            className={className}
            description={message}
            icon={<AlertCircle />}
            role="alert"
            title={isZh ? "加载失败" : "Load failed"}
            tone="err"
            variant="detail"
        />
    );
}

/** Replaces a section whose settings could not be read. */
export function SettingsLoadError({
    scrollRef,
    title,
    ...props
}: ComponentProps<typeof LoadErrorBanner> & {
    scrollRef?: ComponentProps<typeof SettingsPane>["ref"];
    title: string;
}) {
    return (
        <SettingsPane
            ref={scrollRef}
            aria-busy={props.busy}
            aria-label={title}
            title={title}
        >
            <LoadErrorBanner {...props} />
        </SettingsPane>
    );
}
