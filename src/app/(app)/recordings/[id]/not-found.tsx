"use client";

import { Mic } from "lucide-react";
import Link from "next/link";
import { useLanguage } from "@/components/language-provider";
import { Button } from "@/components/ui/button";
import { RouteChrome, RouteMessage } from "../../route-chrome";

export default function RecordingNotFound() {
    const { t } = useLanguage();
    return (
        <RouteChrome
            current={t("appShell.recordingMissingTitle")}
            data-shell="recording-route-empty"
        >
            <RouteMessage
                actions={
                    <Button asChild>
                        <Link href="/dashboard">
                            {t("appShell.backToWorkspace")}
                        </Link>
                    </Button>
                }
                description={t("appShell.recordingMissingDescription")}
                icon={<Mic />}
                title={t("appShell.recordingMissing")}
            />
        </RouteChrome>
    );
}
