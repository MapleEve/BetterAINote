"use client";

import { Mic } from "lucide-react";
import Link from "next/link";
import { useLanguage } from "@/components/language-provider";
import { Button } from "@/components/ui/button";
import { RouteChrome, RouteMessage } from "../../route-chrome";

export default function RecordingError({ reset }: { reset: () => void }) {
    const { t } = useLanguage();
    return (
        <RouteChrome
            current={t("appShell.recordingErrorTitle")}
            data-shell="recording-route-error"
        >
            <RouteMessage
                actions={
                    <>
                        <Button onClick={reset} type="button">
                            {t("common.retry")}
                        </Button>
                        <Button asChild variant="ghost">
                            <Link href="/dashboard">
                                {t("appShell.backToWorkspace")}
                            </Link>
                        </Button>
                    </>
                }
                description={t("appShell.recordingErrorDescription")}
                icon={<Mic />}
                title={t("appShell.loadFailed")}
            />
        </RouteChrome>
    );
}
