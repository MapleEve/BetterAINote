import {
    chmodSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
    probeVstreamPluginStatus,
    resolveVstreamRequireAnchors,
    VSTREAM_NOT_CONFIGURED_ERROR,
    VstreamPluginNotInstalledError,
    VstreamTranscriptionError,
    VstreamTranscriptionProvider,
} from "@/lib/transcription/providers/vstream-provider";
import { classifyTranscriptionFailure } from "@/lib/transcription/public-job";

function buildPcm16MonoWav(
    pcmBytes: Buffer,
    sampleRate = 16000,
    channels = 1,
    overrideDataChunkSize?: number,
) {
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
    header.writeUInt32LE(overrideDataChunkSize ?? pcmBytes.length, 40);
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

        process.env.BETTERAINOTE_VSTREAM_MODULE = addonPath;
        const pcm = Buffer.alloc(1600 * 3 + 400, 0x12);
        const wav = buildPcm16MonoWav(pcm);
        const provider = new VstreamTranscriptionProvider();

        const result = await provider.transcribe(wav, "meeting.wav", {
            language: "zh",
            model: "vstream",
        });

        expect(result).toEqual({
            detectedLanguage: "zh",
            text: "你好，这是流式转写结果。",
        });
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

    it("collects processed/final text and keeps it when session_final carries empty text", async () => {
        const emptyFinalAddon = writeMockAddon(
            "empty-final-addon",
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
        onEvent(null, JSON.stringify({ type: "transcript", stage: "session_final", text: "   " }));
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
        process.env.BETTERAINOTE_VSTREAM_MODULE = emptyFinalAddon;
        const processedResult =
            await new VstreamTranscriptionProvider().transcribe(wav, "a.wav", {
                model: "vstream",
            });
        expect(processedResult.text).toBe("第一句。第二句。");

        process.env.BETTERAINOTE_VSTREAM_MODULE = accumulatedAddon;
        const accumulatedResult =
            await new VstreamTranscriptionProvider().transcribe(wav, "b.wav", {
                model: "vstream",
            });
        expect(accumulatedResult.text).toBe("Hello world. Second sentence.");
    });

    it("writes a seekable temp file with safe extension for ffmpeg when audioPath is absent and removes it afterwards", async () => {
        const argsLog = path.join(tempDir, "ffmpeg-args.txt");
        const addonPath = writeMockAddon(
            "m4a-addon",
            `
const sessions = new Map();
let totalBytes = 0;
module.exports = {
    startSession(_config, onEvent) {
        sessions.set(1, onEvent);
        return 1;
    },
    feedPcm(_h, buf) { totalBytes += buf.length; },
    finalizeSession(handle) {
        const onEvent = sessions.get(handle);
        onEvent(null, JSON.stringify({ type: "transcript", stage: "session_final", text: "bytes=" + totalBytes }));
    },
    closeSession(handle) { sessions.delete(handle); },
};
`,
        );
        const fakeFfmpeg = path.join(tempDir, "fake-ffmpeg-seekable.sh");
        writeFileSync(
            fakeFfmpeg,
            `#!/bin/sh
echo "$@" > ${JSON.stringify(argsLog)}
# Verify the input argument is a real readable file, not pipe:0
INPUT=""
PREV=""
for arg in "$@"; do
  if [ "$PREV" = "-i" ]; then
    INPUT="$arg"
  fi
  PREV="$arg"
done
if [ ! -f "$INPUT" ]; then
  echo "missing seekable input file: $INPUT" >&2
  exit 2
fi
head -c 6400 /dev/zero
`,
            "utf8",
        );
        chmodSync(fakeFfmpeg, 0o755);

        process.env.BETTERAINOTE_VSTREAM_MODULE = addonPath;
        const provider = new VstreamTranscriptionProvider({
            ffmpegPath: fakeFfmpeg,
        });

        const result = await provider.transcribe(
            Buffer.from("synthetic-non-faststart-m4a"),
            "recording-tail-moov.m4a",
            { model: "vstream" },
        );

        expect(result.text).toBe("bytes=6400");
        const recordedArgs = readFileSync(argsLog, "utf8").trim();
        expect(recordedArgs).not.toContain("pipe:0");
        const inputMatch = recordedArgs.match(/-i (\S+)/);
        expect(inputMatch).not.toBeNull();
        const tempInputFile = inputMatch?.[1] ?? "";
        expect(tempInputFile.endsWith(".m4a")).toBe(true);
        // Temp input file and directory must be cleaned up in finally
        expect(existsSync(tempInputFile)).toBe(false);
        expect(existsSync(path.dirname(tempInputFile))).toBe(false);
    });

    it("falls back to safe defaults for invalid audioFormat values and streaming WAV headers", async () => {
        const argsLog = path.join(tempDir, "streaming-wav-args.txt");
        const addonPath = writeMockAddon(
            "bad-format-addon",
            `
const sessions = new Map();
module.exports = {
    audioFormat() {
        return { sampleRate: -1, channels: 0, frameBytes: -3200 };
    },
    startSession(_config, onEvent) {
        sessions.set(1, onEvent);
        return 1;
    },
    feedPcm() {},
    finalizeSession(handle) {
        const onEvent = sessions.get(handle);
        onEvent(null, JSON.stringify({ type: "transcript", stage: "session_final", text: "decoded-ok" }));
    },
    closeSession(handle) { sessions.delete(handle); },
};
`,
        );
        const fakeFfmpeg = path.join(tempDir, "fake-ffmpeg-streamwav.sh");
        writeFileSync(
            fakeFfmpeg,
            `#!/bin/sh
echo "$@" > ${JSON.stringify(argsLog)}
head -c 3200 /dev/zero
`,
            "utf8",
        );
        chmodSync(fakeFfmpeg, 0o755);

        process.env.BETTERAINOTE_VSTREAM_MODULE = addonPath;
        const streamingWav = buildPcm16MonoWav(
            Buffer.alloc(3200, 5),
            16000,
            1,
            0xffffffff,
        );
        const result = await new VstreamTranscriptionProvider({
            ffmpegPath: fakeFfmpeg,
        }).transcribe(streamingWav, "stream.wav", { model: "vstream" });

        expect(result.text).toBe("decoded-ok");
        expect(readFileSync(argsLog, "utf8")).toContain("-ar 16000");
        expect(readFileSync(argsLog, "utf8")).toContain("-ac 1");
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
while true; do
  head -c 3200 /dev/zero
  sleep 0.05
done
`,
            "utf8",
        );
        chmodSync(fakeFfmpeg, 0o755);

        process.env.BETTERAINOTE_VSTREAM_MODULE = addonPath;
        const controller = new AbortController();
        const provider = new VstreamTranscriptionProvider({
            ffmpegPath: fakeFfmpeg,
        });

        setTimeout(() => controller.abort(new Error("user cancelled")), 80);

        await expect(
            provider.transcribe(Buffer.from("ID3fake-mp3"), "call.mp3", {
                model: "vstream",
                signal: controller.signal,
            }),
        ).rejects.toThrow(/abort|cancel/i);

        expect(existsSync(closedFile)).toBe(true);
    });

    it("throws deterministic VstreamTranscriptionError on addon error, ffmpeg error, and timeout", async () => {
        const closedFile = path.join(tempDir, "error-closed.txt");
        const errorAddon = writeMockAddon(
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

        process.env.BETTERAINOTE_VSTREAM_MODULE = errorAddon;
        const wav = buildPcm16MonoWav(Buffer.alloc(3200, 2));
        await expect(
            new VstreamTranscriptionProvider().transcribe(wav, "err.wav", {
                model: "vstream",
            }),
        ).rejects.toSatisfy(
            (error: unknown) =>
                error instanceof VstreamTranscriptionError &&
                error.message === "Upstream decoder failed",
        );
        expect(existsSync(closedFile)).toBe(true);

        const failFfmpeg = path.join(tempDir, "fail-ffmpeg.sh");
        writeFileSync(
            failFfmpeg,
            "#!/bin/sh\necho 'corrupt container' >&2\nexit 1\n",
            "utf8",
        );
        chmodSync(failFfmpeg, 0o755);

        await expect(
            new VstreamTranscriptionProvider({
                ffmpegPath: failFfmpeg,
            }).transcribe(Buffer.from("bad-m4a"), "bad.m4a", {
                model: "vstream",
            }),
        ).rejects.toSatisfy(
            (error: unknown) =>
                error instanceof VstreamTranscriptionError &&
                error.message.includes("corrupt container"),
        );

        const timeoutClosed = path.join(tempDir, "timeout-closed.txt");
        const stallAddon = writeMockAddon(
            "stall-addon",
            `
const fs = require("node:fs");
module.exports = {
    startSession() { return 1; },
    feedPcm() {},
    finalizeSession() {},
    closeSession() { fs.writeFileSync(${JSON.stringify(timeoutClosed)}, "closed"); },
};
`,
        );
        process.env.BETTERAINOTE_VSTREAM_MODULE = stallAddon;
        await expect(
            new VstreamTranscriptionProvider({ timeoutMs: 40 }).transcribe(
                wav,
                "stall.wav",
                { model: "vstream" },
            ),
        ).rejects.toSatisfy(
            (error: unknown) =>
                error instanceof VstreamTranscriptionError &&
                /timed out/i.test(error.message),
        );
        expect(existsSync(timeoutClosed)).toBe(true);
    });

    it("rejects filesystem paths and node: specifiers passed via explicit moduleSpecifier", async () => {
        const sideEffectFile = path.join(tempDir, "side-effect.txt");
        const validAddon = writeMockAddon(
            "should-not-load-via-setting",
            `
const fs = require("node:fs");
fs.writeFileSync(${JSON.stringify(sideEffectFile)}, "executed");
module.exports = { startSession() {}, feedPcm() {}, finalizeSession() {}, closeSession() {} };
`,
        );

        for (const unsafe of [
            validAddon,
            "./relative.cjs",
            "../escape.cjs",
            "node:fs",
            "file:///etc/passwd",
            "/etc/passwd",
        ]) {
            expect(probeVstreamPluginStatus(unsafe)).toEqual({
                ready: false,
                reason: "invalid",
            });
            await expect(
                new VstreamTranscriptionProvider({
                    moduleSpecifier: unsafe,
                }).transcribe(
                    buildPcm16MonoWav(Buffer.alloc(3200)),
                    "blocked.wav",
                    { model: "vstream" },
                ),
            ).rejects.toBeInstanceOf(VstreamPluginNotInstalledError);
        }

        expect(existsSync(sideEffectFile)).toBe(false);
    });

    it("maps missing plugin to not-configured without exposing local paths", async () => {
        process.env.BETTERAINOTE_VSTREAM_MODULE = path.join(
            tempDir,
            "does-not-exist-plugin.node",
        );
        const provider = new VstreamTranscriptionProvider();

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

    it("probes plugin availability from server environment overrides without leaking paths", () => {
        const validAddon = writeMockAddon(
            "valid-probe",
            `module.exports = { startSession() {}, feedPcm() {}, finalizeSession() {}, closeSession() {} };`,
        );
        const invalidAddon = writeMockAddon(
            "invalid-probe",
            `module.exports = { notAnAddon: true };`,
        );

        process.env.BETTERAINOTE_VSTREAM_MODULE = validAddon;
        expect(probeVstreamPluginStatus()).toEqual({
            ready: true,
            reason: "ready",
        });

        process.env.BETTERAINOTE_VSTREAM_MODULE = invalidAddon;
        expect(probeVstreamPluginStatus()).toEqual({
            ready: false,
            reason: "invalid",
        });

        process.env.BETTERAINOTE_VSTREAM_MODULE = path.join(
            tempDir,
            "missing.cjs",
        );
        expect(probeVstreamPluginStatus()).toEqual({
            ready: false,
            reason: "not-installed",
        });

        delete process.env.BETTERAINOTE_VSTREAM_MODULE;
        process.env.VSTREAM_ASR_MODULE = validAddon;
        expect(probeVstreamPluginStatus()).toEqual({
            ready: true,
            reason: "ready",
        });
    });

    it("resolves bundled @mapleeve/vstream-asr from server/worker/resources anchors even when process.cwd() differs", () => {
        const isolatedCwd = path.join(tempDir, "other-cwd");
        const resourcesDir = path.join(tempDir, "App.app/Contents/Resources");
        const serverDir = path.join(resourcesDir, "server");
        const pkgDir = path.join(
            serverDir,
            "node_modules/@mapleeve/vstream-asr",
        );
        mkdirSync(isolatedCwd, { recursive: true });
        mkdirSync(pkgDir, { recursive: true });
        writeFileSync(
            path.join(pkgDir, "package.json"),
            JSON.stringify({ name: "@mapleeve/vstream-asr", main: "index.js" }),
            "utf8",
        );
        writeFileSync(
            path.join(pkgDir, "index.js"),
            `module.exports = { startSession() {}, feedPcm() {}, finalizeSession() {}, closeSession() {}, audioFormat() { return { sampleRate: 16000, channels: 1 }; } };`,
            "utf8",
        );

        // Isolated anchors without any node_modules report not-installed cleanly.
        expect(
            probeVstreamPluginStatus(null, {
                cwd: isolatedCwd,
                moduleFilename: null,
                importMetaUrl: null,
                entryScript: null,
                resourcesPath: null,
            }),
        ).toEqual({
            ready: false,
            reason: "not-installed",
        });

        // worker.cjs (__filename) anchor inside Contents/Resources/server
        expect(
            probeVstreamPluginStatus(null, {
                cwd: isolatedCwd,
                moduleFilename: path.join(serverDir, "worker.cjs"),
                importMetaUrl: null,
                entryScript: null,
                resourcesPath: null,
            }),
        ).toEqual({
            ready: true,
            reason: "ready",
        });

        // Next.js standalone nested server chunk (import.meta.url) walks up to server/node_modules
        const nextChunkUrl = pathToFileURL(
            path.join(serverDir, ".next/server/chunks/vstream-chunk.js"),
        ).href;
        expect(
            probeVstreamPluginStatus(null, {
                cwd: isolatedCwd,
                moduleFilename: null,
                importMetaUrl: nextChunkUrl,
                entryScript: null,
                resourcesPath: null,
            }),
        ).toEqual({
            ready: true,
            reason: "ready",
        });

        // Entry script (server.cjs) anchor
        expect(
            probeVstreamPluginStatus(null, {
                cwd: isolatedCwd,
                moduleFilename: null,
                importMetaUrl: null,
                entryScript: path.join(serverDir, "server.cjs"),
                resourcesPath: null,
            }),
        ).toEqual({
            ready: true,
            reason: "ready",
        });

        // Electron resourcesPath anchor
        expect(
            probeVstreamPluginStatus(null, {
                cwd: isolatedCwd,
                moduleFilename: null,
                importMetaUrl: null,
                entryScript: null,
                resourcesPath: resourcesDir,
            }),
        ).toEqual({
            ready: true,
            reason: "ready",
        });

        // Deduplicates identical anchors while preserving resolution order.
        const anchors = resolveVstreamRequireAnchors({
            cwd: serverDir,
            moduleFilename: path.join(serverDir, "worker.cjs"),
            importMetaUrl: pathToFileURL(path.join(serverDir, "worker.cjs"))
                .href,
            entryScript: path.join(serverDir, "worker.cjs"),
            resourcesPath: resourcesDir,
        });
        expect(anchors).toEqual([
            path.join(serverDir, "package.json"),
            path.join(serverDir, "worker.cjs"),
        ]);
    });

    it("treats a platform-mismatched native binding MODULE_NOT_FOUND inside the package as not-installed", () => {
        const serverDir = path.join(tempDir, "linux-server");
        const pkgDir = path.join(
            serverDir,
            "node_modules/@mapleeve/vstream-asr",
        );
        mkdirSync(pkgDir, { recursive: true });
        writeFileSync(
            path.join(pkgDir, "package.json"),
            JSON.stringify({ name: "@mapleeve/vstream-asr", main: "index.js" }),
            "utf8",
        );
        writeFileSync(
            path.join(pkgDir, "index.js"),
            `const err = new Error("Cannot find module 'vstream-asr-linux-x64-gnu'"); err.code = "MODULE_NOT_FOUND"; throw err;`,
            "utf8",
        );

        expect(
            probeVstreamPluginStatus(null, {
                cwd: serverDir,
                moduleFilename: null,
                importMetaUrl: null,
                entryScript: null,
                resourcesPath: null,
            }),
        ).toEqual({
            ready: false,
            reason: "not-installed",
        });
    });
});
