import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
    probeVstreamPluginStatus,
    VSTREAM_NOT_CONFIGURED_ERROR,
    VstreamPluginNotInstalledError,
    VstreamTranscriptionProvider,
} from "@/lib/transcription/providers/vstream-provider";
import { classifyTranscriptionFailure } from "@/lib/transcription/public-job";

function buildPcm16MonoWav(pcmBytes: Buffer, sampleRate = 16000, channels = 1) {
    const bitsPerSample = 16;
    const byteRate = (sampleRate * channels * bitsPerSample) / 8;
    const blockAlign = (channels * bitsPerSample) / 8;
    const header = Buffer.alloc(44);
    header.write("RIFF", 0, "ascii");
    header.writeUInt32LE(36 + pcmBytes.length, 4);
    header.write("WAVE", 8, "ascii");
    header.write("fmt ", 12, "ascii");
    header.writeUInt32LE(16, 16);
    header.writeUInt16LE(1, 20);
    header.writeUInt16LE(channels, 22);
    header.writeUInt32LE(sampleRate, 24);
    header.writeUInt32LE(byteRate, 28);
    header.writeUInt16LE(blockAlign, 32);
    header.writeUInt16LE(bitsPerSample, 34);
    header.write("data", 36, "ascii");
    header.writeUInt32LE(pcmBytes.length, 40);
    return Buffer.concat([header, pcmBytes]);
}

describe("VstreamTranscriptionProvider", () => {
    let tempDir = "";
    const originalEnv = {
        BETTERAINOTE_VSTREAM_MODULE: process.env.BETTERAINOTE_VSTREAM_MODULE,
        VSTREAM_ASR_MODULE: process.env.VSTREAM_ASR_MODULE,
    };

    beforeEach(() => {
        tempDir = mkdtempSync(path.join(os.tmpdir(), "betterainote-vstream-"));
        delete process.env.BETTERAINOTE_VSTREAM_MODULE;
        delete process.env.VSTREAM_ASR_MODULE;
    });

    afterEach(() => {
        if (originalEnv.BETTERAINOTE_VSTREAM_MODULE === undefined) {
            delete process.env.BETTERAINOTE_VSTREAM_MODULE;
        } else {
            process.env.BETTERAINOTE_VSTREAM_MODULE =
                originalEnv.BETTERAINOTE_VSTREAM_MODULE;
        }
        if (originalEnv.VSTREAM_ASR_MODULE === undefined) {
            delete process.env.VSTREAM_ASR_MODULE;
        } else {
            process.env.VSTREAM_ASR_MODULE = originalEnv.VSTREAM_ASR_MODULE;
        }
        if (tempDir) {
            rmSync(tempDir, { force: true, recursive: true });
            tempDir = "";
        }
    });

    function writeMockAddon(name: string, body: string) {
        const filePath = path.join(tempDir, `${name}.cjs`);
        writeFileSync(filePath, body, "utf8");
        return filePath;
    }

    it("transcribes a 16kHz mono WAV in exact frame chunks and cleans up the session", async () => {
        const stateFile = path.join(tempDir, "state.json");
        const addonPath = writeMockAddon(
            "ok-addon",
            `
const fs = require("node:fs");
const sessions = new Map();
let nextHandle = 1;
const log = { configs: [], frameSizes: [], totalBytes: 0, finalized: 0, closed: 0 };
function persist() {
    fs.writeFileSync(${JSON.stringify(stateFile)}, JSON.stringify(log));
}
module.exports = {
    audioFormat() {
        return { sampleRate: 16000, channels: 1, frameBytes: 1600, encoding: "pcm_s16le" };
    },
    startSession(configJson, onEvent) {
        const handle = nextHandle++;
        log.configs.push(JSON.parse(configJson));
        const session = { connected: false, onEvent };
        sessions.set(handle, session);
        setTimeout(() => {
            session.connected = true;
            onEvent(null, JSON.stringify({ type: "ready" }));
        }, 10);
        persist();
        return handle;
    },
    isConnected(handle) {
        return Boolean(sessions.get(handle)?.connected);
    },
    feedPcm(handle, pcm) {
        const session = sessions.get(handle);
        if (!session?.connected) {
            throw new Error("feedPcm called before ready");
        }
        log.frameSizes.push(pcm.length);
        log.totalBytes += pcm.length;
        persist();
    },
    finalizeSession(handle) {
        log.finalized += 1;
        const session = sessions.get(handle);
        persist();
        setTimeout(() => {
            session.onEvent(null, JSON.stringify({ type: "transcript", stage: "partial", text: "你好" }));
            session.onEvent(null, JSON.stringify({ type: "transcript", stage: "session_final", text: "你好，这是流式转写结果。", language: "zh" }));
            session.onEvent(null, JSON.stringify({ type: "close" }));
        }, 5);
    },
    closeSession(handle) {
        log.closed += 1;
        sessions.delete(handle);
        persist();
    },
};
`,
        );

        const pcm = Buffer.alloc(1600 * 3 + 400, 0x12);
        const wav = buildPcm16MonoWav(pcm);
        const provider = new VstreamTranscriptionProvider({
            moduleSpecifier: addonPath,
        });

        const result = await provider.transcribe(wav, "meeting.wav", {
            language: "zh",
            model: "vstream",
        });

        expect(result).toEqual({
            detectedLanguage: "zh",
            text: "你好，这是流式转写结果。",
        });
        const { readFileSync } = await import("node:fs");
        const state = JSON.parse(readFileSync(stateFile, "utf8"));
        expect(state.configs).toEqual([
            {
                channels: 1,
                encoding: "pcm_s16le",
                language: "zh",
                sampleRate: 16000,
            },
        ]);
        expect(state.frameSizes).toEqual([1600, 1600, 1600, 400]);
        expect(state.totalBytes).toBe(pcm.length);
        expect(state.finalized).toBe(1);
        expect(state.closed).toBe(1);
    });

    it("collects processed or accumulated final/stable text when session_final is absent", async () => {
        const processedAddon = writeMockAddon(
            "processed-addon",
            `
const sessions = new Map();
module.exports = {
    startSession(_config, onEvent) {
        sessions.set(1, onEvent);
        return 1;
    },
    feedPcm() {},
    finalizeSession(handle) {
        const onEvent = sessions.get(handle);
        onEvent(null, JSON.stringify({ type: "transcript", processed: "第一句。第二句。" }));
        onEvent(null, JSON.stringify({ type: "close" }));
    },
    closeSession(handle) {
        sessions.delete(handle);
    },
};
`,
        );
        const accumulatedAddon = writeMockAddon(
            "accumulated-addon",
            `
const sessions = new Map();
module.exports = {
    startSession(_config, onEvent) {
        sessions.set(1, onEvent);
        return 1;
    },
    feedPcm() {},
    finalizeSession(handle) {
        const onEvent = sessions.get(handle);
        onEvent(null, JSON.stringify({ type: "transcript", stage: "final", text: "Hello world." }));
        onEvent(null, JSON.stringify({ type: "transcript", stage: "final", text: "Second sentence." }));
        onEvent(null, JSON.stringify({ type: "close" }));
    },
    closeSession(handle) {
        sessions.delete(handle);
    },
};
`,
        );

        const wav = buildPcm16MonoWav(Buffer.alloc(3200, 1));
        const processedResult = await new VstreamTranscriptionProvider({
            moduleSpecifier: processedAddon,
        }).transcribe(wav, "a.wav", { model: "vstream" });
        expect(processedResult.text).toBe("第一句。第二句。");

        const accumulatedResult = await new VstreamTranscriptionProvider({
            moduleSpecifier: accumulatedAddon,
        }).transcribe(wav, "b.wav", { model: "vstream" });
        expect(accumulatedResult.text).toBe("Hello world. Second sentence.");
    });

    it("decodes non-WAV audio through ffmpeg and cleans up on AbortSignal", async () => {
        const closedFile = path.join(tempDir, "closed.txt");
        const addonPath = writeMockAddon(
            "slow-addon",
            `
const fs = require("node:fs");
let chunks = 0;
module.exports = {
    startSession() { return 7; },
    feedPcm(_h, buf) { chunks += buf.length; },
    finalizeSession() {},
    closeSession() { fs.writeFileSync(${JSON.stringify(closedFile)}, String(chunks)); },
};
`,
        );
        const fakeFfmpeg = path.join(tempDir, "fake-ffmpeg.sh");
        writeFileSync(
            fakeFfmpeg,
            `#!/bin/sh
# Emit PCM frames continuously until killed
while true; do
  head -c 3200 /dev/zero
  sleep 0.05
done
`,
            "utf8",
        );
        chmodSync(fakeFfmpeg, 0o755);

        const controller = new AbortController();
        const provider = new VstreamTranscriptionProvider({
            ffmpegPath: fakeFfmpeg,
            moduleSpecifier: addonPath,
        });

        setTimeout(() => controller.abort(new Error("user cancelled")), 80);

        await expect(
            provider.transcribe(Buffer.from("ID3fake-mp3"), "call.mp3", {
                model: "vstream",
                signal: controller.signal,
            }),
        ).rejects.toThrow(/abort|cancel/i);

        const { existsSync } = await import("node:fs");
        expect(existsSync(closedFile)).toBe(true);
    });

    it("surfaces addon error events and always closes the session", async () => {
        const closedFile = path.join(tempDir, "error-closed.txt");
        const addonPath = writeMockAddon(
            "error-addon",
            `
const fs = require("node:fs");
const sessions = new Map();
module.exports = {
    startSession(_config, onEvent) {
        sessions.set(1, onEvent);
        return 1;
    },
    feedPcm() {},
    finalizeSession(handle) {
        const onEvent = sessions.get(handle);
        setTimeout(() => {
            onEvent(null, JSON.stringify({ type: "error", message: "Upstream decoder failed" }));
        }, 5);
    },
    closeSession() {
        fs.writeFileSync(${JSON.stringify(closedFile)}, "closed");
    },
};
`,
        );

        const wav = buildPcm16MonoWav(Buffer.alloc(3200, 2));
        await expect(
            new VstreamTranscriptionProvider({
                moduleSpecifier: addonPath,
            }).transcribe(wav, "err.wav", { model: "vstream" }),
        ).rejects.toThrow("Upstream decoder failed");

        const { existsSync } = await import("node:fs");
        expect(existsSync(closedFile)).toBe(true);
    });

    it("rejects with a timeout error and closes the session when addon stalls", async () => {
        const closedFile = path.join(tempDir, "timeout-closed.txt");
        const addonPath = writeMockAddon(
            "stall-addon",
            `
const fs = require("node:fs");
module.exports = {
    startSession() { return 1; },
    feedPcm() {},
    finalizeSession() {},
    closeSession() { fs.writeFileSync(${JSON.stringify(closedFile)}, "closed"); },
};
`,
        );

        const wav = buildPcm16MonoWav(Buffer.alloc(3200, 3));
        await expect(
            new VstreamTranscriptionProvider({
                moduleSpecifier: addonPath,
                timeoutMs: 40,
            }).transcribe(wav, "stall.wav", { model: "vstream" }),
        ).rejects.toThrow(/timed out/i);

        const { existsSync } = await import("node:fs");
        expect(existsSync(closedFile)).toBe(true);
    });

    it("maps missing plugin to not-configured without exposing local paths", async () => {
        const missingPath = path.join(tempDir, "does-not-exist-plugin.node");
        const provider = new VstreamTranscriptionProvider({
            moduleSpecifier: missingPath,
        });

        let caught: unknown = null;
        try {
            await provider.transcribe(
                buildPcm16MonoWav(Buffer.alloc(3200)),
                "missing.wav",
                { model: "vstream" },
            );
        } catch (error) {
            caught = error;
        }

        expect(caught).toBeInstanceOf(VstreamPluginNotInstalledError);
        expect((caught as Error).message).toBe(VSTREAM_NOT_CONFIGURED_ERROR);
        expect((caught as Error).message).not.toContain(tempDir);
        expect(
            classifyTranscriptionFailure({
                lastError: (caught as Error).message,
            }),
        ).toBe("not-configured");
    });

    it("probes plugin availability from explicit specifier and environment overrides without leaking paths", () => {
        const validAddon = writeMockAddon(
            "valid-probe",
            `module.exports = { startSession() {}, feedPcm() {}, finalizeSession() {}, closeSession() {} };`,
        );
        const invalidAddon = writeMockAddon(
            "invalid-probe",
            `module.exports = { notAnAddon: true };`,
        );

        expect(probeVstreamPluginStatus(validAddon)).toEqual({
            ready: true,
            reason: "ready",
        });
        expect(probeVstreamPluginStatus(invalidAddon)).toEqual({
            ready: false,
            reason: "invalid",
        });
        expect(
            probeVstreamPluginStatus(path.join(tempDir, "missing.cjs")),
        ).toEqual({
            ready: false,
            reason: "not-installed",
        });

        process.env.BETTERAINOTE_VSTREAM_MODULE = validAddon;
        expect(probeVstreamPluginStatus()).toEqual({
            ready: true,
            reason: "ready",
        });
        delete process.env.BETTERAINOTE_VSTREAM_MODULE;

        process.env.VSTREAM_ASR_MODULE = validAddon;
        expect(probeVstreamPluginStatus()).toEqual({
            ready: true,
            reason: "ready",
        });
    });
});
