import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { beforeEach, describe, expect, it, type Mock, vi } from "vitest";

vi.mock("@/db", () => {
    const db = {
        select: vi.fn(),
        insert: vi.fn(),
        update: vi.fn(),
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
import { librarySchema, transcriptionJobs } from "@/db/schema/library";
import {
    pollVoiceTranscribeJob,
    submitVoiceTranscribeJob,
} from "@/lib/transcription/providers/voice-transcribe-provider";
import {
    enqueueTranscriptionJobs,
    hasTranscriptionCapability,
    processDueTranscriptionJobs,
    serializeTranscriptionJob,
} from "@/server/modules/transcription/jobs";
import { transcribeRecording } from "@/server/modules/transcription/transcribe-recording";

function mockOrderedSelect(value: unknown) {
    return {
        from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
                orderBy: vi.fn().mockReturnValue({
                    limit: vi.fn().mockResolvedValue(value),
                }),
            }),
        }),
    };
}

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

function mockUpdateWithClaim(claimed = true) {
    const returning = vi.fn().mockResolvedValue(claimed ? [{}] : []);
    const updateWhere = vi.fn().mockReturnValue({ returning });
    const updateSet = vi.fn().mockReturnValue({ where: updateWhere });
    (db.update as Mock).mockReturnValue({ set: updateSet });
    return { returning, updateSet, updateWhere };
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

    it("enqueues unique new jobs atomically", async () => {
        (db.select as Mock).mockReturnValue(mockWhereLimitSelect([]));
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

    it("atomically claims one real pending row across concurrent worker calls", async () => {
        const directory = mkdtempSync(
            path.join(tmpdir(), "betterainote-transcription-claim-"),
        );
        const databasePath = path.join(directory, "library.db");
        const client = await applyLibraryBaseline(databasePath);
        const libraryDb = drizzle(client, { schema: librarySchema });

        try {
            await client.execute(
                "INSERT INTO recordings (id, user_id, source_provider, source_recording_id, provider_device_id, filename, duration, start_time, end_time) VALUES ('rec-claim', 'user-1', 'test', 'rec-claim', 'device-1', 'claim.m4a', 10, 1, 11)",
            );
            await client.execute(
                "INSERT INTO transcription_jobs (id, user_id, recording_id, status, requested_at) VALUES ('job-claim', 'user-1', 'rec-claim', 'pending', 1000)",
            );

            (db.select as Mock).mockImplementation((selection) => ({
                from: (table: unknown) => {
                    if (table === transcriptionJobs) {
                        return libraryDb
                            .select(selection as never)
                            .from(transcriptionJobs);
                    }
                    const rows = Promise.resolve([]);
                    const whereResult = Object.assign(rows, {
                        limit: () => rows,
                    });
                    return { where: () => whereResult };
                },
            }));
            (db.update as Mock).mockImplementation((table) =>
                libraryDb.update(table as never),
            );
            (transcribeRecording as unknown as Mock).mockResolvedValue({
                success: true,
                compressionWarning: null,
            });

            const summaries = await Promise.all([
                processDueTranscriptionJobs(1),
                processDueTranscriptionJobs(1),
            ]);
            expect(
                summaries.reduce(
                    (processed, summary) => processed + summary.processed,
                    0,
                ),
            ).toBe(1);
            expect(transcribeRecording).toHaveBeenCalledTimes(1);
            const result = await client.execute(
                "SELECT status, next_poll_at FROM transcription_jobs WHERE id = 'job-claim'",
            );
            expect(result.rows[0]).toMatchObject({
                status: "succeeded",
                next_poll_at: null,
            });
        } finally {
            client.close();
            rmSync(directory, { recursive: true, force: true });
        }
    });

    async function withRealClaimDatabase(
        run: (client: ReturnType<typeof createClient>) => Promise<void> | void,
    ) {
        const directory = mkdtempSync(
            path.join(tmpdir(), "betterainote-transcription-lease-"),
        );
        const databasePath = path.join(directory, "library.db");
        const client = await applyLibraryBaseline(databasePath);
        const libraryDb = drizzle(client, { schema: librarySchema });

        try {
            await client.execute(
                "INSERT INTO recordings (id, user_id, source_provider, source_recording_id, provider_device_id, filename, duration, start_time, end_time) VALUES ('rec-lease', 'user-1', 'test', 'rec-lease', 'device-1', 'lease.m4a', 10, 1, 11)",
            );
            await client.execute(
                "INSERT INTO transcription_jobs (id, user_id, recording_id, status, requested_at) VALUES ('job-lease', 'user-1', 'rec-lease', 'pending', 1000)",
            );
            (db.select as Mock).mockImplementation((selection) => ({
                from: (table: unknown) => {
                    if (table === transcriptionJobs) {
                        return libraryDb
                            .select(selection as never)
                            .from(transcriptionJobs);
                    }
                    const rows = Promise.resolve([]);
                    const whereResult = Object.assign(rows, {
                        limit: () => rows,
                    });
                    return { where: () => whereResult };
                },
            }));
            (db.update as Mock).mockImplementation((table) =>
                libraryDb.update(table as never),
            );
            await run(client);
        } finally {
            client.close();
            rmSync(directory, { recursive: true, force: true });
        }
    }

    it("fences a stale worker after its claim lease was taken over", async () => {
        await withRealClaimDatabase(async (client) => {
            let releaseStaleWorker: (value: unknown) => void = () => {};
            (transcribeRecording as unknown as Mock)
                .mockImplementationOnce(async () => {
                    // Simulate the first owner stalling past its lease.
                    await client.execute(
                        "UPDATE transcription_jobs SET next_poll_at = 0 WHERE id = 'job-lease'",
                    );
                    await new Promise((resolve) => {
                        releaseStaleWorker = resolve;
                    });
                    return { success: false, error: "stale owner failed" };
                })
                .mockResolvedValueOnce({
                    success: true,
                    compressionWarning: null,
                });

            const staleRun = processDueTranscriptionJobs(1);
            await vi.waitFor(() =>
                expect(transcribeRecording).toHaveBeenCalledTimes(1),
            );
            await vi.waitFor(async () => {
                const lease = await client.execute(
                    "SELECT next_poll_at FROM transcription_jobs WHERE id = 'job-lease'",
                );
                expect(lease.rows[0]?.next_poll_at).toBe(0);
            });

            await expect(processDueTranscriptionJobs(1)).resolves.toEqual({
                processed: 1,
                succeeded: 1,
                failed: 0,
            });
            releaseStaleWorker(undefined);
            await staleRun;

            expect(transcribeRecording).toHaveBeenCalledTimes(2);
            const result = await client.execute(
                "SELECT status, last_error, next_poll_at FROM transcription_jobs WHERE id = 'job-lease'",
            );
            expect(result.rows[0]).toMatchObject({
                status: "succeeded",
                last_error: null,
                next_poll_at: null,
            });
        });
    });

    it("renews the claim lease while a long fallback transcription runs", async () => {
        vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
        try {
            await withRealClaimDatabase(async (client) => {
                const readLease = async () =>
                    Number(
                        (
                            await client.execute(
                                "SELECT next_poll_at FROM transcription_jobs WHERE id = 'job-lease'",
                            )
                        ).rows[0]?.next_poll_at,
                    );
                let initialLease = 0;
                (transcribeRecording as unknown as Mock).mockImplementationOnce(
                    async () => {
                        initialLease = await readLease();
                        await new Promise((resolve) => setTimeout(resolve, 5));
                        await vi.advanceTimersByTimeAsync(100_000);
                        await vi.waitFor(async () =>
                            expect(await readLease()).toBeGreaterThan(
                                initialLease,
                            ),
                        );
                        // A concurrent worker must not reclaim a renewed lease.
                        await expect(
                            processDueTranscriptionJobs(1),
                        ).resolves.toMatchObject({ processed: 0 });
                        return { success: true, compressionWarning: null };
                    },
                );

                await expect(processDueTranscriptionJobs(1)).resolves.toEqual({
                    processed: 1,
                    succeeded: 1,
                    failed: 0,
                });
                expect(initialLease).toBeGreaterThan(Date.now() - 60_000);
                expect(transcribeRecording).toHaveBeenCalledTimes(1);
            });
        } finally {
            vi.useRealTimers();
        }
    });

    it("processes due fallback jobs and counts successes", async () => {
        mockUpdateWithClaim();

        (db.select as Mock)
            .mockReturnValueOnce(mockOrderedSelect([]))
            .mockReturnValueOnce(
                mockOrderedSelect([
                    {
                        id: "job-1",
                        userId: "user-1",
                        recordingId: "rec-1",
                        status: "pending",
                        force: false,
                        provider: null,
                        model: null,
                        providerJobId: null,
                        attempts: 0,
                        submittedAt: null,
                        startedAt: null,
                        nextPollAt: null,
                    },
                ]),
            )
            .mockReturnValueOnce(
                mockWhereSelect([
                    {
                        userId: "user-1",
                        privateTranscriptionBaseUrl: null,
                        privateTranscriptionMaxInflightJobs: 1,
                    },
                ]),
            )
            .mockReturnValueOnce(mockWhereSelect([]))
            .mockReturnValueOnce(
                mockWhereLimitSelect([
                    {
                        privateTranscriptionBaseUrl: null,
                    },
                ]),
            )
            .mockReturnValueOnce(
                mockWhereLimitSelect([
                    {
                        provider: "openai",
                        model: "whisper-1",
                        providerJobId: null,
                    },
                ]),
            )
            .mockReturnValueOnce(
                mockWhereSelect([
                    {
                        id: "job-1",
                        status: "succeeded",
                    },
                ]),
            );

        (transcribeRecording as unknown as Mock).mockResolvedValue({
            success: true,
            compressionWarning: null,
        });

        await expect(processDueTranscriptionJobs(5)).resolves.toEqual({
            processed: 1,
            succeeded: 1,
            failed: 0,
        });
        expect(transcribeRecording).toHaveBeenCalledWith("user-1", "rec-1", {
            force: false,
        });
    });

    it("prioritizes submitted private jobs before new pending jobs", async () => {
        const { updateSet } = mockUpdateWithClaim();

        (db.select as Mock)
            .mockReturnValueOnce(
                mockOrderedSelect([
                    {
                        id: "job-submitted",
                        userId: "user-1",
                        recordingId: "rec-submitted",
                        status: "submitted",
                        force: false,
                        provider: "voice-transcribe",
                        model: "voice-transcribe:whisper",
                        providerJobId: "job-remote-1",
                        remoteStatus: "queued",
                        attempts: 1,
                        submittedAt: new Date("2026-04-18T10:00:00.000Z"),
                        startedAt: new Date("2026-04-18T10:00:00.000Z"),
                        nextPollAt: new Date("2026-04-18T10:00:01.000Z"),
                    },
                ]),
            )
            .mockReturnValueOnce(
                mockWhereLimitSelect([
                    {
                        privateTranscriptionBaseUrl:
                            "http://transcribe.example.test:8780",
                    },
                ]),
            )
            .mockReturnValueOnce(mockWhereSelect([]))
            .mockReturnValueOnce(
                mockWhereSelect([
                    {
                        id: "job-submitted",
                        status: "submitted",
                    },
                ]),
            );

        await expect(processDueTranscriptionJobs(1)).resolves.toEqual({
            processed: 1,
            succeeded: 0,
            failed: 0,
        });
        expect(transcribeRecording).not.toHaveBeenCalled();
        expect(updateSet).toHaveBeenCalled();
    });

    it("requeues lost remote jobs instead of failing immediately", async () => {
        const { updateSet } = mockUpdateWithClaim();

        (db.select as Mock)
            .mockReturnValueOnce(
                mockOrderedSelect([
                    {
                        id: "job-submitted",
                        userId: "user-1",
                        recordingId: "rec-submitted",
                        status: "submitted",
                        force: false,
                        provider: "voice-transcribe",
                        model: "voice-transcribe:whisper",
                        providerJobId: "job-remote-1",
                        remoteStatus: "queued",
                        attempts: 1,
                        submittedAt: new Date("2026-04-18T10:00:00.000Z"),
                        startedAt: new Date("2026-04-18T10:00:00.000Z"),
                        nextPollAt: new Date("2026-04-18T10:00:01.000Z"),
                    },
                ]),
            )
            .mockReturnValueOnce(
                mockWhereLimitSelect([
                    {
                        privateTranscriptionBaseUrl:
                            "http://transcribe.example.test:8780",
                    },
                ]),
            )
            .mockReturnValueOnce(mockWhereSelect([]))
            .mockReturnValueOnce(
                mockWhereSelect([
                    {
                        id: "job-submitted",
                        status: "pending",
                    },
                ]),
            );

        (pollVoiceTranscribeJob as unknown as Mock).mockRejectedValueOnce(
            new Error(
                'Voice-transcribe job polling failed (404): {"detail":"Job not found"}',
            ),
        );

        await expect(processDueTranscriptionJobs(1)).resolves.toEqual({
            processed: 1,
            succeeded: 0,
            failed: 0,
        });
        expect(updateSet).toHaveBeenCalledWith(
            expect.objectContaining({
                status: "pending",
                providerJobId: null,
                remoteStatus: null,
                lastError: null,
            }),
        );
    });

    it("keeps submitted private jobs retryable after transient network polling errors", async () => {
        const { updateSet } = mockUpdateWithClaim();

        (db.select as Mock)
            .mockReturnValueOnce(
                mockOrderedSelect([
                    {
                        id: "job-submitted",
                        userId: "user-1",
                        recordingId: "rec-submitted",
                        status: "processing",
                        force: false,
                        provider: "voice-transcribe",
                        model: "voice-transcribe:whisper",
                        providerJobId: "job-remote-1",
                        remoteStatus: "transcribing",
                        attempts: 1,
                        submittedAt: new Date("2026-04-18T10:00:00.000Z"),
                        startedAt: new Date("2026-04-18T10:00:00.000Z"),
                        nextPollAt: new Date("2026-04-18T10:00:01.000Z"),
                    },
                ]),
            )
            .mockReturnValueOnce(
                mockWhereLimitSelect([
                    {
                        privateTranscriptionBaseUrl:
                            "http://transcribe.example.test:8780",
                    },
                ]),
            )
            .mockReturnValueOnce(mockWhereSelect([]))
            .mockReturnValueOnce(
                mockWhereSelect([
                    {
                        id: "job-submitted",
                        status: "processing",
                    },
                ]),
            );

        (pollVoiceTranscribeJob as unknown as Mock).mockRejectedValueOnce(
            new Error("The socket connection was closed unexpectedly"),
        );

        await expect(processDueTranscriptionJobs(1)).resolves.toEqual({
            processed: 1,
            succeeded: 0,
            failed: 0,
        });
        expect(updateSet).toHaveBeenCalledWith(
            expect.objectContaining({
                status: "processing",
                remoteStatus: "transcribing",
                completedAt: null,
            }),
        );
    });

    it("keeps extra pending private jobs local while another remote job is active", async () => {
        const { updateSet } = mockUpdateWithClaim();

        (db.select as Mock)
            .mockReturnValueOnce(mockOrderedSelect([]))
            .mockReturnValueOnce(
                mockOrderedSelect([
                    {
                        id: "job-pending",
                        userId: "user-1",
                        recordingId: "rec-pending",
                        status: "pending",
                        force: false,
                        provider: null,
                        model: null,
                        providerJobId: null,
                        remoteStatus: null,
                        attempts: 0,
                        submittedAt: null,
                        startedAt: null,
                        nextPollAt: null,
                    },
                ]),
            )
            .mockReturnValueOnce(
                mockWhereSelect([
                    {
                        userId: "user-1",
                        privateTranscriptionBaseUrl:
                            "http://transcribe.example.test:8780",
                        privateTranscriptionMaxInflightJobs: 1,
                    },
                ]),
            )
            .mockReturnValueOnce(
                mockWhereSelect([
                    {
                        userId: "user-1",
                    },
                ]),
            );

        await expect(processDueTranscriptionJobs(5)).resolves.toEqual({
            processed: 0,
            succeeded: 0,
            failed: 0,
        });
        expect(submitVoiceTranscribeJob).not.toHaveBeenCalled();
        expect(updateSet).not.toHaveBeenCalled();
    });

    it("treats denoising as an in-progress remote status", async () => {
        const { updateSet } = mockUpdateWithClaim();

        (db.select as Mock)
            .mockReturnValueOnce(
                mockOrderedSelect([
                    {
                        id: "job-submitted",
                        userId: "user-1",
                        recordingId: "rec-submitted",
                        status: "submitted",
                        force: false,
                        provider: "voice-transcribe",
                        model: "voice-transcribe:whisper",
                        providerJobId: "job-remote-1",
                        remoteStatus: "queued",
                        attempts: 1,
                        submittedAt: new Date("2026-04-18T10:00:00.000Z"),
                        startedAt: new Date("2026-04-18T10:00:00.000Z"),
                        nextPollAt: new Date("2026-04-18T10:00:01.000Z"),
                    },
                ]),
            )
            .mockReturnValueOnce(
                mockWhereLimitSelect([
                    {
                        privateTranscriptionBaseUrl:
                            "http://transcribe.example.test:8780",
                    },
                ]),
            )
            .mockReturnValueOnce(mockWhereSelect([]))
            .mockReturnValueOnce(
                mockWhereSelect([
                    {
                        id: "job-submitted",
                        status: "processing",
                    },
                ]),
            );

        (pollVoiceTranscribeJob as unknown as Mock).mockResolvedValueOnce({
            status: "denoising",
        });

        await expect(processDueTranscriptionJobs(1)).resolves.toEqual({
            processed: 1,
            succeeded: 0,
            failed: 0,
        });
        expect(updateSet).toHaveBeenCalledWith(
            expect.objectContaining({
                status: "processing",
                remoteStatus: "denoising",
            }),
        );
    });
});
