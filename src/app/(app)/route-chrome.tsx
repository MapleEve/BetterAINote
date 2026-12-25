"use client";

import type { ReactNode } from "react";
import { RecordingListSkeleton } from "@/components/business/recording-list-skeleton";
import { Sidebar } from "@/components/business/sidebar";
import { Breadcrumbs, Topbar } from "@/components/business/topbar";
import { TranscriptSkeleton } from "@/components/business/transcript-turn";
import { WindowTitlebar } from "@/components/business/window-titlebar";
import { useLanguage } from "@/components/language-provider";
import { EmptyState } from "@/components/ui/empty-state";
import { Panel, PanelHeader, PanelScroll } from "@/components/ui/panel";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

const NAV_ROWS = [
    { key: "all", width: "w-24" },
    { key: "timeline", width: "w-28" },
    { key: "tags", width: "w-16" },
    { key: "favorites", width: "w-20" },
    { key: "sources", width: "w-24" },
] as const;

type RouteChromeProps = {
    "aria-label"?: string;
    busy?: boolean;
    children: ReactNode;
    current: string;
    "data-shell"?: string;
    /** The workbench draws its own title bar; other pages get one from the app shell. */
    ownsTitlebar?: boolean;
    split?: boolean;
};

/** The frame of the app while a page is loading or could not be shown. */
export function RouteChrome({
    busy = false,
    children,
    current,
    ownsTitlebar = false,
    split = false,
    ...props
}: RouteChromeProps) {
    const { t } = useLanguage();
    return (
        <section
            aria-busy={busy || undefined}
            aria-live={busy ? "polite" : undefined}
            className={cn(
                "flex flex-col",
                ownsTitlebar
                    ? "h-screen"
                    : "h-[calc(100svh-var(--window-inset))]",
            )}
            {...props}
        >
            {ownsTitlebar ? <WindowTitlebar /> : null}
            <div className="grid min-h-0 flex-1 grid-cols-[auto_minmax(0,1fr)] max-[861px]:grid-cols-[minmax(0,1fr)]">
                <Sidebar
                    className="w-(--sidebar-w) max-[861px]:hidden"
                    footer={
                        busy ? <Skeleton className="w-full" size="lg" /> : null
                    }
                    navLabel={t("appShell.appNavigation")}
                    subtitle={t("appShell.privateWorkspace")}
                >
                    {busy ? (
                        <div className="flex flex-col gap-4 px-2.5 pt-4">
                            {NAV_ROWS.map((row) => (
                                <Skeleton
                                    className={row.width}
                                    key={row.key}
                                    size="sm"
                                />
                            ))}
                        </div>
                    ) : null}
                </Sidebar>
                <main className="flex min-h-0 min-w-0 flex-col">
                    <Topbar>
                        <Breadcrumbs
                            current={current}
                            label={t("appShell.currentPage")}
                            trail={[]}
                        />
                    </Topbar>
                    <div
                        className={cn(
                            "grid min-h-0 flex-1 gap-(--workspace-gap) p-(--workspace-pad)",
                            split &&
                                "grid-cols-[min(var(--list-w),42%)_minmax(0,1fr)] max-[861px]:grid-cols-[minmax(0,1fr)]",
                        )}
                    >
                        {children}
                    </div>
                </main>
            </div>
        </section>
    );
}

export function RouteListLoading() {
    return (
        <Panel variant="list">
            <RecordingListSkeleton />
        </Panel>
    );
}

export function RouteDetailLoading({ label }: { label: string }) {
    return (
        <Panel>
            <PanelHeader>
                <Skeleton className="w-60" size="md" />
            </PanelHeader>
            <PanelScroll>
                <div className="px-5 pt-4">
                    <TranscriptSkeleton label={label} />
                </div>
            </PanelScroll>
        </Panel>
    );
}

export function RouteMessage({
    actions,
    description,
    icon,
    title,
}: {
    actions: ReactNode;
    description: string;
    icon: ReactNode;
    title: string;
}) {
    return (
        <EmptyState
            actions={actions}
            data-panel="recording-route-empty"
            description={description}
            icon={icon}
            title={title}
            variant="panel"
        />
    );
}
