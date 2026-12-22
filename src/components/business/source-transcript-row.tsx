import type { ReactNode } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import styles from "./source-transcript-row.module.css";

export function SourceTranscriptList({
    children,
    hidden,
}: {
    children: ReactNode;
    hidden?: boolean;
}) {
    return (
        <ol
            className={styles.list}
            data-testid="source-report-segments"
            hidden={hidden}
        >
            {children}
        </ol>
    );
}

/** One passage as the source delivered it. */
export function SourceTranscriptRow({
    children,
    speaker,
    time,
}: {
    children: ReactNode;
    speaker: ReactNode;
    time: ReactNode;
}) {
    return (
        <li
            className={styles.row}
            data-slot="source-transcript-row"
            data-testid="source-report-segment"
        >
            <span className={styles.time}>{time}</span>
            <span className={styles.speaker}>{speaker}</span>
            <p className={styles.text}>{children}</p>
        </li>
    );
}

export function SourceTranscriptRowSkeleton({
    lines = ["w-[92%]", "w-[76%]"],
}: {
    lines?: readonly string[];
}) {
    return (
        <div
            className={styles.skeleton}
            data-testid="source-report-segment-skeleton-block"
        >
            <div className="flex gap-1.5">
                <Skeleton className="h-3 w-24" />
                <Skeleton className="h-3 w-[54px]" />
            </div>
            {lines.map((width) => (
                <Skeleton className={`mt-2.5 h-[13px] ${width}`} key={width} />
            ))}
        </div>
    );
}
