"use client";

import { useLanguage } from "@/components/language-provider";
import {
    Card,
    CardAction,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

type TranscriptionPlaceholderSize =
    | "action"
    | "description"
    | "line-long"
    | "line-medium"
    | "line-short"
    | "speaker"
    | "time"
    | "title";

function SkeletonLine({
    size = "line-medium",
}: {
    size?: TranscriptionPlaceholderSize;
}) {
    let className: string;

    switch (size) {
        case "action":
            className = "h-[26px] w-[72px]";
            break;
        case "description":
            className = "h-[13px] w-full max-w-[220px]";
            break;
        case "line-long":
            className = "h-[13px] w-[92%]";
            break;
        case "line-medium":
            className = "h-[13px] w-3/4";
            break;
        case "line-short":
            className = "h-[13px] w-3/5";
            break;
        case "speaker":
            className = "h-[13px] w-24";
            break;
        case "time":
            className = "h-[13px] w-16";
            break;
        case "title":
            className = "h-4 w-32";
            break;
    }

    return (
        <Skeleton
            aria-hidden="true"
            className={className}
            size="default"
            variant="default"
        />
    );
}

function SkeletonLineGroup({ lines = 3 }: { lines?: number }) {
    return (
        <div className="flex flex-col gap-[7px]">
            {Array.from({ length: lines }, (_, index) => `line-${index}`).map(
                (lineId, index) => (
                    <SkeletonLine
                        key={lineId}
                        size={
                            index % 3 === 0
                                ? "line-long"
                                : index % 3 === 1
                                  ? "line-medium"
                                  : "line-short"
                        }
                    />
                ),
            )}
        </div>
    );
}

function TranscriptTurnSkeleton() {
    return (
        <section className="flex flex-col gap-[7px] border-b border-dashed py-2.5 pb-4 last:border-b-0">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
                <SkeletonLine size="speaker" />
                <SkeletonLine size="time" />
            </div>
            <SkeletonLineGroup lines={2} />
        </section>
    );
}

export function TranscriptOutputSkeleton() {
    const { t } = useLanguage();

    return (
        <Card
            aria-busy={true}
            aria-label={t("recordingDetail.page.loadingTranscript")}
            aria-live="polite"
            className="min-h-0 flex-1 gap-0"
            hasNoPadding
        >
            <CardHeader className="grid-cols-[minmax(0,1fr)_auto] items-start gap-3 max-[860px]:grid-cols-1">
                <div className="flex min-w-0 flex-col gap-1.5">
                    <CardTitle>
                        <SkeletonLine size="title" />
                    </CardTitle>
                    <CardDescription>
                        <SkeletonLine size="description" />
                    </CardDescription>
                </div>
                <CardAction className="flex min-w-0 items-center justify-end max-[860px]:justify-start">
                    <SkeletonLine size="action" />
                </CardAction>
            </CardHeader>
            <CardContent className="flex flex-col gap-2.5">
                <TranscriptTurnSkeleton />
                <TranscriptTurnSkeleton />
                <TranscriptTurnSkeleton />
            </CardContent>
        </Card>
    );
}

export function SpeakerReviewSkeleton() {
    const { t } = useLanguage();

    return (
        <ul
            aria-busy={true}
            aria-label={t("recordingDetail.page.loadingSpeakers")}
            aria-live="polite"
            className="m-0 flex list-none flex-col gap-1.5 p-0"
        >
            {["w-2/5", "w-[30%]", "w-1/5"].map((width) => (
                <li
                    key={width}
                    className="flex items-center gap-2.5 rounded-md border border-border bg-card px-3 py-2.5"
                >
                    <Skeleton
                        variant="shimmer"
                        aria-hidden="true"
                        className="size-8 flex-none rounded-full"
                    />
                    <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                        <Skeleton
                            variant="shimmer"
                            aria-hidden="true"
                            className={cn("h-4", width)}
                        />
                        <Skeleton
                            variant="shimmer"
                            aria-hidden="true"
                            className="h-2.5 w-1/4"
                        />
                    </div>
                    <Skeleton
                        variant="shimmer"
                        aria-hidden="true"
                        className="h-2 w-20 flex-none"
                    />
                </li>
            ))}
        </ul>
    );
}
