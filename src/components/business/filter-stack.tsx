import { Search, Settings, TriangleAlert, X } from "lucide-react";
import type * as React from "react";

import { Banner, type BannerTone } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { cn } from "@/lib/utils";
import styles from "./filter-stack.module.css";
import { SourceMark } from "./source-mark";

export type FilterStackNotice = {
    actionLabel?: string;
    control?: string;
    kind: "sync-error" | "no-results" | "needs-setup" | "expired";
    message: string;
    onAction?: () => void;
};

export type FilterStackProps = Omit<
    React.ComponentProps<"output">,
    "children"
> & {
    clearLabel: string;
    filterLabel: string;
    from: string;
    notice?: FilterStackNotice | null;
    onClear: () => void;
    shown?: { label: string; total: number; visible: number };
    /** The stacked filter: a provider, or a label such as a tag or a speaker. */
    value: { label: string; provider?: string };
};

const NOTICE_TONE: Record<FilterStackNotice["kind"], BannerTone> = {
    expired: "warn",
    "needs-setup": "info",
    "no-results": "warn",
    "sync-error": "err",
};

function NoticeIcon({ kind }: { kind: FilterStackNotice["kind"] }) {
    if (kind === "sync-error") return <TriangleAlert />;
    if (kind === "no-results") return <Search />;
    return <Settings />;
}

/** Shows which filter is stacked on the current view, and how to drop it. */
export function FilterStack({
    className,
    clearLabel,
    filterLabel,
    from,
    notice,
    onClear,
    shown,
    value,
    ...props
}: FilterStackProps) {
    return (
        <output
            aria-live="polite"
            data-slot="filter-stack"
            className={cn(styles.strip, className)}
            {...props}
        >
            <span className={styles.from}>
                {filterLabel} · <b>{from}</b>
            </span>
            <span aria-hidden="true" className={styles.separator}>
                ›
            </span>
            <span className={styles.chip} data-part="source-filter-chip">
                {value.provider ? (
                    <SourceMark
                        label={value.label}
                        provider={value.provider}
                        size="chip"
                    />
                ) : null}
                <span className={styles.label}>{value.label}</span>
                <IconButton
                    aria-label={clearLabel}
                    data-control="source-filter-clear"
                    onClick={onClear}
                    size="inline"
                >
                    <X />
                </IconButton>
            </span>
            {shown ? (
                <span className={styles.info} data-part="source-filter-info">
                    {shown.label} <b>{shown.visible}</b> / {shown.total}
                </span>
            ) : null}
            {notice ? (
                <Banner
                    actions={
                        notice.onAction && notice.actionLabel ? (
                            <Button
                                data-control={notice.control}
                                onClick={notice.onAction}
                                type="button"
                                variant="link"
                            >
                                {notice.actionLabel}
                            </Button>
                        ) : null
                    }
                    className={styles.notice}
                    data-part="source-filter-banner"
                    data-state={notice.kind}
                    icon={<NoticeIcon kind={notice.kind} />}
                    title={notice.message}
                    tone={NOTICE_TONE[notice.kind]}
                    variant="compact"
                />
            ) : null}
        </output>
    );
}
