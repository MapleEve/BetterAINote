import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    type Mock,
    vi,
} from "vitest";

const createTranscription = vi.hoisted(() => vi.fn());

vi.mock("openai", () => ({
    OpenAI: vi.fn(function OpenAI() {
        return { audio: { transcriptions: { create: createTranscription } } };
    }),
    toFile: vi.fn(async () => ({ name: "audio" })),
}));

import { OpenAI } from "openai";
import { AzureTranscriptionProvider } from "@/lib/transcription/providers/azure-provider";
import { LiteLLMTranscriptionProvider } from "@/lib/transcription/providers/litellm-provider";
import { OpenAITranscriptionProvider } from "@/lib/transcription/providers/openai-provider";
import { uploadAudioForTranscription } from "@/lib/transcription/providers/upload";
import {
    pollVoiceTranscribeJob,
    submitVoiceTranscribeJob,
    VoiceTranscribeProvider,
} from "@/lib/transcription/providers/voice-transcribe-provider";
import { isDefinitiveProviderFailure } from "@/server/modules/transcription/transcribe-recording";

const audio = Buffer.from("RIFFxxxxWAVEfmt ");

describe("transcription provider AbortSignal propagation", () => {
    const originalFetch = global.fetch;

    beforeEach(() => {
        vi.clearAllMocks();
        createTranscription.mockResolvedValue({ text: "ok", language: "en" });
    });

    afterEach(() => {
        global.fetch = originalFetch;
    });

    it("passes the signal to the raw upload request", async () => {
        const fetchMock = vi.fn().mockResolvedValue({
            ok: true,
            json: async () => ({ text: "ok" }),
        });
        global.fetch = fetchMock as typeof fetch;
        const controller = new AbortController();

        await uploadAudioForTranscription(audio, "call.wav", {
            apiKey: "key",
            baseURL: "http://llm.example.test/v1",
            model: "whisper-1",
            signal: controller.signal,
        });

        expect(fetchMock.mock.calls[0]?.[1]?.signal).toBe(controller.signal);
    });

    it("only retries a diarized upload when the provider rejected the format", async () => {
        const fetchMock = vi.fn().mockResolvedValueOnce({
            ok: false,
            status: 502,
            text: async () => "",
        });
        global.fetch = fetchMock as typeof fetch;

        await expect(
            uploadAudioForTranscription(audio, "call.wav", {
                apiKey: "key",
                baseURL: "http://llm.example.test/v1",
                model: "whisper-1",
                responseFormat: "diarized_json",
            }),
        ).rejects.toThrow("502");
        expect(fetchMock).toHaveBeenCalledTimes(1);

        fetchMock
            .mockReset()
            .mockResolvedValueOnce({
                ok: false,
                status: 400,
                text: async () => "",
            })
            .mockResolvedValueOnce({
                ok: true,
                json: async () => ({ text: "ok" }),
            });
        await uploadAudioForTranscription(audio, "call.wav", {
            apiKey: "key",
            baseURL: "http://llm.example.test/v1",
            model: "whisper-1",
            responseFormat: "diarized_json",
        });
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("forwards the option signal from LiteLLM to the upload", async () => {
        const fetchMock = vi.fn().mockResolvedValue({
            ok: true,
            json: async () => ({ text: "ok" }),
        });
        global.fetch = fetchMock as typeof fetch;
        const controller = new AbortController();

        await new LiteLLMTranscriptionProvider(
            "key",
            "http://llm.example.test/v1",
        ).transcribe(audio, "call.wav", {
            model: "whisper-1",
            signal: controller.signal,
        });

        expect(fetchMock.mock.calls[0]?.[1]?.signal).toBe(controller.signal);
    });

    it("passes the signal as an SDK request option for OpenAI and Azure", async () => {
        const controller = new AbortController();

        await new OpenAITranscriptionProvider("key").transcribe(
            audio,
            "call.wav",
            { model: "whisper-1", signal: controller.signal },
        );
        await new AzureTranscriptionProvider(
            "key",
            "http://azure.example.test",
        ).transcribe(audio, "call.wav", {
            model: "whisper-1",
            signal: controller.signal,
        });

        expect(createTranscription).toHaveBeenCalledTimes(2);
        // Resending an upload could make the provider process it twice.
        for (const call of (OpenAI as unknown as Mock).mock.calls) {
            expect(call[0]).toMatchObject({ maxRetries: 0 });
        }
        for (const call of createTranscription.mock.calls) {
            expect(call[1]).toEqual({ signal: controller.signal });
        }
    });

    it("sends the signal and submission key to voice-transcribe submit and poll", async () => {
        const fetchMock = vi
            .fn()
            .mockResolvedValueOnce({
                ok: true,
                json: async () => ({ id: "job-1", status: "queued" }),
            })
            .mockResolvedValueOnce({
                ok: true,
                json: async () => ({ id: "job-1", status: "queued" }),
            });
        global.fetch = fetchMock as typeof fetch;
        const controller = new AbortController();

        await submitVoiceTranscribeJob({
            baseURL: "http://transcribe.example.test",
            audioBuffer: audio,
            filename: "call.wav",
            options: { model: "vt" },
            submissionKey: "submission-1",
            signal: controller.signal,
        });
        await pollVoiceTranscribeJob({
            baseURL: "http://transcribe.example.test",
            jobId: "job-1",
            signal: controller.signal,
        });

        const [, submitInit] = fetchMock.mock.calls[0] ?? [];
        expect(submitInit?.signal).toBe(controller.signal);
        expect(submitInit?.headers).toMatchObject({
            "Idempotency-Key": "submission-1",
        });
        expect(fetchMock.mock.calls[1]?.[1]?.signal).toBe(controller.signal);
    });

    it("stops the voice-transcribe polling loop as soon as the signal aborts", async () => {
        const fetchMock = vi.fn().mockResolvedValue({
            ok: true,
            json: async () => ({ id: "job-1", status: "queued" }),
        });
        global.fetch = fetchMock as typeof fetch;
        const controller = new AbortController();
        const abortReason = new Error("claim lost");

        const run = new VoiceTranscribeProvider(
            "http://transcribe.example.test",
        ).transcribe(audio, "call.wav", {
            model: "vt",
            signal: controller.signal,
        });
        await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
        controller.abort(abortReason);

        await expect(run).rejects.toBe(abortReason);
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("treats only answered or refused requests as definitive failures", () => {
        expect(
            isDefinitiveProviderFailure(
                Object.assign(new Error("bad request"), { status: 400 }),
            ),
        ).toBe(true);
        expect(isDefinitiveProviderFailure(new Error("503 unavailable"))).toBe(
            true,
        );
        // Gateway timeouts do not prove the upstream skipped the request.
        expect(
            isDefinitiveProviderFailure(
                Object.assign(new Error("gateway timeout"), { status: 504 }),
            ),
        ).toBe(false);
        expect(
            isDefinitiveProviderFailure(
                new Error("Voice-transcribe submit failed (502): bad gateway"),
            ),
        ).toBe(false);
        expect(
            isDefinitiveProviderFailure(
                Object.assign(new Error("fetch failed"), {
                    cause: { code: "ECONNREFUSED" },
                }),
            ),
        ).toBe(true);
        expect(
            isDefinitiveProviderFailure(
                new Error("The socket connection was closed unexpectedly"),
            ),
        ).toBe(false);
        expect(isDefinitiveProviderFailure("not an error")).toBe(false);
    });
});
