import { and, eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { db } from "@/db";
import { userSettings } from "@/db/schema/core";
import { recordings } from "@/db/schema/library";
import { transcriptions } from "@/db/schema/transcripts";
import { recordingSpeakers } from "@/db/schema/voiceprints";
import { decrypt } from "@/lib/encryption";
import { isConnectionNeverEstablished } from "@/lib/platform/network-errors";
import { resolveVoScriptSpeakerBoundsFromStoredSettings } from "@/lib/settings/voscript-provider-settings";
import { createUserStorageProvider } from "@/lib/storage/factory";
import {
    createTranscriptionProvider,
    inferProviderType,
    VstreamTranscriptionError,
} from "@/lib/transcription/providers";
import type {
    TranscriptionOptions,
    TranscriptionProvider,
    TranscriptionResult,
} from "@/lib/transcription/providers/types";
import { readTranscriptionErrorStatus } from "@/lib/transcription/public-job";
import { mergeSpeakerMaps } from "@/lib/transcription/voice-transcribe-metadata";
import { getDefaultTranscriptionCredential } from "@/server/modules/api-credentials/default-transcription";
import { writeRecordingTitleToSource } from "@/server/modules/data-sources";
import {
    enqueueSearchIndexJob,
    replaceTranscriptSegmentsForTranscription,
} from "@/server/modules/search/indexer";
import {
    getConfiguredPrivateTranscriptionBaseUrl,
    getConfiguredTranscriptionEngine,
    getTranscriptionRuntimeSettingsForUser,
    type TranscriptionRuntimeSettings,
} from "@/server/modules/settings";
import { syncRecordingSpeakers } from "@/server/modules/speakers/speaker-review";
import { generateTitleFromTranscription } from "@/server/modules/title-generation/generate-title";
import {
    findVoiceTranscribeCredential,
    getDecryptedVoiceTranscribeApiKey,
    getVoiceTranscribeCredentials,
} from "@/server/modules/voice-transcribe/credentials";
import {
    persistTranscriptionWordsArtifact,
    splitVoiceTranscribePayloadWords,
} from "./word-artifacts";

const PRIVATE_TRANSCRIPTION_MODEL =
    "faster-whisper-large-v3+pyannote-3.1+ecapa";
const VSTREAM_TRANSCRIPTION_MODEL = "vstream";

export { PRIVATE_TRANSCRIPTION_MODEL, VSTREAM_TRANSCRIPTION_MODEL };

function formatTitleGenerationMetadata(recording: {
    startTime: Date;
    filename: string;
}) {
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

export function normalizeTranscriptionError(error: unknown) {
    if (!(error instanceof Error)) {
        return "Transcription failed";
    }

    if (error.message.includes("`np.NaN` was removed")) {
        return "Private transcription service failed on the remote host because it is running with an incompatible NumPy 2.x build. Redeploy the voice-transcribe service with numpy<2.0.";
    }

    return error.message;
}

type PrivateTranscriptionSettings = Pick<
    TranscriptionRuntimeSettings,
    | "defaultTranscriptionLanguage"
    | "speakerDiarization"
    | "diarizationSpeakers"
    | "privateTranscriptionMinSpeakers"
    | "privateTranscriptionMaxSpeakers"
    | "privateTranscriptionDenoiseModel"
    | "privateTranscriptionSnrThreshold"
    | "privateTranscriptionNoRepeatNgramSize"
>;

export function buildPrivateTranscriptionOptions(params: {
    settings: PrivateTranscriptionSettings | null;
    model: string;
    audioPath?: string;
}): TranscriptionOptions {
    const { settings, model, audioPath } = params;
    const { minSpeakers, maxSpeakers } =
        resolveVoScriptSpeakerBoundsFromStoredSettings(settings);
    const noRepeatNgramSize =
        typeof settings?.privateTranscriptionNoRepeatNgramSize === "number" &&
        Number.isFinite(settings.privateTranscriptionNoRepeatNgramSize) &&
        settings.privateTranscriptionNoRepeatNgramSize >= 3
            ? settings.privateTranscriptionNoRepeatNgramSize
            : undefined;

    return {
        language: settings?.defaultTranscriptionLanguage || undefined,
        model,
        minSpeakers,
        maxSpeakers,
        denoiseModel: settings?.privateTranscriptionDenoiseModel || "none",
        snrThreshold: settings?.privateTranscriptionSnrThreshold ?? undefined,
        noRepeatNgramSize,
        audioPath,
    };
}

export async function persistTranscriptionResult(params: {
    userId: string;
    recordingId: string;
    result: TranscriptionResult;
    providerName: string;
    model: string;
    /** Stops between shard writes once the caller no longer owns the job. */
    signal?: AbortSignal;
    /**
     * Re-checks job ownership before each shard write, so a stalled worker
     * whose claim moved on stops instead of overwriting newer results.
     */
    isOwned?: () => Promise<boolean>;
    /** Title generation calls an external model; replays that already ran it skip it. */
    generateTitle?: boolean;
}) {
    const { userId, recordingId, result, providerName, model, signal } = params;
    const ensureStillOwned = async () => {
        signal?.throwIfAborted();
        if (params.isOwned && !(await params.isOwned())) {
            throw new Error("Transcription claim lost before shard write");
        }
    };

    const [recording, existingTranscription, settings] = await Promise.all([
        db
            .select()
            .from(recordings)
            .where(
                and(
                    eq(recordings.id, recordingId),
                    eq(recordings.userId, userId),
                ),
            )
            .limit(1)
            .then((rows) => rows[0] ?? null),
        db
            .select()
            .from(transcriptions)
            .where(eq(transcriptions.recordingId, recordingId))
            .limit(1)
            .then((rows) => rows[0] ?? null),
        db
            .select()
            .from(userSettings)
            .where(eq(userSettings.userId, userId))
            .limit(1)
            .then((rows) => rows[0] ?? null),
    ]);

    if (!recording) {
        throw new Error("Recording not found");
    }

    const transcriptionText = result.text;
    const detectedLanguage = result.detectedLanguage;
    const isVstream = providerName === "vstream";
    const { sanitizedPayload, wordsArtifact } = isVstream
        ? { sanitizedPayload: null, wordsArtifact: null }
        : splitVoiceTranscribePayloadWords(result.providerPayload);
    const speakerMap = isVstream
        ? null
        : mergeSpeakerMaps(
              existingTranscription?.speakerMap ?? null,
              result.providerPayload,
          );
    const autoGenerateTitle =
        params.generateTitle !== false && (settings?.autoGenerateTitle ?? true);
    let transcriptionId = existingTranscription?.id ?? nanoid();

    await ensureStillOwned();
    if (existingTranscription) {
        await db
            .update(transcriptions)
            .set({
                text: transcriptionText,
                detectedLanguage,
                transcriptionType: "server",
                provider: providerName,
                model,
                providerJobId: result.providerJobId ?? null,
                // Saved names are never rewritten for speaker-capable engines;
                // vstream carries no speaker identities so stale maps are cleared.
                speakerMap: isVstream
                    ? null
                    : existingTranscription.speakerMap
                      ? undefined
                      : speakerMap,
                providerPayload: sanitizedPayload ?? null,
            })
            .where(eq(transcriptions.id, existingTranscription.id));
    } else {
        const values = {
            text: transcriptionText,
            detectedLanguage,
            transcriptionType: "server",
            provider: providerName,
            model,
            providerJobId: result.providerJobId ?? null,
            speakerMap,
            providerPayload: sanitizedPayload ?? null,
        };
        // A concurrent finalization may have inserted the row meanwhile;
        // converge on it instead of failing on the unique recording index.
        const [saved] = await db
            .insert(transcriptions)
            .values({ id: transcriptionId, recordingId, userId, ...values })
            .onConflictDoUpdate({
                target: transcriptions.recordingId,
                // Keep the stored speaker map for speaker-capable engines;
                // clear it when converging on a speakerless vstream result.
                set: {
                    ...values,
                    speakerMap: isVstream ? null : undefined,
                },
            })
            .returning({ id: transcriptions.id });
        transcriptionId = saved?.id ?? transcriptionId;
    }

    await ensureStillOwned();
    await replaceTranscriptSegmentsForTranscription({
        userId,
        recordingId,
        transcriptionId,
        transcriptOrigin: "local",
        text: transcriptionText,
        providerPayload: sanitizedPayload ?? null,
    });

    await ensureStillOwned();
    await persistTranscriptionWordsArtifact({
        transcriptionId,
        recordingId,
        userId,
        providerJobId: result.providerJobId ?? null,
        payload: wordsArtifact,
    });

    if (isVstream) {
        await ensureStillOwned();
        await db
            .delete(recordingSpeakers)
            .where(
                and(
                    eq(recordingSpeakers.recordingId, recordingId),
                    eq(recordingSpeakers.userId, userId),
                ),
            );
    } else {
        await ensureStillOwned();
        await syncRecordingSpeakers({
            userId,
            recordingId,
            transcriptText: transcriptionText,
            speakerSegments: result.speakerSegments,
        });
    }

    await ensureStillOwned();
    if (autoGenerateTitle && transcriptionText.trim()) {
        try {
            const generatedTitle = await generateTitleFromTranscription(
                userId,
                transcriptionText,
                formatTitleGenerationMetadata(recording),
            );

            if (generatedTitle) {
                // The title model can be slow; re-check before writing.
                await ensureStillOwned();
                await db
                    .update(recordings)
                    .set({
                        filename: generatedTitle,
                        updatedAt: new Date(),
                    })
                    .where(eq(recordings.id, recordingId));
                // The transcript job queued above may already have indexed
                // the previous title.
                await enqueueSearchIndexJob({
                    userId,
                    entityType: "recording",
                    entityId: recordingId,
                });

                await writeRecordingTitleToSource({
                    userId,
                    recording,
                    title: generatedTitle,
                }).catch((error) => {
                    console.error(
                        "Failed to sync generated title to source:",
                        error,
                    );
                });
            }
        } catch (error) {
            console.error("Failed to generate title:", error);
        }
    }
}

export type FallbackTranscriptionOutcome =
    | { kind: "skipped" }
    | { kind: "failed"; error: string; uncertain: boolean }
    | {
          kind: "completed";
          result: TranscriptionResult;
          providerName: string;
          model: string;
      };

// Gateway and request timeouts do not prove the upstream skipped the work.
const AMBIGUOUS_HTTP_STATUSES = new Set([408, 502, 504]);

function readHttpStatus(error: Error) {
    const status = (error as Error & { status?: unknown }).status;
    if (typeof status === "number") {
        return status;
    }
    return readTranscriptionErrorStatus(error.message);
}

// A provider failure is definitive only when the provider answered with a
// conclusive HTTP status or no connection was made, so nothing was
// sent. Any other failure (reset, timeout, abort) leaves the outcome unknown.
export function isDefinitiveProviderFailure(error: unknown) {
    if (!(error instanceof Error)) {
        return false;
    }

    if (error instanceof VstreamTranscriptionError) {
        return true;
    }

    const status = readHttpStatus(error);
    if (status !== null) {
        return !AMBIGUOUS_HTTP_STATUSES.has(status);
    }

    return isConnectionNeverEstablished(error);
}

/**
 * Runs the configured provider for one recording without persisting the
 * result; the job worker records it in the finalization outbox first.
 */
export async function transcribeRecording(
    userId: string,
    recordingId: string,
    options?: { force?: boolean; signal?: AbortSignal },
): Promise<FallbackTranscriptionOutcome> {
    let dispatched = false;
    try {
        const [recording] = await db
            .select()
            .from(recordings)
            .where(
                and(
                    eq(recordings.id, recordingId),
                    eq(recordings.userId, userId),
                ),
            )
            .limit(1);

        if (!recording) {
            return {
                kind: "failed",
                error: "Recording not found",
                uncertain: false,
            };
        }

        const [existingTranscription] = await db
            .select()
            .from(transcriptions)
            .where(eq(transcriptions.recordingId, recordingId))
            .limit(1);

        if (existingTranscription?.text && !options?.force) {
            return { kind: "skipped" };
        }

        const settings = await getTranscriptionRuntimeSettingsForUser(userId);
        const transcriptionEngine = getConfiguredTranscriptionEngine(settings);
        const privateTranscriptionBaseUrl =
            getConfiguredPrivateTranscriptionBaseUrl(settings);
        const defaultLanguage =
            settings?.defaultTranscriptionLanguage || undefined;
        let effectiveProviderName = "voice-transcribe";
        let effectiveModel = PRIVATE_TRANSCRIPTION_MODEL;
        let provider: TranscriptionProvider;

        if (transcriptionEngine === "vstream") {
            effectiveProviderName = "vstream";
            effectiveModel = VSTREAM_TRANSCRIPTION_MODEL;
            provider = createTranscriptionProvider(
                "vstream",
                "",
                settings?.vstreamModuleSpecifier?.trim() || undefined,
            );
        } else if (privateTranscriptionBaseUrl) {
            const voiceTranscribeCredentials =
                await getVoiceTranscribeCredentials(userId);
            const matchedVoiceTranscribeCredential =
                findVoiceTranscribeCredential(
                    voiceTranscribeCredentials,
                    privateTranscriptionBaseUrl,
                );
            const privateApiKey =
                getDecryptedVoiceTranscribeApiKey(
                    matchedVoiceTranscribeCredential,
                ) ?? "";
            provider = createTranscriptionProvider(
                "voice-transcribe",
                privateApiKey,
                privateTranscriptionBaseUrl,
            );
        } else {
            const credentials = await getDefaultTranscriptionCredential(userId);

            if (!credentials) {
                return {
                    kind: "failed",
                    error: "No transcription API configured",
                    uncertain: false,
                };
            }

            const apiKey = decrypt(credentials.apiKey);
            effectiveProviderName = credentials.provider;
            effectiveModel = credentials.defaultModel || "whisper-1";
            const providerType = inferProviderType(
                credentials.provider,
                credentials.baseUrl,
            );
            provider = createTranscriptionProvider(
                providerType,
                apiKey,
                credentials.baseUrl || undefined,
            );
        }

        const storage = await createUserStorageProvider(userId);
        const audioBuffer = await storage.downloadFile(recording.storagePath);
        const transcriptionOptions =
            transcriptionEngine !== "vstream" && privateTranscriptionBaseUrl
                ? buildPrivateTranscriptionOptions({
                      settings,
                      model: effectiveModel,
                  })
                : ({
                      language: defaultLanguage,
                      model: effectiveModel,
                  } satisfies TranscriptionOptions);

        dispatched = true;
        const result: TranscriptionResult = await provider.transcribe(
            audioBuffer,
            recording.filename,
            { ...transcriptionOptions, signal: options?.signal },
        );

        return {
            kind: "completed",
            result,
            providerName: effectiveProviderName,
            model: effectiveModel,
        };
    } catch (error) {
        console.error("Error transcribing recording:", error);
        return {
            kind: "failed",
            error: normalizeTranscriptionError(error),
            uncertain:
                dispatched &&
                (options?.signal?.aborted === true ||
                    !isDefinitiveProviderFailure(error)),
        };
    }
}
