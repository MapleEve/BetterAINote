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

export default function RecordingError({ reset }: { reset: () => void }) {
    const { t } = useLanguage();
    return (
        <RouteFallbackChrome
            current={t("appShell.recordingErrorTitle")}
            data-panel="route-workspace"
            data-shell="recording-route-error"
            workspaceVariant="single"
        >
            <RouteFallbackEmptyState
                data-empty="true"
                data-panel="recording-route-empty-detail"
                contentPanel={<Empty data-panel="recording-route-empty" />}
                title={
                    <span data-part="recording-route-empty-title">
                        {t("appShell.loadFailed")}
                    </span>
                }
                description={
                    <span data-part="recording-route-empty-description">
                        {t("appShell.recordingErrorDescription")}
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
                    <>
                        <Button
                            variant="default"
                            size="default"
                            type="button"
                            onClick={reset}
                        >
                            {t("common.retry")}
                        </Button>
                        <Button asChild variant="ghost" size="default">
                            <Link href="/dashboard">
                                {t("appShell.backToWorkspace")}
                            </Link>
                        </Button>
                    </>
                }
            />
        </RouteFallbackChrome>
    );
}
