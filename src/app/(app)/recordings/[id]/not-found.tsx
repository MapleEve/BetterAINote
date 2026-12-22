"use client";

import { Music2 } from "lucide-react";
import Link from "next/link";
import { useLanguage } from "@/components/language-provider";
import { Button } from "@/components/ui/button";
import { Empty } from "@/components/ui/empty";
import {
    RouteFallbackChrome,
    RouteFallbackEmptyState,
} from "../../route-chrome";

export default function RecordingNotFound() {
    const { t } = useLanguage();
    return (
        <RouteFallbackChrome
            current={t("appShell.recordingMissingTitle")}
            data-panel="route-workspace"
            data-shell="recording-route-empty"
            workspaceVariant="single"
        >
            <RouteFallbackEmptyState
                data-empty="true"
                data-panel="recording-route-empty-detail"
                contentPanel={<Empty data-panel="recording-route-empty" />}
                title={
                    <span data-part="recording-route-empty-title">
                        {t("appShell.recordingMissing")}
                    </span>
                }
                description={
                    <span data-part="recording-route-empty-description">
                        {t("appShell.recordingMissingDescription")}
                    </span>
                }
                icon={
                    <span
                        className="contents"
                        data-part="recording-route-empty-icon"
                    >
                        <Music2 aria-hidden="true" focusable="false" />
                    </span>
                }
                actions={
                    <Button asChild variant="default" size="default">
                        <Link href="/dashboard">
                            {t("appShell.backToWorkspace")}
                        </Link>
                    </Button>
                }
            />
        </RouteFallbackChrome>
    );
}
