import type * as React from "react";
import type { ReactNode } from "react";
import { type BadgeTone, StatusPill } from "@/components/ui/badge";
import { Banner } from "@/components/ui/banner";
import { Button, type ButtonProps } from "@/components/ui/button";
import { EmptyState, type EmptyStateProps } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import styles from "./source-report.module.css";
import {
    SourceTranscriptList,
    SourceTranscriptRow,
    SourceTranscriptRowSkeleton,
} from "./source-transcript-row";

export type SourceReportTone = Extract<
    BadgeTone,
    "err" | "neu" | "ok" | "warn"
>;
export type SourceReportSubState =
    | "both-missing"
    | "complete"
    | "summary-missing"
    | "transcript-missing";
export type SourceReportMetricName =
    | "segment-count"
    | "source"
    | "summary-status"
    | "transcript-status";

export function SourceReportPane({
    children,
    className,
    state,
    surface = "recording",
    ...props
}: React.ComponentProps<"div"> & {
    state?: string;
    surface?: "dashboard" | "recording";
}) {
    return (
        <div
            aria-busy={state === "loading"}
            className={cn(styles.pane, className)}
            data-state={state}
            data-testid={`${surface}-source-report`}
            {...props}
        >
            {children}
        </div>
    );
}

export function SourceReportState({
    children,
    state,
    subState,
    surface = "recording",
}: {
    children: ReactNode;
    state: "empty" | "error" | "loaded" | "loading";
    subState?: string;
    surface?: "dashboard" | "recording";
}) {
    return (
        <div
            aria-live={state === "error" ? "assertive" : "polite"}
            className={styles.state}
            data-state={state}
            data-substate={subState}
            data-testid={`${surface}-source-report-state`}
        >
            {children}
        </div>
    );
}

export function SourceReportStatusBadge({
    children,
    className,
    tone,
}: {
    children: ReactNode;
    className?: string;
    tone: SourceReportTone;
}) {
    return (
        <StatusPill
            className={className}
            data-state={tone}
            data-testid="source-report-status"
            tone={tone}
        >
            {children}
        </StatusPill>
    );
}

export function SourceReportMetricCards({ children }: { children: ReactNode }) {
    return (
        <div className={styles.cards} data-testid="source-report-metrics">
            {children}
        </div>
    );
}

export function SourceReportMetricCard({
    children,
    label,
    metric,
    number = false,
}: {
    children: ReactNode;
    label: string;
    metric: SourceReportMetricName;
    number?: boolean;
}) {
    return (
        <div
            className={styles.card}
            data-testid={`source-report-metric-${metric}`}
        >
            <div className={styles.cardLabel}>{label}</div>
            <div className={cn(styles.cardValue, number && styles.number)}>
                {children}
            </div>
        </div>
    );
}

export function SourceReportSection({
    children,
    description,
    noticeAfter,
    noticeBefore,
    section,
    title,
}: {
    children: ReactNode;
    description: ReactNode;
    noticeAfter?: ReactNode;
    noticeBefore?: ReactNode;
    section: "metadata" | "summary" | "transcript";
    title: string;
}) {
    return (
        <section
            className={styles.section}
            data-testid={`source-report-section-${section}`}
        >
            {noticeBefore}
            <header className={styles.sectionHead}>
                <h4 className={styles.sectionTitle}>{title}</h4>
                <span className={styles.sectionNote}>{description}</span>
            </header>
            {noticeAfter}
            {children}
        </section>
    );
}

export function SourceReportMissingNotice({
    children,
    state,
}: {
    children: ReactNode;
    state: "summary-missing" | "transcript-missing";
}) {
    return (
        <Banner
            data-state={state}
            data-testid={`source-report-missing-${state}`}
            description={children}
            tone="warn"
            variant="note"
        />
    );
}

export function SourceReportMetaList({
    children,
    subState,
}: {
    children: ReactNode;
    subState?: SourceReportSubState;
}) {
    return (
        <dl
            className={styles.meta}
            data-state={subState}
            data-testid="source-report-meta"
        >
            {children}
        </dl>
    );
}

export function SourceReportMetaRow({
    children,
    label,
    valueFormat,
}: {
    children: ReactNode;
    label: string;
    valueFormat?: "mono";
}) {
    return (
        <div className={styles.metaRow} data-testid="source-report-meta-row">
            <dt>{label}</dt>
            <dd className={cn(valueFormat === "mono" && styles.mono)}>
                {children}
            </dd>
        </div>
    );
}

export function SourceReportSummary({ lines }: { lines: readonly string[] }) {
    return (
        <div
            className="flex min-w-0 flex-col gap-1.5"
            data-testid="source-report-summary"
        >
            {lines.map((line, index) => (
                <p className={styles.paragraph} key={`${index}:${line}`}>
                    {line}
                </p>
            ))}
        </div>
    );
}

export function SourceReportActions({ children }: { children: ReactNode }) {
    return (
        <div className={styles.actions} data-testid="source-report-actions">
            {children}
        </div>
    );
}

export function SourceReportActionButton({
    testId,
    variant = "ghost",
    ...props
}: Omit<ButtonProps, "size"> & { testId?: string }) {
    return (
        <Button
            data-testid={testId}
            size="sm"
            type="button"
            variant={variant}
            {...props}
        />
    );
}

export function SourceReportRepullError({
    children,
    reason,
}: {
    children: ReactNode;
    reason: string | null;
}) {
    return (
        <p
            className={styles.failure}
            data-state={reason ?? "source-repull-failed"}
            data-testid="source-report-repull-error"
            role="alert"
        >
            {children}
        </p>
    );
}

export function SourceReportEmpty(props: Omit<EmptyStateProps, "variant">) {
    return (
        <EmptyState
            className="m-0"
            data-testid="source-report-empty-surface"
            role={props.tone === "danger" ? "alert" : undefined}
            variant="inset"
            {...props}
        />
    );
}

/** The loaded report with its values missing. */
export function SourceReportSkeleton({
    description,
    labels,
    title,
}: {
    description: ReactNode;
    labels: Record<SourceReportMetricName, string>;
    title: string;
}) {
    return (
        <>
            <SourceReportMetricCards>
                <SourceReportMetricCard label={labels.source} metric="source">
                    <Skeleton className="h-[18px] w-full max-w-[120px]" />
                </SourceReportMetricCard>
                <SourceReportMetricCard
                    label={labels["transcript-status"]}
                    metric="transcript-status"
                >
                    <Skeleton className="h-[18px] w-20" />
                </SourceReportMetricCard>
                <SourceReportMetricCard
                    label={labels["summary-status"]}
                    metric="summary-status"
                >
                    <Skeleton className="h-[18px] w-20" />
                </SourceReportMetricCard>
                <SourceReportMetricCard
                    label={labels["segment-count"]}
                    metric="segment-count"
                >
                    <Skeleton className="h-[18px] w-12" />
                </SourceReportMetricCard>
            </SourceReportMetricCards>
            <SourceReportSection
                description={description}
                section="transcript"
                title={title}
            >
                <SourceTranscriptRowSkeleton />
                <SourceTranscriptRowSkeleton lines={["w-[88%]", "w-[60%]"]} />
            </SourceReportSection>
        </>
    );
}

export { SourceTranscriptList, SourceTranscriptRow };
