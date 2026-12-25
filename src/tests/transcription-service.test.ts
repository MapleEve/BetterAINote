import { afterEach, describe, expect, it, vi } from "vitest";
import {
    getRecordingTranscription,
    normalizeTranscriptionResponse,
    pollRecordingTranscription,
    queueRecordingTranscription,
    TranscriptionServiceError,
} from "@/services/transcription";

function jsonResponse(body: unknown, init?: ResponseInit) {
    return new Response(JSON.stringify(body), {
        status: 200,
        headers: { "Content-Type": "application/json" },
        ...init,
    });
}

describe("transcription browser service", () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it("normalizes API data to UI transcript fields and public job state", () => {
        expect(
            normalizeTranscriptionResponse({
                transcript: {
                    text: "hello",
                    detectedLanguage: "en",
                    transcriptionType: "private",
                    speakerMap: { "Speaker 1": "Alex" },
                    segments: [
                        {
                            text: "hello",
                            startMs: 10,
                            similarity: 0.9,
                            speakerId: "internal-profile",
                        },
                    ],
                    provider: "internal-provider",
                    model: "internal-model",
                },
                job: {
                    status: "processing",
                    remoteStatus: "transcribing",
                    providerJobId: "internal-job-id",
                    lastError: "internal error",
                },
            }),
        ).toEqual({
            transcript: {
                text: "hello",
                detectedLanguage: "en",
                transcriptionType: "private",
                supportsSpeakers: true,
                speakerMap: { "Speaker 1": "Alex" },
                segments: [
                    {
                        text: "hello",
                        speakerLabel: null,
                        displaySpeaker: null,
                        startMs: 10,
                        endMs: null,
                    },
                ],
            },
            job: { status: "processing", remoteStatus: "transcribing" },
        });
    });

    it("uses one endpoint for GET and force POST and forwards AbortSignal", async () => {
        const fetchMock = vi
            .fn()
            .mockResolvedValueOnce(
                jsonResponse({
                    transcript: null,
                    job: { status: "pending", remoteStatus: null },
                }),
            )
            .mockResolvedValueOnce(
                jsonResponse(
                    {
                        queued: true,
                        job: { status: "pending", remoteStatus: null },
                    },
                    { status: 202 },
                ),
            );
        vi.stubGlobal("fetch", fetchMock);
        const controller = new AbortController();

        await getRecordingTranscription("recording/a", controller.signal);
        await queueRecordingTranscription("recording/a", {
            force: true,
            signal: controller.signal,
        });

        expect(fetchMock).toHaveBeenNthCalledWith(
            1,
            "/api/recordings/recording%2Fa/transcribe",
            expect.objectContaining({
                cache: "no-store",
                signal: controller.signal,
            }),
        );
        expect(fetchMock).toHaveBeenNthCalledWith(
            2,
            "/api/recordings/recording%2Fa/transcribe",
            expect.objectContaining({
                method: "POST",
                body: JSON.stringify({ force: true }),
                signal: controller.signal,
            }),
        );
    });

    it("does not expose raw response errors to browser callers", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn().mockResolvedValue(
                jsonResponse(
                    {
                        error: "token=secret providerJobId=private raw response",
                    },
                    { status: 500 },
                ),
            ),
        );

        const error = await getRecordingTranscription("rec-1").catch(
            (caught) => caught,
        );
        expect(error).toBeInstanceOf(TranscriptionServiceError);
        expect(error).toMatchObject({ category: "network" });
        expect(String(error)).not.toContain("secret");
        expect(String(error)).not.toContain("providerJobId");
    });

    it("keeps polling across a network error and stops on terminal transcript", async () => {
        const fetchMock = vi
            .fn()
            .mockResolvedValueOnce(
                jsonResponse({
                    transcript: {
                        text: "old",
                        detectedLanguage: null,
                        transcriptionType: "private",
                        speakerMap: null,
                        segments: null,
                    },
                    job: {
                        status: "processing",
                        remoteStatus: "transcribing",
                    },
                }),
            )
            .mockRejectedValueOnce(new TypeError("network disconnected"))
            .mockResolvedValueOnce(
                jsonResponse({
                    transcript: {
                        text: "new",
                        detectedLanguage: "zh",
                        transcriptionType: "private",
                        speakerMap: null,
                        segments: null,
                    },
                    job: {
                        status: "succeeded",
                        remoteStatus: "completed",
                    },
                }),
            );
        vi.stubGlobal("fetch", fetchMock);
        vi.stubGlobal("window", {
            setTimeout: globalThis.setTimeout,
            clearTimeout: globalThis.clearTimeout,
        });
        const snapshots: string[] = [];

        await pollRecordingTranscription("rec-1", {
            signal: new AbortController().signal,
            intervalMs: 0,
            onSnapshot: (snapshot) => {
                snapshots.push(
                    `${snapshot.state}:${snapshot.transcript?.text}`,
                );
            },
        });

        expect(snapshots).toEqual(["active:old", "completed:new"]);
        expect(fetchMock).toHaveBeenCalledTimes(3);
    });

    it("retries rate limits and server errors without ending the subscription", async () => {
        const fetchMock = vi
            .fn()
            .mockResolvedValueOnce(
                jsonResponse(
                    { error: "private rate-limit body" },
                    { status: 429 },
                ),
            )
            .mockResolvedValueOnce(
                jsonResponse(
                    { error: "private upstream body" },
                    { status: 503 },
                ),
            )
            .mockResolvedValueOnce(
                jsonResponse({
                    transcript: {
                        text: "recovered",
                        detectedLanguage: null,
                        transcriptionType: "private",
                        speakerMap: null,
                        segments: null,
                    },
                    job: {
                        status: "succeeded",
                        remoteStatus: "completed",
                    },
                }),
            );
        vi.stubGlobal("fetch", fetchMock);
        vi.stubGlobal("window", {
            setTimeout: globalThis.setTimeout,
            clearTimeout: globalThis.clearTimeout,
        });
        const snapshots: string[] = [];

        await pollRecordingTranscription("rec-1", {
            signal: new AbortController().signal,
            intervalMs: 0,
            onSnapshot: (snapshot) => {
                snapshots.push(snapshot.state);
            },
        });

        expect(snapshots).toEqual(["completed"]);
        expect(fetchMock).toHaveBeenCalledTimes(3);
    });

    it("stops polling immediately when aborted", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn().mockResolvedValue(
                jsonResponse({
                    transcript: null,
                    job: { status: "processing", remoteStatus: "queued" },
                }),
            ),
        );
        const controller = new AbortController();

        await pollRecordingTranscription("rec-1", {
            signal: controller.signal,
            intervalMs: 0,
            onSnapshot: () => controller.abort(),
        });

        expect(fetch).toHaveBeenCalledTimes(1);
    });
});
