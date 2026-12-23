"use client";

import { CircleAlert, FileText, Mic, Search } from "lucide-react";
import { useLanguage } from "@/components/language-provider";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";

export type RecordingListEmptyKind =
    | "empty"
    | "error"
    | "no-match"
    | "tag-empty"
    | "timeline-empty";

const TEXT_KEY: Record<RecordingListEmptyKind, string> = {
    empty: "empty",
    error: "error",
    "no-match": "noMatch",
    "tag-empty": "tagEmpty",
    "timeline-empty": "timelineEmpty",
};

const ACTION_KEY: Record<RecordingListEmptyKind, string> = {
    empty: "openDataSources",
    error: "retry",
    "no-match": "clearFilters",
    "tag-empty": "clearTag",
    "timeline-empty": "clearTimeline",
};

const CONTROL: Record<RecordingListEmptyKind, string> = {
    empty: "recording-list-open-data-sources",
    error: "recording-list-retry",
    "no-match": "recording-list-clear-filters",
    "tag-empty": "recording-list-clear-tag",
    "timeline-empty": "recording-list-clear-timeline",
};

function StateIcon({ kind }: { kind: RecordingListEmptyKind }) {
    if (kind === "empty") return <Mic />;
    if (kind === "error") return <CircleAlert />;
    if (kind === "no-match") return <Search />;
    return <FileText />;
}

/** Why the list shows no rows, with the one action that changes that. */
export function RecordingListState({
    kind,
    onAction,
}: {
    kind: RecordingListEmptyKind;
    onAction: () => void;
}) {
    const { t } = useLanguage();
    return (
        <EmptyState
            actions={
                <Button
                    data-control={CONTROL[kind]}
                    onClick={onAction}
                    size="sm"
                    type="button"
                    variant={kind === "empty" ? "primary" : "ghost"}
                >
                    {t(`recordingList.${ACTION_KEY[kind]}`)}
                </Button>
            }
            data-part="recording-list-state"
            data-state={kind}
            description={t(`recordingList.${TEXT_KEY[kind]}Description`)}
            icon={<StateIcon kind={kind} />}
            title={t(`recordingList.${TEXT_KEY[kind]}Title`)}
            tone={kind === "error" ? "danger" : "neutral"}
            variant="inset"
        />
    );
}
