import { Check, CircleAlert, X } from "lucide-react";
import type { ReactNode } from "react";

import { Banner, type BannerTone } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Spinner } from "@/components/ui/spinner";

export type RetranscribeState = "queued" | "running" | "failed" | "completed";

const TONE: Record<RetranscribeState, BannerTone> = {
    completed: "ok",
    failed: "err",
    queued: "info",
    running: "info",
};

/** Progress and outcome of transcribing the open recording again. */
export function RetranscribeBanner({
    description,
    dismissLabel,
    onDismiss,
    onRetry,
    retryLabel,
    state,
    title,
}: {
    description: ReactNode;
    dismissLabel: string;
    onDismiss: () => void;
    onRetry: () => void;
    retryLabel: string;
    state: RetranscribeState;
    title: ReactNode;
}) {
    const settled = state === "failed" || state === "completed";
    return (
        <Banner
            actions={
                settled ? (
                    <>
                        {state === "failed" ? (
                            <Button
                                data-control="retry-retranscription"
                                onClick={onRetry}
                                size="sm"
                                type="button"
                                variant="ghost"
                            >
                                {retryLabel}
                            </Button>
                        ) : null}
                        <IconButton
                            aria-label={dismissLabel}
                            data-control="dismiss-retranscription"
                            onClick={onDismiss}
                            size="close"
                        >
                            <X aria-hidden="true" />
                        </IconButton>
                    </>
                ) : null
            }
            aria-live={state === "failed" ? "assertive" : "polite"}
            data-panel="dashboard-retranscription"
            data-retx-state={state}
            description={description}
            icon={
                state === "failed" ? (
                    <CircleAlert />
                ) : state === "completed" ? (
                    <Check />
                ) : (
                    <Spinner size="line" />
                )
            }
            role={state === "failed" ? "alert" : "status"}
            title={title}
            tone={TONE[state]}
            variant="strip"
        />
    );
}
