"use client";

import { Menu, PanelLeft } from "lucide-react";
import type { Ref } from "react";
import { Breadcrumbs, Topbar } from "@/components/business/topbar";
import { useLanguage } from "@/components/language-provider";
import { IconButton } from "@/components/ui/icon-button";

type DashboardTopbarProps = {
    drawerTriggerRef: Ref<HTMLButtonElement>;
    onOpenDrawer: () => void;
    sidebar: {
        /** What the sidebar shows now. */
        folded: boolean;
        /** What the user chose. */
        collapsed: boolean;
        onToggle: () => void;
    };
    currentTitle: string | null;
    trail: string[];
};

/** The breadcrumbs and the buttons that move the sidebar. */
export function DashboardTopbar({
    drawerTriggerRef,
    onOpenDrawer,
    sidebar,
    currentTitle,
    trail,
}: DashboardTopbarProps) {
    const { t } = useLanguage();
    return (
        <Topbar data-panel="dashboard-topbar">
            <IconButton
                aria-label={t("recordingDetail.shell.openFilters")}
                className="hidden max-[861px]:inline-flex"
                data-control="dashboard-drawer-trigger"
                onClick={onOpenDrawer}
                ref={drawerTriggerRef}
            >
                <Menu aria-hidden="true" />
            </IconButton>
            <IconButton
                aria-expanded={!sidebar.folded}
                aria-label={t("recordingDetail.shell.toggleSidebar")}
                className="max-[1024px]:hidden"
                data-control="sidebar-collapse"
                data-state={sidebar.collapsed ? "collapsed" : "expanded"}
                onClick={sidebar.onToggle}
                raised
                title={t("recordingDetail.shell.toggleSidebar")}
            >
                <PanelLeft aria-hidden="true" />
            </IconButton>
            <Breadcrumbs
                current={currentTitle ?? t("recordingDetail.shell.noSelection")}
                data-part="dashboard-crumbs"
                label={t("recordingDetail.shell.breadcrumbs")}
                trail={trail}
            />
        </Topbar>
    );
}
