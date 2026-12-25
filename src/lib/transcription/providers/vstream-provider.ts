import { type ChildProcess, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import Module from "node:module";
import os from "node:os";
import path from "node:path";
import type {
    TranscriptionOptions,
    TranscriptionProvider,
    TranscriptionResult,
} from "./types";

export const DEFAULT_VSTREAM_MODULE_CANDIDATES = [
    "vstream-asr",
    "@mapleeve/vstream-asr",
] as const;

export const VSTREAM_NOT_CONFIGURED_ERROR =
    "vstream transcription plugin is not installed";

const DEFAULT_SAMPLE_RATE = 16_000;
const DEFAULT_CHANNELS = 1;
const DEFAULT_FRAME_BYTES = 3_200; // 100ms @ 16kHz, mono, s16le
const DEFAULT_TIMEOUT_MS = 10 * 60 * 1000;
const FRAMES_PER_YIELD = 8;

export interface VstreamAsrAudioFormat {
    sampleRate: number;
    channels: number;
    frameSamples?: number;
    frameBytes?: number;
    encoding?: string;
}

export interface VstreamAsrAddon {
    startSession(
        configJson: string,
        onEvent: (err: unknown, eventJson: string) => void,
    ): number;
    feedPcm(handle: number, pcm: Buffer): void;
    finalizeSession(handle: number): void;
    closeSession(handle: number): void;
    isConnected?(handle: number): boolean;
    audioFormat?(): VstreamAsrAudioFormat;
}

export type VstreamPluginStatusReason = "ready" | "not-installed" | "invalid";

export interface VstreamPluginStatus {
    ready: boolean;
    reason: VstreamPluginStatusReason;
}

export interface VstreamProviderOptions {
    moduleSpecifier?: string | null;
    ffmpegPath?: string;
    timeoutMs?: number;
}

export class VstreamPluginNotInstalledError extends Error {
    constructor(message = VSTREAM_NOT_CONFIGURED_ERROR) {
        super(message);
        this.name = "VstreamPluginNotInstalledError";
    }
}

function isVstreamAddon(candidate: unknown): candidate is VstreamAsrAddon {
    if (!candidate || typeof candidate !== "object") {
        return false;
    }

    const record = candidate as Record<string, unknown>;
    return (
        typeof record.startSession === "function" &&
        typeof record.feedPcm === "function" &&
        typeof record.finalizeSession === "function" &&
        typeof record.closeSession === "function"
    );
}

function unwrapAddonExport(loaded: unknown): VstreamAsrAddon | null {
    if (isVstreamAddon(loaded)) {
        return loaded;
    }
    if (
        loaded &&
        typeof loaded === "object" &&
        "default" in loaded &&
        isVstreamAddon((loaded as { default: unknown }).default)
    ) {
        return (loaded as { default: VstreamAsrAddon }).default;
    }
    return null;
}

function resolveVstreamModuleCandidates(
    explicitSpecifier?: string | null,
): string[] {
    const trimmedExplicit = explicitSpecifier?.trim();
    if (trimmedExplicit) {
        return [trimmedExplicit];
    }

    const envCandidates = [
        process.env.BETTERAINOTE_VSTREAM_MODULE?.trim(),
        process.env.VSTREAM_ASR_MODULE?.trim(),
    ].filter((value): value is string => Boolean(value));

    if (envCandidates.length > 0) {
        return [...new Set(envCandidates)];
    }

    return [...DEFAULT_VSTREAM_MODULE_CANDIDATES];
}

function loadOptionalNodeModule(specifier: string): unknown {
    const createRuntimeRequire = Module.createRequire;
    const runtimeRequire = createRuntimeRequire(
        path.join(process.cwd(), "package.json"),
    );
    return runtimeRequire(specifier);
}

function isModuleNotFoundError(error: unknown): boolean {
    if (!error || typeof error !== "object") {
        return false;
    }
    const code = (error as { code?: unknown }).code;
    return code === "MODULE_NOT_FOUND" || code === "ERR_MODULE_NOT_FOUND";
}

function resolveVstreamAddon(explicitSpecifier?: string | null): {
    addon: VstreamAsrAddon | null;
    status: VstreamPluginStatus;
} {
    const candidates = resolveVstreamModuleCandidates(explicitSpecifier);
    let sawInvalidExport = false;

    for (const specifier of candidates) {
        try {
            const loaded = loadOptionalNodeModule(specifier);
            const addon = unwrapAddonExport(loaded);
            if (addon) {
                return {
                    addon,
                    status: { ready: true, reason: "ready" },
                };
            }
            sawInvalidExport = true;
        } catch (error) {
            if (!isModuleNotFoundError(error)) {
                sawInvalidExport = true;
            }
        }
    }

    return {
        addon: null,
        status: {
            ready: false,
            reason: sawInvalidExport ? "invalid" : "not-installed",
        },
    };
}

export function probeVstreamPluginStatus(
    moduleSpecifier?: string | null,
): VstreamPluginStatus {
    return resolveVstreamAddon(moduleSpecifier).status;
}

/**
 * Extracts raw PCM data from a standard uncompressed PCM16 WAV buffer when its
 * sample rate and channel count already match the target format.
 */
function extractMatchingPcm16Wav(
    buffer: Buffer,
    targetSampleRate: number,
    targetChannels: number,
): Buffer | null {
    if (
        buffer.length < 44 ||
        buffer.toString("ascii", 0, 4) !== "RIFF" ||
        buffer.toString("ascii", 8, 12) !== "WAVE"
    ) {
        return null;
    }

    let offset = 12;
    let formatOk = false;
    while (offset + 8 <= buffer.length) {
        const chunkId = buffer.toString("ascii", offset, offset + 4);
        const chunkSize = buffer.readUInt32LE(offset + 4);
        const dataStart = offset + 8;
        const dataEnd = Math.min(dataStart + chunkSize, buffer.length);

        if (
            chunkId === "fmt " &&
            chunkSize >= 16 &&
            dataEnd >= dataStart + 16
        ) {
            const audioFormat = buffer.readUInt16LE(dataStart);
            const channels = buffer.readUInt16LE(dataStart + 2);
            const sampleRate = buffer.readUInt32LE(dataStart + 4);
            const bitsPerSample = buffer.readUInt16LE(dataStart + 14);
            formatOk =
                audioFormat === 1 &&
                channels === targetChannels &&
                sampleRate === targetSampleRate &&
                bitsPerSample === 16;
        } else if (chunkId === "data") {
            if (!formatOk) {
                return null;
            }
            return buffer.subarray(dataStart, dataEnd);
        }

        offset = dataStart + chunkSize + (chunkSize % 2);
    }

    return null;
}

function createAbortError(signal?: AbortSignal): Error {
    const reason = signal?.reason;
    if (reason instanceof Error) {
        return reason;
    }
    const error = new Error(
        typeof reason === "string" && reason.trim()
            ? reason
            : "vstream transcription aborted",
    );
    error.name = "AbortError";
    return error;
}

function yieldToEventLoop(): Promise<void> {
    return new Promise((resolve) => setImmediate(resolve));
}

function killChildProcess(child: ChildProcess | null) {
    if (!child || child.killed || child.exitCode !== null) {
        return;
    }
    try {
        child.kill("SIGKILL");
    } catch {
        // Ignore already exited processes.
    }
}

async function decodeWithAfconvertMacOS(params: {
    audioBuffer: Buffer;
    audioPath?: string;
    channels: number;
    sampleRate: number;
    signal?: AbortSignal;
}): Promise<Buffer> {
    const tempDir = mkdtempSync(
        path.join(os.tmpdir(), "betterainote-vstream-afconvert-"),
    );
    const inputPath = params.audioPath ?? path.join(tempDir, "input-audio.bin");
    const outputPath = path.join(tempDir, "decoded.wav");
    let child: ChildProcess | null = null;

    try {
        if (!params.audioPath) {
            writeFileSync(inputPath, params.audioBuffer);
        }

        await new Promise<void>((resolve, reject) => {
            const onAbort = () => {
                killChildProcess(child);
                reject(createAbortError(params.signal));
            };

            if (params.signal?.aborted) {
                reject(createAbortError(params.signal));
                return;
            }

            params.signal?.addEventListener("abort", onAbort, { once: true });
            child = spawn(
                "/usr/bin/afconvert",
                [
                    "-f",
                    "WAVE",
                    "-d",
                    `LEI16@${params.sampleRate}`,
                    "-c",
                    String(params.channels),
                    inputPath,
                    outputPath,
                ],
                { stdio: ["ignore", "ignore", "pipe"] },
            );

            let stderr = "";
            child.stderr?.on("data", (chunk: Buffer) => {
                if (stderr.length < 1024) {
                    stderr += chunk.toString("utf8");
                }
            });
            child.on("error", (error) => {
                params.signal?.removeEventListener("abort", onAbort);
                reject(error);
            });
            child.on("close", (code) => {
                params.signal?.removeEventListener("abort", onAbort);
                if (code === 0) {
                    resolve();
                } else {
                    reject(
                        new Error(
                            stderr.trim() ||
                                `afconvert failed with exit code ${code ?? "unknown"}`,
                        ),
                    );
                }
            });
        });

        const wavBuffer = readFileSync(outputPath);
        const pcm = extractMatchingPcm16Wav(
            wavBuffer,
            params.sampleRate,
            params.channels,
        );
        if (!pcm) {
            throw new Error("Failed to extract PCM audio after decoding");
        }
        return pcm;
    } finally {
        killChildProcess(child);
        rmSync(tempDir, { force: true, recursive: true });
    }
}

async function feedBufferInFrames(params: {
    pcmBuffer: Buffer;
    frameBytes: number;
    shouldStop: () => boolean;
    onFrame: (frame: Buffer) => void;
}) {
    const { pcmBuffer, frameBytes, shouldStop, onFrame } = params;
    let framesFed = 0;

    for (let offset = 0; offset < pcmBuffer.length; offset += frameBytes) {
        if (shouldStop()) {
            return;
        }
        const frame = pcmBuffer.subarray(
            offset,
            Math.min(offset + frameBytes, pcmBuffer.length),
        );
        onFrame(frame);
        framesFed += 1;
        if (framesFed % FRAMES_PER_YIELD === 0) {
            await yieldToEventLoop();
        }
    }
}

async function streamFfmpegPcmFrames(params: {
    audioBuffer: Buffer;
    audioPath?: string;
    channels: number;
    ffmpegBin: string;
    frameBytes: number;
    sampleRate: number;
    signal?: AbortSignal;
    shouldStop: () => boolean;
    onChild: (child: ChildProcess | null) => void;
    onFrame: (frame: Buffer) => void;
}): Promise<void> {
    const {
        audioBuffer,
        audioPath,
        channels,
        ffmpegBin,
        frameBytes,
        sampleRate,
        signal,
        shouldStop,
        onChild,
        onFrame,
    } = params;

    const args = [
        "-v",
        "error",
        "-i",
        audioPath ?? "pipe:0",
        "-f",
        "s16le",
        "-acodec",
        "pcm_s16le",
        "-ac",
        String(channels),
        "-ar",
        String(sampleRate),
        "pipe:1",
    ];

    const child = spawn(ffmpegBin, args, {
        stdio: [audioPath ? "ignore" : "pipe", "pipe", "pipe"],
    });
    onChild(child);

    let stderr = "";
    let pending: Buffer = Buffer.alloc(0);
    let settled = false;

    return new Promise<void>((resolve, reject) => {
        const fail = (error: Error) => {
            if (settled) return;
            settled = true;
            signal?.removeEventListener("abort", onAbort);
            killChildProcess(child);
            onChild(null);
            reject(error);
        };

        const succeed = () => {
            if (settled) return;
            settled = true;
            signal?.removeEventListener("abort", onAbort);
            onChild(null);
            resolve();
        };

        const onAbort = () => {
            fail(createAbortError(signal));
        };

        if (signal?.aborted) {
            onAbort();
            return;
        }
        signal?.addEventListener("abort", onAbort, { once: true });

        child.stderr?.on("data", (chunk: Buffer) => {
            if (stderr.length < 1024) {
                stderr += chunk.toString("utf8");
            }
        });

        child.stdout?.on("data", (chunk: Buffer) => {
            if (settled || shouldStop()) {
                killChildProcess(child);
                return;
            }
            pending =
                pending.length > 0 ? Buffer.concat([pending, chunk]) : chunk;

            while (pending.length >= frameBytes) {
                if (shouldStop()) {
                    killChildProcess(child);
                    return;
                }
                const frame = pending.subarray(0, frameBytes);
                pending = pending.subarray(frameBytes);
                try {
                    onFrame(frame);
                } catch (error) {
                    fail(
                        error instanceof Error
                            ? error
                            : new Error("Failed to feed PCM frame"),
                    );
                    return;
                }
            }
        });

        child.on("error", (error: NodeJS.ErrnoException) => {
            fail(error);
        });

        child.on("close", (code) => {
            if (settled) return;
            if (shouldStop()) {
                succeed();
                return;
            }
            if (code !== 0) {
                fail(
                    new Error(
                        stderr.trim() ||
                            `ffmpeg exited with code ${code ?? "unknown"}`,
                    ),
                );
                return;
            }
            if (pending.length > 0) {
                try {
                    onFrame(pending);
                    pending = Buffer.alloc(0);
                } catch (error) {
                    fail(
                        error instanceof Error
                            ? error
                            : new Error("Failed to feed trailing PCM frame"),
                    );
                    return;
                }
            }
            succeed();
        });

        if (!audioPath && child.stdin) {
            child.stdin.on("error", () => {
                // Ignore EPIPE when ffmpeg closes early or aborts.
            });
            child.stdin.end(audioBuffer);
        }
    });
}

function joinTranscriptParts(parts: string[]): string {
    const cleaned = parts.map((part) => part.trim()).filter(Boolean);
    if (cleaned.length === 0) {
        return "";
    }
    let combined = cleaned[0];
    for (let index = 1; index < cleaned.length; index += 1) {
        const next = cleaned[index];
        const needsSpace =
            /[A-Za-z0-9.,!?;:]$/.test(combined) && /^[A-Za-z0-9]/.test(next);
        combined += needsSpace ? ` ${next}` : next;
    }
    return combined;
}

interface ParsedVstreamEvent {
    type?: string;
    event?: string;
    stage?: string;
    text?: string;
    processed?: string;
    stable?: string;
    final?: string | boolean;
    isFinal?: boolean;
    language?: string;
    detectedLanguage?: string;
    message?: string;
    error?: string;
}

export class VstreamTranscriptionProvider implements TranscriptionProvider {
    private readonly moduleSpecifier: string | null;
    private readonly ffmpegPath: string | null;
    private readonly timeoutMs: number;

    constructor(options: VstreamProviderOptions = {}) {
        this.moduleSpecifier = options.moduleSpecifier?.trim() || null;
        this.ffmpegPath = options.ffmpegPath?.trim() || null;
        this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    }

    async transcribe(
        audioBuffer: Buffer,
        filename: string,
        options: TranscriptionOptions,
    ): Promise<TranscriptionResult> {
        if (options.signal?.aborted) {
            throw createAbortError(options.signal);
        }

        const { addon } = resolveVstreamAddon(this.moduleSpecifier);
        if (!addon) {
            throw new VstreamPluginNotInstalledError();
        }

        const format = addon.audioFormat?.();
        const sampleRate = format?.sampleRate || DEFAULT_SAMPLE_RATE;
        const channels = format?.channels || DEFAULT_CHANNELS;
        const frameBytes =
            format?.frameBytes ||
            (format?.frameSamples
                ? format.frameSamples * channels * 2
                : DEFAULT_FRAME_BYTES);
        const encoding = format?.encoding || "pcm_s16le";

        const configJson = JSON.stringify({
            sampleRate,
            channels,
            encoding,
            ...(options.language ? { language: options.language } : {}),
        });

        let handle: number | null = null;
        let activeChild: ChildProcess | null = null;
        let timeoutId: ReturnType<typeof setTimeout> | null = null;
        let closedSession = false;
        let terminalError: Error | null = null;
        let completed = false;
        let isReady = false;

        let sessionFinalText: string | null = null;
        let latestProcessedText: string | null = null;
        let latestStableText: string | null = null;
        let latestFallbackText: string | null = null;
        const finalizedParts: string[] = [];
        let detectedLanguage: string | null = null;

        let resolveReady: (() => void) | null = null;
        let rejectReady: ((error: Error) => void) | null = null;
        let resolveDone: (() => void) | null = null;
        let rejectDone: ((error: Error) => void) | null = null;

        const readyPromise = new Promise<void>((resolve, reject) => {
            resolveReady = resolve;
            rejectReady = reject;
        });
        // Prevent unhandled rejection if an error fires before readyPromise is awaited.
        readyPromise.catch(() => {});

        const donePromise = new Promise<void>((resolve, reject) => {
            resolveDone = resolve;
            rejectDone = reject;
        });
        donePromise.catch(() => {});

        const markFailed = (error: Error) => {
            if (terminalError || completed) return;
            terminalError = error;
            killChildProcess(activeChild);
            rejectReady?.(error);
            rejectDone?.(error);
        };

        const markCompleted = () => {
            if (terminalError || completed) return;
            completed = true;
            resolveReady?.();
            resolveDone?.();
        };

        const onAbort = () => {
            markFailed(createAbortError(options.signal));
        };

        options.signal?.addEventListener("abort", onAbort, { once: true });

        if (this.timeoutMs > 0 && Number.isFinite(this.timeoutMs)) {
            timeoutId = setTimeout(() => {
                markFailed(new Error("vstream transcription timed out"));
            }, this.timeoutMs);
        }

        const onEvent = (err: unknown, eventJson: string) => {
            if (err) {
                markFailed(
                    err instanceof Error
                        ? err
                        : new Error(
                              typeof err === "string"
                                  ? err
                                  : "vstream session callback error",
                          ),
                );
                return;
            }

            let parsed: ParsedVstreamEvent;
            try {
                parsed = JSON.parse(eventJson) as ParsedVstreamEvent;
            } catch {
                return;
            }

            const eventType = (parsed.type ?? parsed.event ?? "").toLowerCase();

            if (eventType === "ready") {
                isReady = true;
                resolveReady?.();
                return;
            }

            if (eventType === "error") {
                const message =
                    (typeof parsed.message === "string" &&
                        parsed.message.trim()) ||
                    (typeof parsed.error === "string" && parsed.error.trim()) ||
                    "vstream transcription failed";
                markFailed(new Error(message));
                return;
            }

            if (
                eventType === "close" ||
                eventType === "closed" ||
                eventType === "end" ||
                eventType === "done"
            ) {
                markCompleted();
                return;
            }

            if (eventType === "transcript") {
                const lang =
                    parsed.detectedLanguage?.trim() || parsed.language?.trim();
                if (lang) {
                    detectedLanguage = lang;
                }

                if (
                    parsed.stage === "session_final" &&
                    typeof parsed.text === "string"
                ) {
                    sessionFinalText = parsed.text.trim();
                    markCompleted();
                    return;
                }

                if (
                    typeof parsed.processed === "string" &&
                    parsed.processed.trim()
                ) {
                    latestProcessedText = parsed.processed.trim();
                }

                if (typeof parsed.stable === "string" && parsed.stable.trim()) {
                    latestStableText = parsed.stable.trim();
                }

                if (typeof parsed.final === "string" && parsed.final.trim()) {
                    finalizedParts.push(parsed.final.trim());
                } else if (
                    typeof parsed.text === "string" &&
                    parsed.text.trim()
                ) {
                    const text = parsed.text.trim();
                    latestFallbackText = text;
                    if (
                        parsed.stage === "final" ||
                        parsed.isFinal === true ||
                        parsed.final === true
                    ) {
                        finalizedParts.push(text);
                    }
                }
            }
        };

        try {
            handle = addon.startSession(configJson, onEvent);

            if (
                !isReady &&
                typeof addon.isConnected === "function" &&
                !addon.isConnected(handle)
            ) {
                await readyPromise;
            }

            if (terminalError) {
                throw terminalError;
            }

            const directPcm = filename.toLowerCase().endsWith(".pcm")
                ? audioBuffer
                : extractMatchingPcm16Wav(audioBuffer, sampleRate, channels);

            const sessionHandle = handle;
            const feedFrame = (frame: Buffer) => {
                addon.feedPcm(sessionHandle, frame);
            };
            const shouldStop = () =>
                Boolean(terminalError || completed || options.signal?.aborted);

            if (directPcm) {
                await feedBufferInFrames({
                    pcmBuffer: directPcm,
                    frameBytes,
                    shouldStop,
                    onFrame: feedFrame,
                });
            } else {
                const ffmpegBin =
                    this.ffmpegPath ||
                    process.env.FFMPEG_PATH?.trim() ||
                    "ffmpeg";
                try {
                    await streamFfmpegPcmFrames({
                        audioBuffer,
                        audioPath: options.audioPath,
                        channels,
                        ffmpegBin,
                        frameBytes,
                        sampleRate,
                        signal: options.signal,
                        shouldStop,
                        onChild: (child) => {
                            activeChild = child;
                        },
                        onFrame: feedFrame,
                    });
                } catch (error) {
                    const isMissingFfmpeg =
                        (error as NodeJS.ErrnoException)?.code === "ENOENT";
                    if (isMissingFfmpeg && process.platform === "darwin") {
                        const decodedPcm = await decodeWithAfconvertMacOS({
                            audioBuffer,
                            audioPath: options.audioPath,
                            channels,
                            sampleRate,
                            signal: options.signal,
                        });
                        await feedBufferInFrames({
                            pcmBuffer: decodedPcm,
                            frameBytes,
                            shouldStop,
                            onFrame: feedFrame,
                        });
                    } else if (isMissingFfmpeg) {
                        throw new Error(
                            "Audio decoder (ffmpeg) is not available for vstream transcription",
                        );
                    } else {
                        throw error;
                    }
                }
            }

            if (terminalError) {
                throw terminalError;
            }
            if (options.signal?.aborted) {
                throw createAbortError(options.signal);
            }

            if (!completed) {
                addon.finalizeSession(sessionHandle);
                await donePromise;
            }

            if (terminalError) {
                throw terminalError;
            }

            const text =
                sessionFinalText ??
                latestProcessedText ??
                (finalizedParts.length > 0
                    ? joinTranscriptParts(finalizedParts)
                    : null) ??
                latestStableText ??
                latestFallbackText ??
                "";

            return {
                text,
                detectedLanguage,
            };
        } finally {
            if (timeoutId) {
                clearTimeout(timeoutId);
            }
            options.signal?.removeEventListener("abort", onAbort);
            killChildProcess(activeChild);
            if (handle !== null && !closedSession) {
                closedSession = true;
                try {
                    addon.closeSession(handle);
                } catch {
                    // Never mask the primary transcription result or error.
                }
            }
        }
    }
}
