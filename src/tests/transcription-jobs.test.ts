import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createClient } from "@libsql/client";
import { beforeEach, describe, expect, it, type Mock, vi } from "vitest";

vi.mock("@/db", () => {
    const db = {
        select: vi.fn(),
        insert: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
    };
    return {
        db,
        withLibraryWriteTransaction: vi.fn(
            (callback: (transaction: typeof db) => unknown) => callback(db),
        ),
    };
});

vi.mock("@/lib/encryption", () => ({
    decrypt: vi.fn((value: string) => `decrypted:${value}`),
}));

vi.mock("@/lib/storage/factory", () => ({
    createUserStorageProvider: vi.fn().mockResolvedValue({
        downloadFile: vi.fn().mockResolvedValue(Buffer.from("audio-bytes")),
    }),
}));

vi.mock("@/server/modules/transcription/transcribe-recording", () => ({
    PRIVATE_TRANSCRIPTION_MODEL:
        "voice-transcribe:whisper-large-v3+pyannote-3.1",
    normalizeTranscriptionError: vi.fn((error: Error) => error.message),
    persistTranscriptionResult: vi.fn(),
    transcribeRecording: vi.fn(),
}));

vi.mock("@/lib/transcription/providers/voice-transcribe-provider", () => ({
    getVoiceTranscribeResult: vi.fn(),
    normalizeVoiceTranscribeJobError: vi.fn(
        (job: { error?: string }) => job.error || "remote failed",
    ),
    pollVoiceTranscribeJob: vi.fn().mockResolvedValue({
        status: "queued",
    }),
    submitVoiceTranscribeJob: vi.fn(),
}));

import { db, withLibraryWriteTransaction } from "@/db";
import {
    enqueueTranscriptionJobs,
    hasTranscriptionCapability,
    serializeTranscriptionJob,
} from "@/server/modules/transcription/jobs";

function mockWhereLimitSelect(value: unknown) {
    return {
        from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
                limit: vi.fn().mockResolvedValue(value),
            }),
        }),
    };
}

function mockWhereSelect(value: unknown) {
    return {
        from: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue(value),
        }),
    };
}

async function applyLibraryBaseline(databasePath: string) {
    const client = createClient({ url: pathToFileURL(databasePath).href });
    const migration = readFileSync(
        path.join(
            process.cwd(),
            "src/db/migrations/library/0000_library_baseline.sql",
        ),
        "utf8",
    );
    for (const statement of migration
        .split("--> statement-breakpoint")
        .map((value) => value.trim())
        .filter(Boolean)) {
        await client.execute(statement);
    }
    return client;
}

describe("transcription jobs", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        (db.select as Mock).mockReset();
        (db.insert as Mock).mockReset();
        (db.update as Mock).mockReset();
        (withLibraryWriteTransaction as Mock)
            .mockReset()
            .mockImplementation((callback) => callback(db));
    });

    it("serializes only public job state for the API", () => {
        expect(
            serializeTranscriptionJob({
                id: "job-1",
                recordingId: "rec-1",
                status: "pending",
                force: false,
                provider: null,
                model: null,
                providerJobId: null,
                remoteStatus: null,
                attempts: 0,
                compressionWarning: null,
                lastError: null,
                requestedAt: new Date("2026-04-18T10:00:00.000Z"),
                startedAt: null,
                submittedAt: null,
                lastPolledAt: null,
                completedAt: null,
                nextPollAt: null,
                updatedAt: new Date("2026-04-18T10:00:00.000Z"),
                userId: "user-1",
            } as never),
        ).toEqual({
            status: "pending",
            remoteStatus: null,
            requestedAt: "2026-04-18T10:00:00.000Z",
        });
    });

    it("detects transcription capability from either private URL or stored credentials", async () => {
        (db.select as Mock)
            .mockReturnValueOnce({
                from: vi.fn().mockReturnValue({
                    where: vi.fn().mockReturnValue({
                        limit: vi.fn().mockResolvedValue([
                            {
                                privateTranscriptionBaseUrl:
                                    "http://transcribe.example.test:8780",
                            },
                        ]),
                    }),
                }),
            })
            .mockReturnValueOnce(mockWhereSelect([]));

        await expect(hasTranscriptionCapability("user-1")).resolves.toBe(true);
    });

    it("does not treat title-generation credentials as transcription capability", async () => {
        (db.select as Mock)
            .mockReturnValueOnce({
                from: vi.fn().mockReturnValue({
                    where: vi.fn().mockReturnValue({
                        limit: vi.fn().mockResolvedValue([
                            {
                                privateTranscriptionBaseUrl: null,
                            },
                        ]),
                    }),
                }),
            })
            .mockReturnValueOnce(
                mockWhereSelect([
                    {
                        id: "cred-title",
                        provider: "title-generation",
                        apiKey: "encrypted:title-key",
                        baseUrl: null,
                        defaultModel: null,
                        isDefaultTranscription: false,
                    },
                ]),
            );

        await expect(hasTranscriptionCapability("user-1")).resolves.toBe(false);
    });

    it("detects transcription capability when vstream engine is selected and plugin is ready", async () => {
        const dir = mkdtempSync(
            path.join(tmpdir(), "betterainote-vstream-cap-"),
        );
        const pluginPath = path.join(dir, "mock-vstream.cjs");
        const { writeFileSync } = await import("node:fs");
        writeFileSync(
            pluginPath,
            "module.exports = { startSession() {}, feedPcm() {}, finalizeSession() {}, closeSession() {} };",
            "utf8",
        );

        const prevEnv = process.env.BETTERAINOTE_VSTREAM_MODULE;
        try {
            process.env.BETTERAINOTE_VSTREAM_MODULE = pluginPath;
            (db.select as Mock)
                .mockReturnValueOnce({
                    from: vi.fn().mockReturnValue({
                        where: vi.fn().mockReturnValue({
                            limit: vi.fn().mockResolvedValue([
                                {
                                    privateTranscriptionBaseUrl: null,
                                    transcriptionEngine: "vstream",
                                    vstreamModuleSpecifier: null,
                                },
                            ]),
                        }),
                    }),
                })
                .mockReturnValueOnce(mockWhereSelect([]));

            await expect(hasTranscriptionCapability("user-1")).resolves.toBe(
                true,
            );

            process.env.BETTERAINOTE_VSTREAM_MODULE = path.join(
                dir,
                "missing-vstream.cjs",
            );
            (db.select as Mock)
                .mockReturnValueOnce({
                    from: vi.fn().mockReturnValue({
                        where: vi.fn().mockReturnValue({
                            limit: vi.fn().mockResolvedValue([
                                {
                                    privateTranscriptionBaseUrl: null,
                                    transcriptionEngine: "vstream",
                                    vstreamModuleSpecifier: null,
                                },
                            ]),
                        }),
                    }),
                })
                .mockReturnValueOnce(mockWhereSelect([]));

            await expect(hasTranscriptionCapability("user-1")).resolves.toBe(
                false,
            );
        } finally {
            if (prevEnv === undefined) {
                delete process.env.BETTERAINOTE_VSTREAM_MODULE;
            } else {
                process.env.BETTERAINOTE_VSTREAM_MODULE = prevEnv;
            }
            rmSync(dir, { force: true, recursive: true });
        }
    });

    it("enqueues unique new jobs atomically", async () => {
        for (const recordingId of ["rec-1", "rec-2"]) {
            (db.select as Mock)
                .mockReturnValueOnce(mockWhereLimitSelect([]))
                .mockReturnValueOnce(
                    mockWhereLimitSelect([{ id: recordingId }]),
                );
        }
        const values = vi.fn().mockResolvedValue(undefined);
        (db.insert as Mock).mockReturnValue({
            values,
        });

        const result = await enqueueTranscriptionJobs(
            "user-1",
            ["rec-1", "rec-1", "rec-2"],
            { force: true },
        );

        expect(result).toEqual({ queued: 2 });
        expect(values).toHaveBeenCalledTimes(2);
    });

    it("keeps duplicate active jobs intact even when force is requested", async () => {
        const activeJob = {
            id: "job-active",
            userId: "user-1",
            recordingId: "rec-1",
            status: "processing",
            providerJobId: "provider-job-1",
            attempts: 2,
            remoteStatus: "transcribing",
            requestedAt: new Date("2026-04-18T10:00:00.000Z"),
        };
        (db.select as Mock).mockReturnValue(mockWhereLimitSelect([activeJob]));

        await expect(
            enqueueTranscriptionJobs("user-1", ["rec-1"], { force: true }),
        ).resolves.toEqual({ queued: 0 });
        expect(db.insert).not.toHaveBeenCalled();
        expect(db.update).not.toHaveBeenCalled();
    });

    it("keeps enqueue idempotency and rollback atomic in a real library database", async () => {
        const directory = mkdtempSync(
            path.join(tmpdir(), "betterainote-transcription-jobs-"),
        );
        const databasePath = path.join(directory, "library.db");
        const setupClient = await applyLibraryBaseline(databasePath);
        const actualDb = await vi.importActual<typeof import("@/db")>("@/db");

        try {
            for (const recordingId of [
                "rec-active",
                "rec-terminal",
                "rec-new",
                "rec-bad",
            ]) {
                await setupClient.execute({
                    sql: "INSERT INTO recordings (id, user_id, source_provider, source_recording_id, provider_device_id, filename, duration, start_time, end_time) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                    args: [
                        recordingId,
                        "user-1",
                        "test",
                        recordingId,
                        "device-1",
                        `${recordingId}.m4a`,
                        10,
                        1,
                        11,
                    ],
                });
            }
            await setupClient.execute(
                "INSERT INTO transcription_jobs (id, user_id, recording_id, status, force, provider_job_id, attempts, remote_status, requested_at) VALUES ('job-active', 'user-1', 'rec-active', 'processing', 0, 'provider-123', 4, 'transcribing', 1000)",
            );
            await setupClient.execute(
                "INSERT INTO transcription_jobs (id, user_id, recording_id, status, force, provider_job_id, attempts, remote_status, requested_at) VALUES ('job-terminal', 'user-1', 'rec-terminal', 'failed', 0, 'provider-old', 3, 'failed', 1000)",
            );
            (withLibraryWriteTransaction as Mock).mockImplementation(
                (callback) =>
                    actualDb.runLibraryWriteTransaction(
                        createClient({ url: pathToFileURL(databasePath).href }),
                        callback,
                    ),
            );

            const readJob = async (recordingId: string) => {
                const result = await setupClient.execute({
                    sql: "SELECT status, force, provider_job_id, attempts, remote_status, requested_at FROM transcription_jobs WHERE recording_id = ?",
                    args: [recordingId],
                });
                return result.rows[0];
            };
            const activeBefore = await readJob("rec-active");
            await expect(
                enqueueTranscriptionJobs("user-1", ["rec-active"]),
            ).resolves.toEqual({ queued: 0 });
            await expect(
                enqueueTranscriptionJobs("user-1", ["rec-active"], {
                    force: true,
                }),
            ).resolves.toEqual({ queued: 0 });
            expect(await readJob("rec-active")).toEqual(activeBefore);

            await expect(
                enqueueTranscriptionJobs("user-1", ["rec-terminal"]),
            ).resolves.toEqual({ queued: 0 });
            expect(await readJob("rec-terminal")).toMatchObject({
                status: "failed",
                provider_job_id: "provider-old",
                attempts: 3,
                remote_status: "failed",
                requested_at: 1000,
            });
            await expect(
                enqueueTranscriptionJobs("user-1", ["rec-terminal"], {
                    force: true,
                }),
            ).resolves.toEqual({ queued: 1 });
            expect(await readJob("rec-terminal")).toMatchObject({
                status: "pending",
                force: 1,
                provider_job_id: null,
                attempts: 0,
                remote_status: null,
            });

            await setupClient.execute(
                "CREATE TRIGGER reject_bad_job BEFORE INSERT ON transcription_jobs WHEN NEW.recording_id = 'rec-bad' BEGIN SELECT RAISE(ABORT, 'forced multi-recording rollback'); END",
            );
            await expect(
                enqueueTranscriptionJobs("user-1", ["rec-new", "rec-bad"], {
                    force: true,
                }),
            ).rejects.toThrow();
            const rolledBack = await setupClient.execute(
                "SELECT id FROM transcription_jobs WHERE recording_id IN ('rec-new', 'rec-bad')",
            );
            expect(rolledBack.rows).toHaveLength(0);
        } finally {
            setupClient.close();
            rmSync(directory, { recursive: true, force: true });
        }
    });

    it("requeues a terminal job only when force is explicit", async () => {
        const terminalJob = {
            id: "job-failed",
            userId: "user-1",
            recordingId: "rec-1",
            status: "failed",
            providerJobId: "provider-job-1",
            attempts: 3,
            remoteStatus: "failed",
            requestedAt: new Date("2026-04-18T10:00:00.000Z"),
        };
        (db.select as Mock).mockReturnValue(
            mockWhereLimitSelect([terminalJob]),
        );

        await expect(
            enqueueTranscriptionJobs("user-1", ["rec-1"]),
        ).resolves.toEqual({ queued: 0 });
        expect(db.update).not.toHaveBeenCalled();

        const where = vi.fn().mockResolvedValue(undefined);
        const set = vi.fn().mockReturnValue({ where });
        (db.update as Mock).mockReturnValue({ set });
        (db.delete as Mock).mockReturnValue({ where });
        await expect(
            enqueueTranscriptionJobs("user-1", ["rec-1"], { force: true }),
        ).resolves.toEqual({ queued: 1 });
        expect(set).toHaveBeenCalledWith(
            expect.objectContaining({
                status: "pending",
                providerJobId: null,
                attempts: 0,
                remoteStatus: null,
            }),
        );
    });
});
