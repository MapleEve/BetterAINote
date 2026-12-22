import { useCallback } from "react";
import { toast } from "sonner";
import { useLanguage } from "@/components/language-provider";
import { useConfirmDialog } from "@/components/ui/confirm-dialog";
import { deleteLocalRecording } from "@/services/recordings";

/**
 * Asks for confirmation and deletes a recording's local copy. Failures stay in
 * the dialog, where they can be retried. Resolves to true once the recording
 * is gone, even if some of its files are still being cleaned up.
 */
export function useDeleteLocalRecording() {
    const confirm = useConfirmDialog();
    const { t } = useLanguage();

    return useCallback(
        async (recording: { id: string; upstreamDeleted: boolean }) => {
            let removed = false;
            const completed = await confirm({
                title: t("recordingDetail.delete.title"),
                description: recording.upstreamDeleted
                    ? t("recordingDetail.delete.description")
                    : t("recordingDetail.delete.localOnlyDescription"),
                warning: t("recordingDetail.delete.warning"),
                confirmLabel: t("recordingDetail.delete.confirm"),
                retryLabel: t("recordingDetail.delete.retry"),
                cancelLabel: t("common.cancel"),
                surface: "recording-retranscribe",
                onConfirm: async () => {
                    const failure = await deleteLocalRecording(recording.id);
                    if (!failure || failure === "cleanup-pending") {
                        removed = true;
                    }
                    return failure
                        ? t(`recordingDetail.delete.errors.${failure}`)
                        : null;
                },
            });
            if (completed) {
                toast.success(t("recordingDetail.delete.success"));
            }
            return removed;
        },
        [confirm, t],
    );
}
