"use client";

import Image from "next/image";
import { useLanguage } from "@/components/language-provider";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

export default function RecordingLoading() {
    const { t } = useLanguage();
    return (
        <section
            aria-live="polite"
            aria-label={t("appShell.loadingRecording")}
            aria-busy={true}
            className="contents"
        >
            <div
                aria-busy={true}
                className="flex h-[calc(100svh-var(--window-inset))] bg-background text-foreground transition-all duration-300 ease-out"
            >
                <aside
                    aria-label={t("appShell.appNavigation")}
                    className="relative flex w-64 shrink-0 min-w-0 flex-col overflow-hidden rounded-none border-r border-border bg-card px-3 pb-3 pt-4 text-card-foreground shadow-sm max-lg:pointer-events-none max-lg:w-0 max-lg:border-r-0 max-lg:px-0 max-lg:opacity-0"
                >
                    <Image
                        src="/assets/logo-mark-steel.svg"
                        alt=""
                        width={36}
                        height={36}
                        unoptimized
                        className="size-9 rounded-lg"
                    />
                </aside>
                <main className="flex h-[calc(100svh-var(--window-inset))] min-w-0 flex-1 flex-col bg-background">
                    <section
                        aria-label={t("appShell.currentPage")}
                        className="contents"
                    >
                        <header className="relative flex h-14 flex-none items-center gap-3.5 border-b border-border bg-background/80 px-5 py-3 shadow-none backdrop-blur-xl backdrop-saturate-150 max-lg:box-border max-lg:min-w-0 max-lg:max-w-full">
                            <span className="truncate text-sm font-semibold text-foreground">
                                {t("appShell.recordingLoading")}
                            </span>
                        </header>
                    </section>
                    <div className="flex min-h-0 flex-1 flex-col px-5 pb-5 pt-4 max-lg:box-border max-lg:min-w-0 max-lg:max-w-full">
                        <Card
                            variant="default"
                            hasNoPadding
                            className="min-h-0 gap-0 overflow-hidden rounded-2xl border-border bg-card shadow-sm backdrop-blur-none flex min-h-0 min-w-0 flex-1 flex-col gap-4"
                        >
                            <div
                                aria-hidden="true"
                                className="flex min-h-0 flex-1 flex-col gap-3.5"
                            >
                                <div className="mb-3 flex items-center gap-2.5">
                                    <Skeleton className="size-8 rounded-full" />
                                    <Skeleton className="h-2 w-20 rounded" />
                                </div>
                                <div className="flex items-center gap-3">
                                    <Skeleton className="h-2 w-20 rounded" />
                                    <Skeleton className="h-2 w-3/5 rounded" />
                                </div>
                                <div className="flex items-center border-b border-border px-3.5 py-3">
                                    <Skeleton className="h-2 w-20 rounded" />
                                </div>
                                <div className="min-h-0 flex-1">
                                    <Skeleton className="h-2 w-11/12 rounded" />
                                </div>
                            </div>
                        </Card>
                    </div>
                </main>
            </div>
        </section>
    );
}
