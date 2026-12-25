import { beforeEach, describe, expect, it, type Mock, vi } from "vitest";

vi.mock("@/db", () => ({
    db: {
        select: vi.fn(),
        insert: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
    },
}));

vi.mock("@/lib/env", () => ({
    env: {
        ENCRYPTION_KEY:
            "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
    },
}));

vi.mock("@/lib/storage/factory", () => ({
    createUserStorageProvider: vi.fn().mockResolvedValue({
        downloadFile: vi.fn().mockResolvedValue(Buffer.from("audio-data")),
    }),
}));

vi.mock("@/lib/encryption", () => ({
    decrypt: vi.fn((value: string) => `decrypted:${value}`),
}));

vi.mock("openai", () => {
    const MockOpenAI = vi.fn(function MockOpenAI() {
        return {
            audio: {
                transcriptions: {
                    create: vi.fn().mockRejectedValue(new Error("API Error")),
                },
            },
        };
    });
    const toFile = vi.fn(
        async (buffer: unknown, name: string, opts: unknown) =>
            new File([buffer as BlobPart], name, opts as FilePropertyBag),
    );
    return { OpenAI: MockOpenAI, toFile };
});

vi.mock("@/lib/transcription/providers", async (importOriginal) => {
    const actual =
        await importOriginal<typeof import("@/lib/transcription/providers")>();

    return {
        ...actual,
        createTranscriptionProvider: vi.fn(() => ({
            transcribe: vi.fn().mockRejectedValue(new Error("API Error")),
        })),
    };
});

vi.mock("@/server/modules/speakers/speaker-review", () => ({
    syncRecordingSpeakers: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/server/modules/search/indexer", () => ({
    enqueueSearchIndexJob: vi.fn().mockResolvedValue(undefined),
    replaceTranscriptSegmentsForTranscription: vi
        .fn()
        .mockResolvedValue(undefined),
}));

vi.mock("@/server/modules/transcription/word-artifacts", () => ({
    persistTranscriptionWordsArtifact: vi.fn().mockResolvedValue(undefined),
    splitVoiceTranscribePayloadWords: vi.fn(() => ({
        sanitizedPayload: null,
        wordsArtifact: null,
    })),
}));

vi.mock("@/server/modules/title-generation/generate-title", () => ({
    generateTitleFromTranscription: vi.fn().mockResolvedValue(null),
}));

import { db } from "@/db";
import { recordingSpeakers } from "@/db/schema/voiceprints";
import {
    createTranscriptionProvider,
    VstreamTranscriptionError,
} from "@/lib/transcription/providers";
import { replaceTranscriptSegmentsForTranscription } from "@/server/modules/search/indexer";
import { syncRecordingSpeakers } from "@/server/modules/speakers/speaker-review";
import { generateTitleFromTranscription } from "@/server/modules/title-generation/generate-title";
import {
    buildPrivateTranscriptionOptions,
    isDefinitiveProviderFailure,
    persistTranscriptionResult,
    transcribeRecording,
} from "@/server/modules/transcription/transcribe-recording";

describe("Transcription", () => {
    const mockUserId = "user-123";
    const mockRecordingId = "rec-456";

    beforeEach(() => {
        vi.clearAllMocks();
    });

    describe("transcribeRecording", () => {
        it("builds full voscript request config from user settings", () => {
            expect(
                buildPrivateTranscriptionOptions({
                    settings: {
                        defaultTranscriptionLanguage: "en",
                        privateTranscriptionMinSpeakers: 1,
                        privateTranscriptionMaxSpeakers: 4,
                        privateTranscriptionDenoiseModel: "deepfilternet",
                        privateTranscriptionSnrThreshold: 9.5,
                        privateTranscriptionNoRepeatNgramSize: 4,
                    } as never,
                    model: "voice-transcribe:whisper-large-v3+pyannote-3.1",
                    audioPath: "/tmp/audio.wav",
                }),
            ).toEqual({
                language: "en",
                model: "voice-transcribe:whisper-large-v3+pyannote-3.1",
                minSpeakers: 1,
                maxSpeakers: 4,
                denoiseModel: "deepfilternet",
                snrThreshold: 9.5,
                noRepeatNgramSize: 4,
                audioPath: "/tmp/audio.wav",
            });
        });

        it("omits language when auto-detect is selected", () => {
            expect(
                buildPrivateTranscriptionOptions({
                    settings: {
                        defaultTranscriptionLanguage: null,
                        privateTranscriptionMinSpeakers: 0,
                        privateTranscriptionMaxSpeakers: 0,
                        privateTranscriptionDenoiseModel: "none",
                        privateTranscriptionSnrThreshold: null,
                        privateTranscriptionNoRepeatNgramSize: 0,
                    } as never,
                    model: "voice-transcribe:whisper-large-v3+pyannote-3.1",
                }),
            ).toMatchObject({
                language: undefined,
                model: "voice-transcribe:whisper-large-v3+pyannote-3.1",
                minSpeakers: undefined,
                maxSpeakers: undefined,
                noRepeatNgramSize: undefined,
            });
        });

        it("falls back to legacy shared diarization when dedicated voscript bounds are unset", () => {
            expect(
                buildPrivateTranscriptionOptions({
                    settings: {
                        defaultTranscriptionLanguage: "en",
                        speakerDiarization: true,
                        diarizationSpeakers: 3,
                        privateTranscriptionMinSpeakers: 0,
                        privateTranscriptionMaxSpeakers: 0,
                        privateTranscriptionDenoiseModel: "none",
                        privateTranscriptionSnrThreshold: null,
                        privateTranscriptionNoRepeatNgramSize: 0,
                    } as never,
                    model: "voice-transcribe:whisper-large-v3+pyannote-3.1",
                }),
            ).toMatchObject({
                minSpeakers: 3,
                maxSpeakers: 3,
            });
        });

        it("should return error when recording not found", async () => {
            (db.select as Mock).mockReturnValue({
                from: vi.fn().mockReturnValue({
                    where: vi.fn().mockReturnValue({
                        limit: vi.fn().mockResolvedValue([]),
                    }),
                }),
            });

            const result = await transcribeRecording(
                mockUserId,
                mockRecordingId,
            );

            expect(result).toEqual({
                kind: "failed",
                error: "Recording not found",
                uncertain: false,
            });
        });

        it("should return success when transcription already exists", async () => {
            (db.select as Mock)
                .mockReturnValueOnce({
                    from: vi.fn().mockReturnValue({
                        where: vi.fn().mockReturnValue({
                            limit: vi.fn().mockResolvedValue([
                                {
                                    id: mockRecordingId,
                                    filename: "test.mp3",
                                },
                            ]),
                        }),
                    }),
                })
                .mockReturnValueOnce({
                    from: vi.fn().mockReturnValue({
                        where: vi.fn().mockReturnValue({
                            limit: vi
                                .fn()
                                .mockResolvedValue([
                                    { id: "trans-1", text: "Existing text" },
                                ]),
                        }),
                    }),
                });

            const result = await transcribeRecording(
                mockUserId,
                mockRecordingId,
            );

            expect(result).toEqual({ kind: "skipped" });
        });

        it("should return error when no API credentials configured", async () => {
            (db.select as Mock)
                .mockReturnValueOnce({
                    from: vi.fn().mockReturnValue({
                        where: vi.fn().mockReturnValue({
                            limit: vi.fn().mockResolvedValue([
                                {
                                    id: mockRecordingId,
                                    filename: "test.mp3",
                                    storagePath: "test.mp3",
                                },
                            ]),
                        }),
                    }),
                })
                .mockReturnValueOnce({
                    from: vi.fn().mockReturnValue({
                        where: vi.fn().mockReturnValue({
                            limit: vi.fn().mockResolvedValue([]),
                        }),
                    }),
                });

            const result = await transcribeRecording(
                mockUserId,
                mockRecordingId,
            );

            expect(result).toEqual({
                kind: "failed",
                error: "No transcription API configured",
                uncertain: false,
            });
        });

        it("uses the VoScript credential stored in api_credentials", async () => {
            (db.select as Mock)
                .mockReturnValueOnce({
                    from: vi.fn().mockReturnValue({
                        where: vi.fn().mockReturnValue({
                            limit: vi.fn().mockResolvedValue([
                                {
                                    id: mockRecordingId,
                                    filename: "test.mp3",
                                    storagePath: "test.mp3",
                                },
                            ]),
                        }),
                    }),
                })
                .mockReturnValueOnce({
                    from: vi.fn().mockReturnValue({
                        where: vi.fn().mockReturnValue({
                            limit: vi.fn().mockResolvedValue([]),
                        }),
                    }),
                })
                .mockReturnValueOnce({
                    from: vi.fn().mockReturnValue({
                        where: vi.fn().mockReturnValue({
                            limit: vi.fn().mockResolvedValue([
                                {
                                    id: "settings-1",
                                    privateTranscriptionBaseUrl:
                                        "http://transcribe.example.test:8780",
                                    defaultTranscriptionLanguage: null,
                                    speakerDiarization: false,
                                    diarizationSpeakers: null,
                                    privateTranscriptionMinSpeakers: 0,
                                    privateTranscriptionMaxSpeakers: 0,
                                    privateTranscriptionDenoiseModel: "none",
                                    privateTranscriptionSnrThreshold: null,
                                },
                            ]),
                        }),
                    }),
                })
                .mockReturnValueOnce({
                    from: vi.fn().mockReturnValue({
                        where: vi.fn().mockResolvedValue([
                            {
                                apiKey: "encrypted:voscript-key",
                                baseUrl: "http://transcribe.example.test:8780",
                                provider: "private-transcription",
                                defaultModel: null,
                                isDefaultTranscription: false,
                                id: "cred-1",
                            },
                        ]),
                    }),
                });

            const result = await transcribeRecording(
                mockUserId,
                mockRecordingId,
            );

            expect(result.kind).toBe("failed");
            expect(createTranscriptionProvider).toHaveBeenCalledWith(
                "voice-transcribe",
                "decrypted:encrypted:voscript-key",
                "http://transcribe.example.test:8780",
            );
        });

        it("should return error when API call fails", async () => {
            (db.select as Mock)
                .mockReturnValueOnce({
                    from: vi.fn().mockReturnValue({
                        where: vi.fn().mockReturnValue({
                            limit: vi.fn().mockResolvedValue([
                                {
                                    id: mockRecordingId,
                                    filename: "test.mp3",
                                    storagePath: "test.mp3",
                                },
                            ]),
                        }),
                    }),
                })
                .mockReturnValueOnce({
                    from: vi.fn().mockReturnValue({
                        where: vi.fn().mockReturnValue({
                            limit: vi.fn().mockResolvedValue([]),
                        }),
                    }),
                })
                .mockReturnValueOnce({
                    from: vi.fn().mockReturnValue({
                        where: vi.fn().mockReturnValue({
                            limit: vi.fn().mockResolvedValue([
                                {
                                    id: "settings-1",
                                },
                            ]),
                        }),
                    }),
                })
                .mockReturnValueOnce({
                    from: vi.fn().mockReturnValue({
                        where: vi.fn().mockReturnValue({
                            limit: vi.fn().mockResolvedValue([
                                {
                                    id: "creds-1",
                                    provider: "openai",
                                    apiKey: "mock-encrypted-openai-key-for-error-path",
                                    defaultModel: "whisper-1",
                                },
                            ]),
                        }),
                    }),
                });

            const result = await transcribeRecording(
                mockUserId,
                mockRecordingId,
            );

            // A provider error without an HTTP status leaves the upstream
            // outcome unknown, so the job worker must fail closed.
            expect(result).toEqual({
                kind: "failed",
                error: "API Error",
                uncertain: true,
            });
        });

        it("uses vstream provider without VoScript URL or API credentials when transcriptionEngine is vstream", async () => {
            (createTranscriptionProvider as Mock).mockReturnValueOnce({
                transcribe: vi.fn().mockResolvedValue({
                    detectedLanguage: "zh",
                    text: "这是 vstream 转写文本",
                }),
            });
            (db.select as Mock)
                .mockReturnValueOnce({
                    from: vi.fn().mockReturnValue({
                        where: vi.fn().mockReturnValue({
                            limit: vi.fn().mockResolvedValue([
                                {
                                    id: mockRecordingId,
                                    filename: "meeting.wav",
                                    storagePath: "meeting.wav",
                                },
                            ]),
                        }),
                    }),
                })
                .mockReturnValueOnce({
                    from: vi.fn().mockReturnValue({
                        where: vi.fn().mockReturnValue({
                            limit: vi.fn().mockResolvedValue([]),
                        }),
                    }),
                })
                .mockReturnValueOnce({
                    from: vi.fn().mockReturnValue({
                        where: vi.fn().mockReturnValue({
                            limit: vi.fn().mockResolvedValue([
                                {
                                    defaultTranscriptionLanguage: "zh",
                                    privateTranscriptionBaseUrl: null,
                                    transcriptionEngine: "vstream",
                                    vstreamModuleSpecifier: "vstream-asr",
                                },
                            ]),
                        }),
                    }),
                });

            const result = await transcribeRecording(
                mockUserId,
                mockRecordingId,
            );

            expect(createTranscriptionProvider).toHaveBeenCalledWith(
                "vstream",
                "",
                "vstream-asr",
            );
            expect(result).toEqual({
                kind: "completed",
                model: "vstream",
                providerName: "vstream",
                result: {
                    detectedLanguage: "zh",
                    text: "这是 vstream 转写文本",
                },
            });
        });

        it("treats local vstream errors as definitive failures rather than uncertain outcomes", async () => {
            expect(
                isDefinitiveProviderFailure(
                    new VstreamTranscriptionError("ffmpeg exited with code 1"),
                ),
            ).toBe(true);

            (createTranscriptionProvider as Mock).mockReturnValueOnce({
                transcribe: vi
                    .fn()
                    .mockRejectedValue(
                        new VstreamTranscriptionError(
                            "Audio decoder (ffmpeg) is not available for vstream transcription",
                        ),
                    ),
            });
            (db.select as Mock)
                .mockReturnValueOnce({
                    from: vi.fn().mockReturnValue({
                        where: vi.fn().mockReturnValue({
                            limit: vi.fn().mockResolvedValue([
                                {
                                    id: mockRecordingId,
                                    filename: "meeting.m4a",
                                    storagePath: "meeting.m4a",
                                },
                            ]),
                        }),
                    }),
                })
                .mockReturnValueOnce({
                    from: vi.fn().mockReturnValue({
                        where: vi.fn().mockReturnValue({
                            limit: vi.fn().mockResolvedValue([]),
                        }),
                    }),
                })
                .mockReturnValueOnce({
                    from: vi.fn().mockReturnValue({
                        where: vi.fn().mockReturnValue({
                            limit: vi.fn().mockResolvedValue([
                                {
                                    defaultTranscriptionLanguage: "zh",
                                    privateTranscriptionBaseUrl: null,
                                    transcriptionEngine: "vstream",
                                    vstreamModuleSpecifier: null,
                                },
                            ]),
                        }),
                    }),
                });

            const result = await transcribeRecording(
                mockUserId,
                mockRecordingId,
            );

            expect(result).toEqual({
                kind: "failed",
                error: "Audio decoder (ffmpeg) is not available for vstream transcription",
                uncertain: false,
            });
        });

        it("skips syncRecordingSpeakers and deletes stale recording_speakers while preserving search indexing and auto-title when persisting vstream results", async () => {
            const returning = vi
                .fn()
                .mockResolvedValue([{ id: "trans-vstream-1" }]);
            const onConflictDoUpdate = vi.fn().mockReturnValue({ returning });
            const values = vi.fn().mockReturnValue({ onConflictDoUpdate });
            (db.insert as Mock).mockReturnValueOnce({ values });
            const deleteWhere = vi.fn().mockResolvedValue(undefined);
            (db.delete as Mock).mockReturnValueOnce({ where: deleteWhere });

            (db.select as Mock)
                .mockReturnValueOnce({
                    from: vi.fn().mockReturnValue({
                        where: vi.fn().mockReturnValue({
                            limit: vi.fn().mockResolvedValue([
                                {
                                    id: mockRecordingId,
                                    filename: "meeting.wav",
                                    startTime: new Date(
                                        "2026-12-26T00:00:00.000Z",
                                    ),
                                },
                            ]),
                        }),
                    }),
                })
                .mockReturnValueOnce({
                    from: vi.fn().mockReturnValue({
                        where: vi.fn().mockReturnValue({
                            limit: vi.fn().mockResolvedValue([]),
                        }),
                    }),
                })
                .mockReturnValueOnce({
                    from: vi.fn().mockReturnValue({
                        where: vi.fn().mockReturnValue({
                            limit: vi.fn().mockResolvedValue([
                                {
                                    autoGenerateTitle: true,
                                },
                            ]),
                        }),
                    }),
                });

            await persistTranscriptionResult({
                model: "vstream",
                providerName: "vstream",
                recordingId: mockRecordingId,
                result: {
                    detectedLanguage: "zh",
                    text: "vstream 转写文本内容",
                },
                userId: mockUserId,
            });

            expect(values).toHaveBeenCalledWith(
                expect.objectContaining({
                    provider: "vstream",
                    speakerMap: null,
                    text: "vstream 转写文本内容",
                }),
            );
            expect(
                replaceTranscriptSegmentsForTranscription,
            ).toHaveBeenCalledTimes(1);
            expect(generateTitleFromTranscription).toHaveBeenCalledTimes(1);
            expect(syncRecordingSpeakers).not.toHaveBeenCalled();
            expect(db.delete).toHaveBeenCalledWith(recordingSpeakers);
            expect(deleteWhere).toHaveBeenCalledTimes(1);
        });
    });
});
