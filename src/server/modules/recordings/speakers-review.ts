import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { recordings } from "@/db/schema/library";
import { transcriptions } from "@/db/schema/transcripts";
import { recordingSpeakers, speakerProfiles } from "@/db/schema/voiceprints";
import type { VoiceTranscribePayload } from "@/lib/transcription/providers/types";
import { mergeSpeakerMaps } from "@/lib/transcription/voice-transcribe-metadata";
import { VoiceTranscribeHttpError } from "@/lib/voice-transcribe/client";
import {
    getPublicVoiceTranscribeErrorMessage,
    PUBLIC_VOICEPRINT_SERVICE_ERROR,
} from "@/lib/voice-transcribe/public-errors";
import { enqueueSearchIndexJob } from "@/server/modules/search/indexer";
import {
    applySpeakerProfileToRecording,
    buildSpeakerReviewSnapshot,
    createSpeakerProfile,
    SpeakerLabelNotFoundError,
} from "@/server/modules/speakers/speaker-review";
import { getVoiceTranscribeAccessForUser } from "@/server/modules/voice-transcribe/access";
import { findOwnedRecording } from "./ownership";

/** The name could still be saved without registering a voiceprint. */
export const VOICEPRINT_UNAVAILABLE_CODE = "VOICEPRINT_UNAVAILABLE";

export class RecordingSpeakersError extends Error {
    constructor(
        message: string,
        public readonly status: number,
        public readonly code?: typeof VOICEPRINT_UNAVAILABLE_CODE,
    ) {
        super(message);
        this.name = "RecordingSpeakersError";
    }
}

function serializeSpeakerProfile(profile: {
    id: string;
    displayName: string;
    voiceprintRef: string | null;
    hasVoiceprint?: boolean;
}) {
    return {
        id: profile.id,
        displayName: profile.displayName,
        voiceprintRef: profile.voiceprintRef,
        hasVoiceprint:
            typeof profile.hasVoiceprint === "boolean"
                ? profile.hasVoiceprint
                : Boolean(profile.voiceprintRef),
    };
}

async function enqueueSpeakerReviewSearchWrites(input: {
    userId: string;
    recordingId: string;
    profileId: string | null | undefined;
}) {
    const jobs = [
        enqueueSearchIndexJob({
            userId: input.userId,
            entityType: "recording",
            entityId: input.recordingId,
        }),
    ];

    if (input.profileId) {
        jobs.push(
            enqueueSearchIndexJob({
                userId: input.userId,
                entityType: "speaker",
                entityId: input.profileId,
            }),
        );
    }

    await Promise.all(jobs);
}

async function assertOwnedRecording(userId: string, recordingId: string) {
    const recording = await findOwnedRecording(userId, recordingId, {
        id: recordings.id,
        storagePath: recordings.storagePath,
    });

    if (!recording) {
        throw new RecordingSpeakersError("Recording not found", 404);
    }

    return recording;
}

function canEnrollVoiceprint(
    transcription:
        | { provider: string; providerJobId: string | null }
        | undefined,
) {
    return (
        transcription?.provider === "voice-transcribe" &&
        Boolean(transcription.providerJobId?.trim())
    );
}

function sumSpeakerDurations(
    payload: VoiceTranscribePayload | null | undefined,
) {
    const durations = new Map<string, number>();
    for (const segment of payload?.segments ?? []) {
        if (
            typeof segment.start !== "number" ||
            typeof segment.end !== "number" ||
            segment.end < segment.start
        ) {
            continue;
        }
        durations.set(
            segment.speakerLabel,
            (durations.get(segment.speakerLabel) ?? 0) +
                Math.round((segment.end - segment.start) * 1000),
        );
    }
    return durations;
}

/** The saved speaker the voice service recognized for this label, if any. */
function buildSpeakerSuggestion(input: {
    rawLabel: string;
    payload: VoiceTranscribePayload | null | undefined;
    savedSpeakerMap: Record<string, string> | null | undefined;
    profiles: Array<{
        id: string;
        displayName: string;
        voiceprintRef: string | null;
    }>;
}) {
    const match = input.payload?.speakerMap?.[input.rawLabel];
    // A blank saved name records that the user turned this suggestion down.
    if (!match?.matchedId || input.savedSpeakerMap?.[input.rawLabel] === "") {
        return null;
    }

    const matchedName = match.matchedName?.trim() ?? "";
    const profile =
        input.profiles.find(
            (candidate) => candidate.voiceprintRef === match.matchedId,
        ) ??
        input.profiles.find(
            (candidate) =>
                !candidate.voiceprintRef &&
                candidate.displayName === matchedName,
        );
    const name = profile?.displayName ?? matchedName;

    return name
        ? {
              profileId: profile?.id ?? null,
              name,
              voiceprintRef: match.matchedId,
              similarity: match.similarity ?? null,
          }
        : null;
}

function parseRecordingSpeakerUpdateInput(body: unknown) {
    const payload =
        body && typeof body === "object" && !Array.isArray(body)
            ? (body as Record<string, unknown>)
            : {};

    const rawLabels = [
        ...new Set(
            (Array.isArray(payload.rawLabels)
                ? payload.rawLabels
                : [payload.rawLabel]
            )
                .map((label) => (typeof label === "string" ? label.trim() : ""))
                .filter(Boolean),
        ),
    ];
    const profileId =
        typeof payload.profileId === "string" ? payload.profileId : null;
    const profileName =
        typeof payload.profileName === "string"
            ? payload.profileName.trim()
            : "";
    const voiceprintRef =
        typeof payload.voiceprintRef === "string"
            ? payload.voiceprintRef.trim()
            : null;

    if (rawLabels.length === 0) {
        throw new RecordingSpeakersError("rawLabel is required", 400);
    }

    if (profileName.length > 100) {
        throw new RecordingSpeakersError(
            "Speaker names must be 100 characters or fewer",
            400,
        );
    }

    return {
        rawLabels,
        profileId,
        profileName,
        voiceprintRef,
        enrollVoiceprint: payload.enrollVoiceprint !== false,
        dismissSuggestion: payload.dismissSuggestion === true,
    };
}

async function updateSpeakerProfileVoiceprintRef(input: {
    userId: string;
    profileId: string;
    voiceprintRef: string | null;
}) {
    await db
        .update(speakerProfiles)
        .set({
            voiceprintRef: input.voiceprintRef,
            updatedAt: new Date(),
        })
        .where(
            and(
                eq(speakerProfiles.id, input.profileId),
                eq(speakerProfiles.userId, input.userId),
            ),
        );
}

function normalizeVoiceTranscribeError(error: unknown): never {
    console.error("Voiceprint enrollment provider request failed:", error);

    if (error instanceof VoiceTranscribeHttpError) {
        throw new RecordingSpeakersError(
            getPublicVoiceTranscribeErrorMessage(error),
            error.status === 404 ? 404 : 502,
            VOICEPRINT_UNAVAILABLE_CODE,
        );
    }

    // Unreachable host, timeout or a reply that is not VoScript's.
    throw new RecordingSpeakersError(
        PUBLIC_VOICEPRINT_SERVICE_ERROR,
        502,
        VOICEPRINT_UNAVAILABLE_CODE,
    );
}

async function applySpeakerProfile(
    input: Parameters<typeof applySpeakerProfileToRecording>[0],
) {
    try {
        return await applySpeakerProfileToRecording(input);
    } catch (error) {
        if (error instanceof SpeakerLabelNotFoundError) {
            throw new RecordingSpeakersError(error.message, 404);
        }
        throw error;
    }
}

export async function getRecordingSpeakersReview(
    userId: string,
    recordingId: string,
) {
    const recording = await assertOwnedRecording(userId, recordingId);

    const [speakers, profiles, [transcription]] = await Promise.all([
        db
            .select({
                rawLabel: recordingSpeakers.rawLabel,
                matchedProfileId: recordingSpeakers.matchedProfileId,
                sampleSegments: recordingSpeakers.sampleSegments,
                segmentCount: recordingSpeakers.segmentCount,
                updatedAt: recordingSpeakers.updatedAt,
            })
            .from(recordingSpeakers)
            .where(eq(recordingSpeakers.recordingId, recordingId)),
        db
            .select({
                id: speakerProfiles.id,
                displayName: speakerProfiles.displayName,
                voiceprintRef: speakerProfiles.voiceprintRef,
            })
            .from(speakerProfiles)
            .where(eq(speakerProfiles.userId, userId)),
        db
            .select({
                provider: transcriptions.provider,
                providerJobId: transcriptions.providerJobId,
                speakerMap: transcriptions.speakerMap,
                providerPayload: transcriptions.providerPayload,
            })
            .from(transcriptions)
            .where(eq(transcriptions.recordingId, recordingId))
            .limit(1),
    ]);

    const snapshot = buildSpeakerReviewSnapshot({
        speakers,
        profiles,
    });
    const hasAudio = Boolean(recording.storagePath?.trim());
    const shownNames = mergeSpeakerMaps(
        transcription?.speakerMap,
        transcription?.providerPayload,
    );
    const durations = sumSpeakerDurations(transcription?.providerPayload);

    return {
        recordingId,
        reviewBasis: snapshot.reviewBasis,
        rawTranscriptUrl: `/api/recordings/${recordingId}/transcript/raw`,
        speakerTranscriptUrl: `/api/recordings/${recordingId}/transcript/speakers`,
        canEnrollVoiceprint: canEnrollVoiceprint(transcription),
        speakers: snapshot.speakers.map((speaker) => ({
            ...speaker,
            hasPlayableSample: hasAudio && speaker.hasPlayableSample,
            transcriptName: shownNames?.[speaker.rawLabel]?.trim() || null,
            totalDurationMs: durations.get(speaker.rawLabel) ?? null,
            suggestion: speaker.matchedProfileId
                ? null
                : buildSpeakerSuggestion({
                      rawLabel: speaker.rawLabel,
                      payload: transcription?.providerPayload,
                      savedSpeakerMap: transcription?.speakerMap,
                      profiles,
                  }),
        })),
        profiles: snapshot.profiles.map(serializeSpeakerProfile),
    };
}

export async function updateRecordingSpeakerReview(
    userId: string,
    recordingId: string,
    body: unknown,
) {
    const input = parseRecordingSpeakerUpdateInput(body);
    await assertOwnedRecording(userId, recordingId);

    const [[transcription], knownLabels] = await Promise.all([
        db
            .select({
                provider: transcriptions.provider,
                providerJobId: transcriptions.providerJobId,
            })
            .from(transcriptions)
            .where(eq(transcriptions.recordingId, recordingId))
            .limit(1),
        db
            .select({ rawLabel: recordingSpeakers.rawLabel })
            .from(recordingSpeakers)
            .where(
                and(
                    eq(recordingSpeakers.recordingId, recordingId),
                    inArray(recordingSpeakers.rawLabel, input.rawLabels),
                ),
            ),
    ]);

    // Checked before anything is created locally or on the voice service.
    if (knownLabels.length !== input.rawLabels.length) {
        throw new RecordingSpeakersError(
            "Speaker label not found in this recording",
            404,
        );
    }

    if (!input.profileId && !input.profileName) {
        await enqueueSpeakerReviewSearchWrites({
            userId,
            recordingId,
            profileId: null,
        });
        const speakerMap = await applySpeakerProfile({
            recordingId,
            rawLabels: input.rawLabels,
            profileId: null,
            dismissSuggestion: input.dismissSuggestion,
        });

        return {
            success: true as const,
            rawLabel: input.rawLabels[0],
            rawLabels: input.rawLabels,
            profileId: null,
            voiceprintRef: null,
            speakerMap,
        };
    }

    // Typing the name of a saved speaker means that speaker, so its voiceprint
    // is reused rather than replaced.
    const [existingProfile] = await db
        .select({
            id: speakerProfiles.id,
            displayName: speakerProfiles.displayName,
            voiceprintRef: speakerProfiles.voiceprintRef,
        })
        .from(speakerProfiles)
        .where(
            and(
                input.profileId
                    ? eq(speakerProfiles.id, input.profileId)
                    : eq(speakerProfiles.displayName, input.profileName),
                eq(speakerProfiles.userId, userId),
            ),
        )
        .limit(1);

    if (input.profileId && !existingProfile) {
        throw new RecordingSpeakersError("Speaker profile not found", 404);
    }

    let profile = existingProfile;
    const saveVoiceprintRef = async (voiceprintRef: string | null) => {
        if (!profile) {
            profile = await createSpeakerProfile(
                userId,
                input.profileName,
                voiceprintRef,
            );
        } else if (profile.voiceprintRef !== voiceprintRef) {
            await updateSpeakerProfileVoiceprintRef({
                userId,
                profileId: profile.id,
                voiceprintRef,
            });
            profile = { ...profile, voiceprintRef };
        }
        return profile;
    };
    let voiceprintRef =
        existingProfile?.voiceprintRef || input.voiceprintRef || null;

    if (input.enrollVoiceprint && canEnrollVoiceprint(transcription)) {
        const access = await getVoiceTranscribeAccessForUser(userId);

        if (!access.client) {
            throw new RecordingSpeakersError(
                access.reason ||
                    "Private transcription service is not configured",
                409,
                VOICEPRINT_UNAVAILABLE_CODE,
            );
        }

        for (const speakerLabel of input.rawLabels) {
            const { speakerId } = await access.client
                .enrollVoiceprint({
                    transcriptionId: transcription.providerJobId ?? "",
                    speakerLabel,
                    speakerName:
                        existingProfile?.displayName ?? input.profileName,
                    speakerId: voiceprintRef,
                })
                .catch(normalizeVoiceTranscribeError);
            voiceprintRef = speakerId;
            // Saved after every label, so a retry adds to this voiceprint
            // instead of registering the same person again.
            await saveVoiceprintRef(voiceprintRef);
        }
    }

    const { id: resolvedProfileId } = await saveVoiceprintRef(voiceprintRef);

    // Queued before linking: if this fails nothing is linked yet, so saving
    // again repeats the whole change.
    await enqueueSpeakerReviewSearchWrites({
        userId,
        recordingId,
        profileId: resolvedProfileId,
    });
    const speakerMap = await applySpeakerProfile({
        recordingId,
        rawLabels: input.rawLabels,
        profileId: resolvedProfileId,
    });

    return {
        success: true as const,
        rawLabel: input.rawLabels[0],
        rawLabels: input.rawLabels,
        profileId: resolvedProfileId,
        voiceprintRef,
        speakerMap,
    };
}
