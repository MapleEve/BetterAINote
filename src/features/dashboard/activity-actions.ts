import { toast } from "sonner";
import type {
    ActivityActionState,
    ActivityItem,
} from "@/features/dashboard/components/activity-items";
import type { Translator } from "@/features/dashboard/translator";

/** What the buttons of a notice and opening it do. */
export function activityActions({
    listedIds,
    openRecording,
    locateRecording,
    dismiss,
    closePanel,
    sync,
    openSourceSettings,
    canRetranscribe,
    markUnavailable,
    retranscribe,
    setActionState,
    t,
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
    canRetranscribe: (recordingId: string) => boolean;
    markUnavailable: (recordingId: string) => void;
    /** Says whether a run is now queued or running. */
    retranscribe: (recordingId: string) => Promise<boolean>;
    /** What the button of the entry shows. */
    setActionState: (itemId: string, state: ActivityActionState) => void;
    t: Translator;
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

    async function retry(item: ActivityItem, recordingId: string) {
        if (!canRetranscribe(recordingId)) {
            markUnavailable(recordingId);
            toast.error(t("recordingDetail.retx.noAudio"));
            return;
        }
        setActionState(item.id, "busy");
        const queued = await retranscribe(recordingId);
        setActionState(item.id, queued ? "done" : "error");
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
            await retry(item, item.recordingId);
            return;
        }
        open(item);
    }

    return { open, run };
}
