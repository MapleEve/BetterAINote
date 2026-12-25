"use client";

import { MessageSquare, Mic } from "lucide-react";
import type { ComponentProps, ComponentType, Ref } from "react";
import { FavoriteNavItem } from "@/components/business/favorite-nav-item";
import { Sidebar, SidebarSection } from "@/components/business/sidebar";
import { SourceRow } from "@/components/business/source-row";
import { SyncPill } from "@/components/business/sync-pill";
import { TagGlyph } from "@/components/icons/glyphs";
import { useLanguage } from "@/components/language-provider";
import { Scrim } from "@/components/ui/scrim";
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

const FAVORITES: {
    value: DashboardFavoriteFilter;
    icon: ComponentType<{ "aria-hidden": "true" }>;
}[] = [
    { value: "all", icon: Mic },
    { value: "transcribed", icon: MessageSquare },
    { value: "tags", icon: TagGlyph },
];

type DashboardSidebarProps = {
    /** Whether the sidebar is open as a modal drawer on a narrow page. */
    drawerOpen: boolean;
    /** Whether it shows as its icons only. */
    folded: boolean;
    drawerRef: Ref<HTMLElement>;
    onCloseDrawer: () => void;
    sync: Pick<
        ComponentProps<typeof SyncPill>,
        "busy" | "detail" | "state" | "title"
    > & { onSync: () => void };
    favorites: {
        selected: DashboardFavoriteFilter;
        counts?: Partial<Record<DashboardFavoriteFilter, number>>;
        onSelect: (value: DashboardFavoriteFilter) => void;
    };
    sources: {
        rows: SourceRowModel[];
        loadFailed: boolean;
        onSelect: (key: SourceRowModel["key"]) => void;
        onOpenSettings: (key: SourceRowModel["key"]) => void;
    };
};

/** Favorites, sources and the sync status; a drawer on a narrow page. */
export function DashboardSidebar({
    drawerOpen,
    folded,
    drawerRef,
    onCloseDrawer,
    sync,
    favorites,
    sources,
}: DashboardSidebarProps) {
    const { t } = useLanguage();
    return (
        <>
            <Sidebar
                aria-label={
                    drawerOpen
                        ? t("recordingDetail.shell.recordingFilters")
                        : undefined
                }
                aria-modal={drawerOpen ? true : undefined}
                className="max-[861px]:hidden max-[861px]:group-data-[drawer-state=open]/dashboard-workstation:fixed max-[861px]:group-data-[drawer-state=open]/dashboard-workstation:inset-y-0 max-[861px]:group-data-[drawer-state=open]/dashboard-workstation:left-0 max-[861px]:group-data-[drawer-state=open]/dashboard-workstation:z-(--z-drawer) max-[861px]:group-data-[drawer-state=open]/dashboard-workstation:flex max-[861px]:group-data-[drawer-state=open]/dashboard-workstation:w-[min(320px,calc(100vw-32px))]"
                collapsed={folded}
                data-panel="dashboard-sidebar"
                footer={
                    <SyncPill
                        actionLabel={t("recordingDetail.shell.sync")}
                        collapsed={folded}
                        {...sync}
                    />
                }
                navLabel={t("recordingDetail.shell.recordingFilters")}
                ref={drawerRef}
                role={drawerOpen ? "dialog" : undefined}
                subtitle={t("recordingDetail.shell.privateWorkspace")}
                tabIndex={drawerOpen ? -1 : undefined}
            >
                <SidebarSection
                    collapsed={folded}
                    label={t("recordingDetail.shell.favorites")}
                >
                    {FAVORITES.map(({ icon: Icon, value }) => (
                        <FavoriteNavItem
                            collapsed={folded}
                            count={favorites.counts?.[value]}
                            data-control="dashboard-favorite"
                            data-favorite={value}
                            icon={<Icon aria-hidden="true" />}
                            key={value}
                            label={getFavoriteLabel(value, t)}
                            onClick={() => favorites.onSelect(value)}
                            selected={favorites.selected === value}
                            title={
                                folded ? getFavoriteLabel(value, t) : undefined
                            }
                        />
                    ))}
                </SidebarSection>
                <SidebarSection
                    collapsed={folded}
                    data-list="dashboard-sources"
                    error={
                        sources.loadFailed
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
                                                      ? sync.onSync()
                                                      : sources.onOpenSettings(
                                                            item.key,
                                                        ),
                                          }
                                        : null
                                }
                                aria-label={description}
                                collapsed={folded}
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
                                title={folded ? description : undefined}
                            />
                        );
                    })}
                </SidebarSection>
            </Sidebar>

            <Scrim
                aria-label={t("dashboardChrome.closeFilters")}
                className="pointer-events-none z-(--z-drawer-scrim) hidden max-[861px]:group-data-[drawer-state=open]/dashboard-workstation:pointer-events-auto max-[861px]:group-data-[drawer-state=open]/dashboard-workstation:block"
                data-panel="dashboard-drawer-scrim"
                onClick={onCloseDrawer}
            />
        </>
    );
}
