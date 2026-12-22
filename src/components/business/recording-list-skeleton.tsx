import { Skeleton } from "@/components/ui/skeleton";

const ROWS = [
    { day: "w-[100px]", tag: true, title: "w-full" },
    { tag: true, title: "w-[90%]" },
    { day: "w-[40px]", tag: false, title: "w-[80%]" },
    { tag: true, title: "w-[70%]" },
    { tag: false, title: "w-[85%]" },
] as const;

/** Same rhythm as the list it stands in for. */
export function RecordingListSkeleton() {
    return (
        <div
            aria-busy="true"
            aria-live="polite"
            className="flex flex-col gap-0.5 p-1"
            data-panel="recording-list-loading"
        >
            {ROWS.map((row) => (
                <div key={row.title}>
                    {"day" in row ? (
                        <div className="flex items-center gap-2.5 px-2.5 pt-3.5 pb-1.5">
                            <Skeleton className={`h-[11px] ${row.day}`} />
                            <Skeleton className="h-px flex-1" />
                        </div>
                    ) : null}
                    <div className="grid grid-cols-[1fr_auto] items-center gap-3.5 px-3 py-[11px]">
                        <div className="flex min-w-0 flex-col gap-1.5">
                            <Skeleton className={`h-[13px] ${row.title}`} />
                            <div className="flex items-center gap-2">
                                <Skeleton className="h-[11px] w-20" />
                                <Skeleton
                                    className="h-[18px] w-16"
                                    shape="round"
                                />
                            </div>
                        </div>
                        {row.tag ? (
                            <Skeleton className="h-[22px] w-20" />
                        ) : null}
                    </div>
                </div>
            ))}
        </div>
    );
}
