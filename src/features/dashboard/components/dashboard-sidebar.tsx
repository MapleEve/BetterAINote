"use client";

import { MessageSquare, Mic } from "lucide-react";
import type { ComponentType, Ref } from "react";
import { FavoriteNavItem } from "@/components/business/favorite-nav-item";
import { Sidebar, SidebarSection } from "@/components/business/sidebar";
import { SourceRow } from "@/components/business/source-row";
import { SyncPill } from "@/components/business/sync-pill";
import { TagGlyph } from "@/components/icons/glyphs";
import { useLanguage } from "@/components/language-provider";
import {
    type DashboardFavoriteFilter,
    getFavoriteLabel,
} from "@/features/dashboard/filter-state";
import {
    getSourceRowState,
    type SourceRowModel,
    sourceActionKind,
    sourceRowDisabled,
} from "@/features/dashboard/source-filter-state";
import type { useDashboardSync } from "@/features/dashboard/use-dashboard-sync";

const FAVORITES: {
    value: DashboardFavoriteFilter;
    icon: ComponentType<{ "aria-hidden": "true" }>;
}[] = [
    { value: "all", icon: Mic },
    { value: "transcribed", icon: MessageSquare },
    { value: "tags", icon: TagGlyph },
];

type DashboardSidebarProps = {
    collapsed: boolean;
    drawerRef: Ref<HTMLElement>;
    sync: ReturnType<typeof useDashboardSync>;
    favorites: {
        selected: DashboardFavoriteFilter;
        counts?: Partial<Record<DashboardFavoriteFilter, number>>;
        onSelect: (value: DashboardFavoriteFilter) => void;
    };
    sources: {
        rows: SourceRowModel[];
        onSelect: (key: SourceRowModel["key"]) => void;
        onOpenSettings: (key: SourceRowModel["key"]) => void;
    };
};

/** Favorites, sources and the sync status; a drawer on a narrow page. */
export function DashboardSidebar({
    collapsed,
    drawerRef,
    sync,
    favorites,
    sources,
}: DashboardSidebarProps) {
    const { t } = useLanguage();
    const onSync = () => void sync.runManualSync();
    return (
        <>
            <Sidebar
                className="max-[861px]:hidden max-[861px]:group-data-[drawer-state=open]/dashboard-workstation:fixed max-[861px]:group-data-[drawer-state=open]/dashboard-workstation:inset-y-0 max-[861px]:group-data-[drawer-state=open]/dashboard-workstation:left-0 max-[861px]:group-data-[drawer-state=open]/dashboard-workstation:z-(--z-drawer) max-[861px]:group-data-[drawer-state=open]/dashboard-workstation:flex max-[861px]:group-data-[drawer-state=open]/dashboard-workstation:w-[min(320px,calc(100vw-32px))]"
                collapsed={collapsed}
                data-panel="dashboard-sidebar"
                footer={
                    <SyncPill
                        actionLabel={t("recordingDetail.shell.sync")}
                        busy={sync.busy}
                        collapsed={collapsed}
                        detail={sync.pillDetail}
                        onSync={onSync}
                        state={
                            sync.busy
                                ? "syncing"
                                : sync.buttonState === "error"
                                  ? "error"
                                  : sync.autoSyncEnabled
                                    ? "ok"
                                    : "paused"
                        }
                        title={sync.pillTitle}
                    />
                }
                navLabel={t("recordingDetail.shell.recordingFilters")}
                ref={drawerRef}
                subtitle={t("recordingDetail.shell.privateWorkspace")}
            >
                <SidebarSection
                    collapsed={collapsed}
                    label={t("recordingDetail.shell.favorites")}
                >
                    {FAVORITES.map(({ icon: Icon, value }) => (
                        <FavoriteNavItem
                            collapsed={collapsed}
                            count={favorites.counts?.[value]}
                            data-control="dashboard-favorite"
                            data-favorite={value}
                            icon={<Icon aria-hidden="true" />}
                            key={value}
                            label={getFavoriteLabel(value, t)}
                            onClick={() => favorites.onSelect(value)}
                            selected={favorites.selected === value}
                            title={
                                collapsed
                                    ? getFavoriteLabel(value, t)
                                    : undefined
                            }
                        />
                    ))}
                </SidebarSection>
                <SidebarSection
                    collapsed={collapsed}
                    data-list="dashboard-sources"
                    error={
                        sync.dataSourcesFailed
                            ? t("recordingDetail.dataSourcesLoadFailed")
                            : ""
                    }
                    label={t("sourceProviderRows.heading")}
                >
                    {sources.rows.map((item) => {
                        const disabled = sourceRowDisabled(item.status);
                        const kind = sourceActionKind(item.status);
                        const actionLabel = t(
                            kind === "retry"
                                ? "activityOverlay.actions.retry"
                                : kind === "reauth"
                                  ? "sourceProviderRows.badge.expired"
                                  : "sourceProviderRows.badge.connect",
                        );
                        const description = `${item.label} · ${item.statusLabel}`;
                        return (
                            <SourceRow
                                action={
                                    kind
                                        ? {
                                              ariaLabel:
                                                  kind === "retry"
                                                      ? t(
                                                            "sourceFilterStack.retrySync",
                                                        )
                                                      : actionLabel,
                                              kind,
                                              label: actionLabel,
                                              onRun: () =>
                                                  kind === "retry"
                                                      ? onSync()
                                                      : sources.onOpenSettings(
                                                            item.key,
                                                        ),
                                          }
                                        : null
                                }
                                aria-label={description}
                                collapsed={collapsed}
                                count={
                                    item.status === "no-results" || disabled
                                        ? 0
                                        : item.count
                                }
                                data-control="dashboard-source-provider"
                                data-status={item.status}
                                disabled={disabled}
                                key={item.key}
                                label={item.label}
                                onClick={() => sources.onSelect(item.key)}
                                provider={item.key}
                                selected={item.active}
                                state={getSourceRowState(
                                    item.status,
                                    item.active,
                                )}
                                title={collapsed ? description : undefined}
                            />
                        );
                    })}
                </SidebarSection>
            </Sidebar>

            <div
                aria-hidden="true"
                className="pointer-events-none fixed inset-0 z-(--z-drawer-scrim) hidden max-[861px]:block max-[861px]:group-data-[drawer-state=open]/dashboard-workstation:pointer-events-auto"
                data-panel="dashboard-drawer-scrim"
            />
        </>
    );
}
