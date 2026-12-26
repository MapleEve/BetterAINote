import { type ChildProcess, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import Module from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { detectAudioFormat } from "@/lib/audio/detect-format";
import { isValidVstreamPackageName } from "@/lib/settings/transcription-settings-body";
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

const SAFE_AUDIO_EXTENSIONS = new Set([
    ".aac",
    ".flac",
    ".m4a",
    ".mp3",
    ".mp4",
    ".ogg",
    ".opus",
    ".wav",
    ".webm",
    ".wma",
]);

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
    /** Optional npm package name from user settings (never accepts filesystem paths). */
    moduleSpecifier?: string | null;
    ffmpegPath?: string;
    timeoutMs?: number;
}

/** Deterministic local failure produced by the vstream plugin or audio decoder. */
export class VstreamTranscriptionError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "VstreamTranscriptionError";
    }
}

export class VstreamPluginNotInstalledError extends VstreamTranscriptionError {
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

function resolveVstreamModuleCandidates(explicitSpecifier?: string | null): {
    candidates: string[];
    invalidExplicit: boolean;
} {
    const trimmedExplicit = explicitSpecifier?.trim();
    if (trimmedExplicit) {
        // User-supplied settings may only name an npm package; local paths are
        // strictly restricted to server-controlled environment variables.
        if (!isValidVstreamPackageName(trimmedExplicit)) {
            return { candidates: [], invalidExplicit: true };
        }
        return { candidates: [trimmedExplicit], invalidExplicit: false };
    }

    const envCandidates = [
        process.env.BETTERAINOTE_VSTREAM_MODULE?.trim(),
        process.env.VSTREAM_ASR_MODULE?.trim(),
    ].filter((value): value is string => Boolean(value));

    if (envCandidates.length > 0) {
        return {
            candidates: [...new Set(envCandidates)],
            invalidExplicit: false,
        };
    }

    return {
        candidates: [...DEFAULT_VSTREAM_MODULE_CANDIDATES],
        invalidExplicit: false,
    };
}

function fileUrlToLocalPath(url: string | null | undefined): string | null {
    if (!url || !url.startsWith("file:")) {
        return null;
    }
    try {
        const localPath = fileURLToPath(url);
        return path.isAbsolute(localPath) ? localPath : null;
    } catch {
        return null;
    }
}

function isDirectPathSpecifier(specifier: string): boolean {
    return (
        path.isAbsolute(specifier) ||
        specifier.startsWith("./") ||
        specifier.startsWith("../") ||
        specifier.startsWith(".\\") ||
        specifier.startsWith("..\\")
    );
}

export interface VstreamRequireAnchorOptions {
    cwd?: string;
    moduleFilename?: string | null;
    importMetaUrl?: string | null;
    entryScript?: string | null;
    resourcesPath?: string | null;
}

export function resolveVstreamRequireAnchors(
    options: VstreamRequireAnchorOptions = {},
): string[] {
    const cwd = options.cwd ?? process.cwd();
    const moduleFilename =
        options.moduleFilename !== undefined
            ? options.moduleFilename
            : typeof __filename === "string"
              ? __filename
              : null;
    const importMetaUrl = options.importMetaUrl ?? null;
    const entryScript =
        options.entryScript !== undefined
            ? options.entryScript
            : typeof process.argv[1] === "string" && process.argv[1].trim()
              ? path.resolve(cwd, process.argv[1])
              : null;
    const runtimeResourcesPath = (
        process as NodeJS.Process & { resourcesPath?: unknown }
    ).resourcesPath;
    const resourcesPath =
        options.resourcesPath !== undefined
            ? options.resourcesPath
            : typeof runtimeResourcesPath === "string"
              ? runtimeResourcesPath
              : null;

    const rawCandidates = [
        path.join(cwd, "package.json"),
        moduleFilename && path.isAbsolute(moduleFilename)
            ? moduleFilename
            : null,
        fileUrlToLocalPath(importMetaUrl),
        entryScript && path.isAbsolute(entryScript) ? entryScript : null,
        resourcesPath && path.isAbsolute(resourcesPath)
            ? path.join(resourcesPath, "server", "package.json")
            : null,
    ];

    const anchors: string[] = [];
    const seen = new Set<string>();
    for (const candidate of rawCandidates) {
        if (!candidate) continue;
        const normalized = path.resolve(candidate);
        if (!seen.has(normalized)) {
            seen.add(normalized);
            anchors.push(normalized);
        }
    }
    return anchors;
}

function loadOptionalNodeModule(
    specifier: string,
    anchorOptions?: VstreamRequireAnchorOptions,
): unknown {
    const createRuntimeRequire = Module.createRequire;
    const allAnchors = resolveVstreamRequireAnchors(anchorOptions);
    const anchors = isDirectPathSpecifier(specifier)
        ? allAnchors.slice(0, 1)
        : allAnchors;

    let lastNotFoundError: unknown = null;
    for (const anchor of anchors) {
        const runtimeRequire = createRuntimeRequire(anchor);
        let resolvedPath: string;
        try {
            resolvedPath = runtimeRequire.resolve(specifier);
        } catch (error) {
            if (isModuleNotFoundError(error)) {
                lastNotFoundError = error;
                continue;
            }
            throw error;
        }
        return runtimeRequire(resolvedPath);
    }

    throw (
        lastNotFoundError ??
        Object.assign(new Error(`Cannot find module '${specifier}'`), {
            code: "MODULE_NOT_FOUND",
        })
    );
}

function isModuleNotFoundError(error: unknown): boolean {
    if (!error || typeof error !== "object") {
        return false;
    }
    const code = (error as { code?: unknown }).code;
    return code === "MODULE_NOT_FOUND" || code === "ERR_MODULE_NOT_FOUND";
}

function resolveVstreamAddon(
    explicitSpecifier?: string | null,
    anchorOptions?: VstreamRequireAnchorOptions,
): {
    addon: VstreamAsrAddon | null;
    status: VstreamPluginStatus;
} {
    const { candidates, invalidExplicit } =
        resolveVstreamModuleCandidates(explicitSpecifier);
    if (invalidExplicit) {
        return {
            addon: null,
            status: { ready: false, reason: "invalid" },
        };
    }

    let sawInvalidExport = false;

    for (const specifier of candidates) {
        try {
            const loaded = loadOptionalNodeModule(specifier, anchorOptions);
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
    anchorOptions?: VstreamRequireAnchorOptions,
): VstreamPluginStatus {
    return resolveVstreamAddon(moduleSpecifier, anchorOptions).status;
}

function positiveFiniteInt(value: unknown, fallback: number): number {
    if (typeof value !== "number" || !Number.isFinite(value)) {
        return fallback;
    }
    const floored = Math.floor(value);
    return floored > 0 ? floored : fallback;
}

function resolveSafeAudioExtension(
    filename: string,
    audioBuffer: Buffer,
): string {
    const ext = path.extname(filename).toLowerCase();
    if (SAFE_AUDIO_EXTENSIONS.has(ext)) {
        return ext;
    }
    const detected = detectAudioFormat(audioBuffer).extension.toLowerCase();
    return SAFE_AUDIO_EXTENSIONS.has(detected) ? detected : ".bin";
}

/**
 * Extracts raw PCM data from a standard uncompressed PCM16 WAV buffer when its
 * sample rate and channel count already match the target format.
 * Streaming WAV headers with unknown data size (0 or 0xffffffff) return null
 * so they fall back to the audio decoder.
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
            if (
                !formatOk ||
                chunkSize === 0 ||
                chunkSize === 0xffffffff ||
                dataStart >= buffer.length
            ) {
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
    inputPath: string;
    channels: number;
    sampleRate: number;
    signal?: AbortSignal;
    onChild: (child: ChildProcess | null) => void;
}): Promise<Buffer> {
    const tempDir = mkdtempSync(
        path.join(os.tmpdir(), "betterainote-vstream-afconvert-"),
    );
    const outputPath = path.join(tempDir, "decoded.wav");
    let child: ChildProcess | null = null;

    try {
        await new Promise<void>((resolve, reject) => {
            const onAbort = () => {
                killChildProcess(child);
                params.onChild(null);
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
                    params.inputPath,
                    outputPath,
                ],
                { stdio: ["ignore", "ignore", "pipe"] },
            );
            params.onChild(child);

            let stderr = "";
            child.stderr?.on("data", (chunk: Buffer) => {
                if (stderr.length < 1024) {
                    stderr += chunk.toString("utf8");
                }
            });
            child.on("error", (error) => {
                params.signal?.removeEventListener("abort", onAbort);
                params.onChild(null);
                reject(
                    new VstreamTranscriptionError(
                        `afconvert failed to start: ${error.message}`,
                    ),
                );
            });
            child.on("close", (code) => {
                params.signal?.removeEventListener("abort", onAbort);
                params.onChild(null);
                if (params.signal?.aborted) {
                    reject(createAbortError(params.signal));
                } else if (code === 0) {
                    resolve();
                } else {
                    reject(
                        new VstreamTranscriptionError(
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
            throw new VstreamTranscriptionError(
                "Failed to extract PCM audio after decoding",
            );
        }
        return pcm;
    } finally {
        killChildProcess(child);
        params.onChild(null);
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
    inputPath: string;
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
        inputPath,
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
        inputPath,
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
        stdio: ["ignore", "pipe", "pipe"],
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
                            : new VstreamTranscriptionError(
                                  "Failed to feed PCM frame",
                              ),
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
                    new VstreamTranscriptionError(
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
                            : new VstreamTranscriptionError(
                                  "Failed to feed trailing PCM frame",
                              ),
                    );
                    return;
                }
            }
            succeed();
        });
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
        const sampleRate = positiveFiniteInt(
            format?.sampleRate,
            DEFAULT_SAMPLE_RATE,
        );
        const channels = positiveFiniteInt(format?.channels, DEFAULT_CHANNELS);
        const derivedFrameBytes =
            format?.frameSamples !== undefined
                ? positiveFiniteInt(format.frameSamples, 0) * channels * 2
                : 0;
        const frameBytes = positiveFiniteInt(
            format?.frameBytes ??
                (derivedFrameBytes > 0 ? derivedFrameBytes : undefined),
            DEFAULT_FRAME_BYTES,
        );
        const encoding = format?.encoding || "pcm_s16le";

        const configJson = JSON.stringify({
            sampleRate,
            channels,
            encoding,
            ...(options.language ? { language: options.language } : {}),
        });

        let handle: number | null = null;
        let activeChild: ChildProcess | null = null;
        let tempInputDir: string | null = null;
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

        // Internal abort controller links timeout, addon errors, and external
        // cancellation so ffmpeg/afconvert subprocesses always terminate immediately.
        const decodeController = new AbortController();

        let resolveReady: (() => void) | null = null;
        let rejectReady: ((error: Error) => void) | null = null;
        let resolveDone: (() => void) | null = null;
        let rejectDone: ((error: Error) => void) | null = null;

        const readyPromise = new Promise<void>((resolve, reject) => {
            resolveReady = resolve;
            rejectReady = reject;
        });
        readyPromise.catch(() => {});

        const donePromise = new Promise<void>((resolve, reject) => {
            resolveDone = resolve;
            rejectDone = reject;
        });
        donePromise.catch(() => {});

        const markFailed = (error: Error) => {
            if (terminalError || completed) return;
            terminalError = error;
            if (!decodeController.signal.aborted) {
                decodeController.abort(error);
            }
            killChildProcess(activeChild);
            rejectReady?.(error);
            rejectDone?.(error);
        };

        const markCompleted = () => {
            if (terminalError || completed) return;
            completed = true;
            if (!decodeController.signal.aborted) {
                decodeController.abort();
            }
            resolveReady?.();
            resolveDone?.();
        };

        const onAbort = () => {
            markFailed(createAbortError(options.signal));
        };

        options.signal?.addEventListener("abort", onAbort, { once: true });

        if (this.timeoutMs > 0 && Number.isFinite(this.timeoutMs)) {
            timeoutId = setTimeout(() => {
                markFailed(
                    new VstreamTranscriptionError(
                        "vstream transcription timed out",
                    ),
                );
            }, this.timeoutMs);
        }

        const onEvent = (err: unknown, eventJson: string) => {
            if (err) {
                markFailed(
                    new VstreamTranscriptionError(
                        err instanceof Error
                            ? err.message
                            : typeof err === "string"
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
                markFailed(new VstreamTranscriptionError(message));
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

                if (parsed.stage === "session_final") {
                    const finalText =
                        (typeof parsed.text === "string" &&
                            parsed.text.trim()) ||
                        (typeof parsed.processed === "string" &&
                            parsed.processed.trim()) ||
                        "";
                    if (finalText.length > 0) {
                        sessionFinalText = finalText;
                    }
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
                // Always feed ffmpeg/afconvert a seekable file path so containers
                // with trailing moov atoms (e.g. non-faststart .m4a/.mp4) decode reliably.
                let decoderInputPath = options.audioPath;
                if (!decoderInputPath) {
                    tempInputDir = mkdtempSync(
                        path.join(os.tmpdir(), "betterainote-vstream-input-"),
                    );
                    const safeExt = resolveSafeAudioExtension(
                        filename,
                        audioBuffer,
                    );
                    decoderInputPath = path.join(
                        tempInputDir,
                        `input${safeExt}`,
                    );
                    writeFileSync(decoderInputPath, audioBuffer);
                }

                const ffmpegBin =
                    this.ffmpegPath ||
                    process.env.FFMPEG_PATH?.trim() ||
                    "ffmpeg";
                try {
                    await streamFfmpegPcmFrames({
                        inputPath: decoderInputPath,
                        channels,
                        ffmpegBin,
                        frameBytes,
                        sampleRate,
                        signal: decodeController.signal,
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
                            inputPath: decoderInputPath,
                            channels,
                            sampleRate,
                            signal: decodeController.signal,
                            onChild: (child) => {
                                activeChild = child;
                            },
                        });
                        await feedBufferInFrames({
                            pcmBuffer: decodedPcm,
                            frameBytes,
                            shouldStop,
                            onFrame: feedFrame,
                        });
                    } else if (isMissingFfmpeg) {
                        throw new VstreamTranscriptionError(
                            "Audio decoder (ffmpeg) is not available for vstream transcription",
                        );
                    } else if (terminalError) {
                        throw terminalError;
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
            if (!decodeController.signal.aborted) {
                decodeController.abort();
            }
            killChildProcess(activeChild);
            if (tempInputDir) {
                rmSync(tempInputDir, { force: true, recursive: true });
            }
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
