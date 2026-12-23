"use client";

import { RecordingListSkeleton } from "@/components/business/recording-list-skeleton";
import { Sidebar } from "@/components/business/sidebar";
import { Topbar } from "@/components/business/topbar";
import { TranscriptSkeleton } from "@/components/business/transcript-turn";
import { WindowTitlebar } from "@/components/business/window-titlebar";
import { useLanguage } from "@/components/language-provider";
import { Panel, PanelHeader, PanelScroll } from "@/components/ui/panel";
import { Skeleton } from "@/components/ui/skeleton";

/** The workbench before its data is there, in the same places. */
export default function DashboardLoading() {
    const { t } = useLanguage();
    return (
        <section
            aria-busy="true"
            aria-label={t("appShell.loadingDashboard")}
            aria-live="polite"
            className="flex h-screen min-h-0 flex-col"
        >
            <WindowTitlebar />
            <div className="grid min-h-0 flex-1 grid-cols-[var(--sidebar-w)_minmax(0,1fr)] max-[861px]:grid-cols-[minmax(0,1fr)]">
                <Sidebar
                    className="max-[861px]:hidden"
                    footer={<Skeleton className="h-10 w-full" />}
                    navLabel={t("appShell.appNavigation")}
                    subtitle={t("recordingDetail.shell.privateWorkspace")}
                >
                    <div className="flex flex-col gap-4 px-2.5 pt-4">
                        {["w-24", "w-28", "w-16", "w-20", "w-24"].map(
                            (width, index) => (
                                <Skeleton
                                    className={`h-3.5 ${width}`}
                                    // biome-ignore lint/suspicious/noArrayIndexKey: a fixed list.
                                    key={index}
                                />
                            ),
                        )}
                    </div>
                </Sidebar>
                <main className="flex min-h-0 min-w-0 flex-col">
                    <Topbar>{t("common.loading")}</Topbar>
                    <div className="grid min-h-0 flex-1 grid-cols-[min(var(--list-w),42%)_minmax(0,1fr)] gap-(--workspace-gap) p-(--workspace-pad) max-[861px]:grid-cols-[minmax(0,1fr)]">
                        <Panel variant="list">
                            <RecordingListSkeleton />
                        </Panel>
                        <Panel className="max-[861px]:hidden">
                            <PanelHeader>
                                <Skeleton className="h-8 w-60" />
                            </PanelHeader>
                            <PanelScroll>
                                <div className="px-5 pt-4">
                                    <TranscriptSkeleton
                                        label={t(
                                            "transcriptionPanel.transcriptLoading",
                                        )}
                                    />
                                </div>
                            </PanelScroll>
                        </Panel>
                    </div>
                </main>
            </div>
        </section>
    );
}
