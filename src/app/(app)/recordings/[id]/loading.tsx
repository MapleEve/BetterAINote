"use client";

import { useLanguage } from "@/components/language-provider";
import { RouteChrome, RouteDetailLoading } from "../../route-chrome";

export default function RecordingLoading() {
    const { t } = useLanguage();
    return (
        <RouteChrome
            aria-label={t("appShell.loadingRecording")}
            busy
            current={t("appShell.recordingLoading")}
        >
            <RouteDetailLoading label={t("appShell.loadingRecording")} />
        </RouteChrome>
    );
}
