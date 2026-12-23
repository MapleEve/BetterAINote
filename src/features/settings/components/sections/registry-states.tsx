import { AlertCircle, UserRound } from "lucide-react";
import type { ReactNode } from "react";
import { SettingsButton } from "@/components/business/settings-actions";
import { SpeakerProfileListSkeleton } from "@/components/business/speaker-profile-row";
import { EmptyState } from "@/components/ui/empty-state";

/** Loading, failed and empty states shared by speakers and voiceprints. */
export function RegistryStates({
    children,
    emptyHint,
    emptyTitle,
    error,
    errorTitle,
    isEmpty,
    isLoading,
    loadingLabel,
    onRetry,
    retryLabel,
}: {
    children: ReactNode;
    emptyHint: string;
    emptyTitle: string;
    error: string | null;
    errorTitle: string;
    isEmpty: boolean;
    isLoading: boolean;
    loadingLabel: string;
    onRetry: () => void;
    retryLabel: string;
}) {
    if (isLoading && isEmpty) {
        return <SpeakerProfileListSkeleton label={loadingLabel} />;
    }
    if (error) {
        return (
            <EmptyState
                actions={
                    <SettingsButton onClick={onRetry}>
                        {retryLabel}
                    </SettingsButton>
                }
                description={error}
                icon={<AlertCircle />}
                role="alert"
                title={errorTitle}
                tone="danger"
                className="m-0"
                variant="inset"
            />
        );
    }
    if (isEmpty) {
        return (
            <EmptyState
                description={emptyHint}
                icon={<UserRound />}
                role="status"
                title={emptyTitle}
                className="m-0"
                variant="inset"
            />
        );
    }
    return children;
}
