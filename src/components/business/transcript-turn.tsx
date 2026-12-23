import type * as React from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { SpeakerAvatar, type SpeakerTone } from "./speaker-avatar";
import styles from "./transcript-turn.module.css";

export function TranscriptTurn({
    className,
    speaker,
    text,
    timeLabel,
    tone,
    ...props
}: Omit<React.ComponentProps<"li">, "children"> & {
    speaker: string;
    text: string;
    timeLabel?: string | null;
    tone?: SpeakerTone;
}) {
    return (
        <li
            data-slot="transcript-turn"
            data-item="dashboard-transcript-turn"
            className={cn(styles.turn, className)}
            {...props}
        >
            <div className={styles.speaker}>
                <SpeakerAvatar name={speaker} tone={tone} />
                <span className={styles.name}>{speaker}</span>
                {timeLabel ? (
                    <time className={styles.time}>{timeLabel}</time>
                ) : null}
            </div>
            <p className={styles.text}>{text}</p>
        </li>
    );
}

const SKELETON_TURNS = [
    { lines: ["w-[96%]", "w-[88%]", "w-[60%]"], name: "w-[120px]" },
    { lines: ["w-[92%]", "w-[78%]"], name: "w-[140px]" },
    { lines: ["w-[94%]", "w-[82%]", "w-[70%]"], name: "w-[130px]" },
];

export function TranscriptSkeleton({ label }: { label: string }) {
    return (
        <output aria-label={label} className="block" data-state="loading">
            {SKELETON_TURNS.map((turn) => (
                <span className={cn("block", styles.turn)} key={turn.name}>
                    <span className={styles.speaker}>
                        <Skeleton className="size-6" shape="round" />
                        <Skeleton className={cn("h-[13px]", turn.name)} />
                        <Skeleton className="h-[11px] w-20" />
                    </span>
                    {turn.lines.map((width) => (
                        <Skeleton
                            className={cn("mt-1.5 h-3.5", width)}
                            key={width}
                        />
                    ))}
                </span>
            ))}
        </output>
    );
}
