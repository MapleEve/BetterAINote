"use client";

import { useLanguage } from "@/components/language-provider";
import {
    RouteChrome,
    RouteDetailLoading,
    RouteListLoading,
} from "../route-chrome";

/** The workbench before its data is there, in the same places. */
export default function DashboardLoading() {
    const { t } = useLanguage();
    return (
        <RouteChrome
            aria-label={t("appShell.loadingDashboard")}
            busy
            current={t("common.loading")}
            ownsTitlebar
            split
        >
            <RouteListLoading />
            <RouteDetailLoading label={t("appShell.loadingDashboard")} />
        </RouteChrome>
    );
}
