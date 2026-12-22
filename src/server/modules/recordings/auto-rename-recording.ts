import { eq } from "drizzle-orm";
import { db } from "@/db";
import { transcriptions } from "@/db/schema/transcripts";
import { generateTitleForTranscription } from "@/server/modules/title-generation/generate-title";
import {
    applyRecordingRename,
    assertRecordingCanRenameLocally,
    findOwnedRecordingForRename,
    RecordingRenameError,
    type RenameableRecording,
} from "./rename-shared";

function formatTitleGenerationMetadata(
    recording: Pick<RenameableRecording, "startTime" | "filename">,
) {
    const dateFormatter = new Intl.DateTimeFormat("en-CA", {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    });
    const timeFormatter = new Intl.DateTimeFormat("en-GB", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
    });

    return {
        recordingDate: dateFormatter.format(recording.startTime),
        recordingTime: timeFormatter
            .format(recording.startTime)
            .replace(":", ""),
        currentFilename: recording.filename,
    };
}

export async function autoRenameRecording(
    userId: string,
    recordingId: string,
    options: { apply?: boolean } = {},
) {
    const recording = await findOwnedRecordingForRename(userId, recordingId);

    if (!recording) {
        throw new RecordingRenameError("Recording not found", 404);
    }

    assertRecordingCanRenameLocally(recording);

    const [transcription] = await db
        .select({
            text: transcriptions.text,
        })
        .from(transcriptions)
        .where(eq(transcriptions.recordingId, recording.id))
        .limit(1);

    if (!transcription?.text?.trim()) {
        throw new RecordingRenameError(
            "No transcript available for AI rename",
            400,
            "transcript-missing",
        );
    }

    const generated = await generateTitleForTranscription(
        userId,
        transcription.text,
        formatTitleGenerationMetadata(recording),
    );

    if (generated.status === "unconfigured") {
        throw new RecordingRenameError(
            "AI rename service is not configured",
            409,
            "title-generation-unavailable",
        );
    }

    if (generated.status !== "generated") {
        throw new RecordingRenameError(
            "Failed to generate filename",
            502,
            "title-generation-failed",
        );
    }

    const title = generated.title;

    const shouldApply = options.apply ?? true;
    if (shouldApply) {
        await applyRecordingRename({
            userId,
            recording,
            title,
        });
    }

    return {
        filename: title,
        applied: shouldApply,
    };
}
