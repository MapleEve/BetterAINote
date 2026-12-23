"use client";

import { useLanguage } from "@/components/language-provider";
import {
    RouteChrome,
    RouteDetailLoading,
    RouteListLoading,
} from "../route-chrome";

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
