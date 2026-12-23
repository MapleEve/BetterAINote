import type { ActivityItem } from "@/features/dashboard/components/activity-items";

/** What the buttons of a notice and opening it do. */
export function activityActions({
    listedIds,
    openRecording,
    locateRecording,
    dismiss,
    closePanel,
    sync,
    openSourceSettings,
    retranscribe,
}: {
    /** Recordings the list shows now. */
    listedIds: readonly string[];
    openRecording: (recordingId: string) => void;
    /** Opens one that is on another page, the way a search result is. */
    locateRecording: (recordingId: string) => void;
    dismiss: (item: ActivityItem) => void;
    closePanel: () => void;
    sync: () => Promise<void>;
    openSourceSettings: () => void;
    retranscribe: (item: ActivityItem, recordingId: string) => Promise<void>;
}) {
    function open(item: ActivityItem) {
        if (!item.recordingId) return;
        if (item.dismissOnOpen) {
            dismiss(item);
        }
        if (listedIds.includes(item.recordingId)) {
            openRecording(item.recordingId);
        } else {
            locateRecording(item.recordingId);
        }
        closePanel();
    }

    async function run(item: ActivityItem) {
        if (item.action === "sync") {
            await sync();
            return;
        }
        if (item.action === "settings") {
            openSourceSettings();
            return;
        }
        if (item.action === "retry-transcription" && item.recordingId) {
            await retranscribe(item, item.recordingId);
            return;
        }
        open(item);
    }

    return { open, run };
}
