import { VolumeX } from "lucide-react";
import type * as React from "react";

import { type BadgeTone, StatusPill } from "@/components/ui/badge";
import { Banner } from "@/components/ui/banner";
import { Panel } from "@/components/ui/panel";
import { cn } from "@/lib/utils";
import styles from "./player-panel.module.css";
import { SourceTag } from "./source-tag";

export type PlayerPanelProps = Omit<
    React.ComponentProps<"section">,
    "children"
> & {
    children: React.ReactNode;
    dateLabel: string;
    /** Set when the recording has no local audio. */
    noAudio?: { description: string; title: string } | null;
    source?: { label: string; provider: string } | null;
    status?: { label: string; tone: BadgeTone } | null;
    tags?: React.ReactNode;
};

/** Facts about the recording above its transport controls. */
export function PlayerPanel({
    children,
    className,
    dateLabel,
    noAudio,
    source,
    status,
    tags,
    ...props
}: PlayerPanelProps) {
    return (
        <Panel
            className={cn(styles.player, className)}
            data-surface="dashboard-recording-player"
            {...props}
        >
            {noAudio ? (
                <Banner
                    className="mb-3"
                    data-part="dashboard-recording-player-no-audio"
                    description={noAudio.description}
                    icon={<VolumeX />}
                    role="status"
                    title={noAudio.title}
                    tone="warn"
                />
            ) : null}
            <div className="mb-3 flex flex-wrap items-center gap-2.5">
                <span
                    className={styles.date}
                    data-part="dashboard-recording-player-date"
                    suppressHydrationWarning
                >
                    {dateLabel}
                </span>
                {source ? (
                    <SourceTag
                        data-control="player-source-tag"
                        label={source.label}
                        provider={source.provider}
                    />
                ) : null}
                {tags}
                {status ? (
                    <StatusPill
                        className={styles.status}
                        data-control="player-status"
                        tone={status.tone}
                    >
                        {status.label}
                    </StatusPill>
                ) : null}
            </div>
            {children}
        </Panel>
    );
}
