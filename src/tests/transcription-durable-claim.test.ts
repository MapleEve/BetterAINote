import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { type Client, createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    type Mock,
    vi,
} from "vitest";

const harness = vi.hoisted(() => ({
    databasePath: "",
    libraryDb: null as unknown,
    libraryTables: new Set<unknown>(),
    privateBaseUrl: null as string | null,
}));

vi.mock("@/db", async () => {
    const actual = await vi.importActual<typeof import("@/db")>("@/db");
    const { createClient: createLibsqlClient } =
        await vi.importActual<typeof import("@libsql/client")>(
            "@libsql/client",
        );
    const { pathToFileURL: toFileUrl } =
        await vi.importActual<typeof import("node:url")>("node:url");
    const emptyRows = () => {
        const rows = Promise.resolve([]);
        return Object.assign(rows, { limit: () => rows });
    };
    const library = () =>
        harness.libraryDb as {
            select: (fields?: unknown) => { from: (table: unknown) => unknown };
            update: (table: unknown) => unknown;
            insert: (table: unknown) => unknown;
            delete: (table: unknown) => unknown;
        };

    return {
        db: {
            select: (fields?: unknown) => ({
                from: (table: unknown) =>
                    harness.libraryTables.has(table)
                        ? library()
                              .select(fields as never)
                              .from(table)
                        : { where: () => emptyRows() },
            }),
            update: (table: unknown) => library().update(table),
            insert: (table: unknown) => library().insert(table),
            delete: (table: unknown) => library().delete(table),
        },
        withLibraryWriteTransaction: (callback: never) =>
            actual.runLibraryWriteTransaction(
                createLibsqlClient({
                    url: toFileUrl(harness.databasePath).href,
                }),
                callback,
            ),
    };
});

vi.mock("@/lib/storage/factory", () => ({
    createUserStorageProvider: vi.fn().mockResolvedValue({
        downloadFile: vi.fn().mockResolvedValue(Buffer.from("audio-bytes")),
    }),
}));

vi.mock("@/server/modules/settings", () => ({
    getTranscriptionRuntimeSettingsForUser: vi.fn(async () => ({
        privateTranscriptionBaseUrl: harness.privateBaseUrl,
        privateTranscriptionMaxInflightJobs: 0,
    })),
    getConfiguredPrivateTranscriptionBaseUrl: (
        settings: { privateTranscriptionBaseUrl?: string | null } | null,
    ) => settings?.privateTranscriptionBaseUrl ?? null,
    getConfiguredTranscriptionEngine: (
        settings: { transcriptionEngine?: string | null } | null,
    ) => (settings?.transcriptionEngine === "vstream" ? "vstream" : "voscript"),
    listTranscriptionRuntimeSettingsForUsers: vi.fn(async (userIds: string[]) =>
        userIds.map((userId) => ({
            userId,
            privateTranscriptionBaseUrl: harness.privateBaseUrl,
            privateTranscriptionMaxInflightJobs: 0,
        })),
    ),
}));

vi.mock("@/server/modules/voice-transcribe/credentials", () => ({
    findVoiceTranscribeCredential: vi.fn(() => null),
    getDecryptedVoiceTranscribeApiKey: vi.fn(() => null),
    getVoiceTranscribeCredentials: vi.fn(async () => []),
}));

vi.mock("@/server/modules/api-credentials/default-transcription", () => ({
    hasAnyTranscriptionCredential: vi.fn(async () => true),
}));

vi.mock(
    "@/server/modules/transcription/transcribe-recording",
    async (importOriginal) => {
        const actual =
            await importOriginal<
                typeof import("@/server/modules/transcription/transcribe-recording")
            >();
        return {
            PRIVATE_TRANSCRIPTION_MODEL: actual.PRIVATE_TRANSCRIPTION_MODEL,
            buildPrivateTranscriptionOptions: vi.fn(() => ({ model: "vt" })),
            isDefinitiveProviderFailure: actual.isDefinitiveProviderFailure,
            normalizeTranscriptionError: (error: Error) => error.message,
            persistTranscriptionResult: vi.fn(),
            transcribeRecording: vi.fn(),
        };
    },
);

vi.mock("@/lib/transcription/providers/voice-transcribe-provider", () => ({
    getVoiceTranscribeResult: vi.fn((job: { id: string }) => ({
        text: `synthetic transcript ${job.id}`,
        detectedLanguage: "en",
        providerJobId: job.id,
    })),
    normalizeVoiceTranscribeJobError: vi.fn(
        (job: { error?: string }) => job.error || "remote failed",
    ),
    pollVoiceTranscribeJob: vi.fn(),
    submitVoiceTranscribeJob: vi.fn(),
}));

import {
    librarySchema,
    transcriptionJobFinalizations,
    transcriptionJobs,
} from "@/db/schema/library";
import {
    pollVoiceTranscribeJob,
    submitVoiceTranscribeJob,
} from "@/lib/transcription/providers/voice-transcribe-provider";
import {
    abortActiveTranscriptionJobs,
    enqueueTranscriptionJobs,
    processDueTranscriptionJobs,
    serializeTranscriptionJob,
    stopTranscriptionJobs,
} from "@/server/modules/transcription/jobs";
import {
    persistTranscriptionResult,
    transcribeRecording,
} from "@/server/modules/transcription/transcribe-recording";

harness.libraryTables = new Set([
    transcriptionJobs,
    transcriptionJobFinalizations,
    librarySchema.recordings,
]);

let directory = "";
let client: Client;

async function applyLibraryBaseline(databasePath: string) {
    const setupClient = createClient({ url: pathToFileURL(databasePath).href });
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
        await setupClient.execute(statement);
    }
    return setupClient;
}

async function readJob() {
    const result = await client.execute(
        "SELECT status, remote_status, provider_job_id, attempts, claim_token, claim_generation, claim_expires_at, submission_state, last_error FROM transcription_jobs WHERE id = 'job-1'",
    );
    return result.rows[0] as Record<string, unknown>;
}

async function countFinalizations() {
    const result = await client.execute(
        "SELECT COUNT(*) AS count FROM transcription_job_finalizations",
    );
    return Number(result.rows[0]?.count);
}

async function insertJob(columns: Record<string, string | number | null>) {
    const values = {
        id: "job-1",
        user_id: "user-1",
        recording_id: "rec-1",
        status: "pending",
        requested_at: 1000,
        ...columns,
    };
    const names = Object.keys(values);
    await client.execute({
        sql: `INSERT INTO transcription_jobs (${names.join(", ")}) VALUES (${names.map(() => "?").join(", ")})`,
        args: Object.values(values),
    });
}

function completedFallback() {
    return {
        kind: "completed" as const,
        result: { text: "synthetic transcript", detectedLanguage: "en" },
        providerName: "openai",
        model: "whisper-1",
    };
}

describe("durable transcription job claims", () => {
    beforeEach(async () => {
        vi.clearAllMocks();
        harness.privateBaseUrl = null;
        directory = mkdtempSync(
            path.join(tmpdir(), "betterainote-durable-claim-"),
        );
        harness.databasePath = path.join(directory, "library.db");
        client = await applyLibraryBaseline(harness.databasePath);
        harness.libraryDb = drizzle(client, { schema: librarySchema });
        await client.execute(
            "INSERT INTO recordings (id, user_id, source_provider, source_recording_id, provider_device_id, filename, duration, start_time, end_time, storage_path) VALUES ('rec-1', 'user-1', 'test', 'rec-1', 'device-1', 'synthetic.m4a', 10, 1, 11, 'synthetic.m4a')",
        );
    });

    afterEach(() => {
        vi.useRealTimers();
        client.close();
        rmSync(directory, { recursive: true, force: true });
    });

    it("claims a pending job once across concurrent workers and releases the claim", async () => {
        await insertJob({});
        (transcribeRecording as Mock).mockResolvedValue(completedFallback());

        const summaries = await Promise.all([
            processDueTranscriptionJobs(1),
            processDueTranscriptionJobs(1),
        ]);

        expect(
            summaries.reduce((total, summary) => total + summary.processed, 0),
        ).toBe(1);
        expect(transcribeRecording).toHaveBeenCalledTimes(1);
        expect(persistTranscriptionResult).toHaveBeenCalledTimes(1);
        expect(await readJob()).toMatchObject({
            status: "succeeded",
            claim_token: null,
            claim_expires_at: null,
            claim_generation: 1,
            submission_state: null,
        });
        expect(await countFinalizations()).toBe(0);
    });

    it("rejects a stale worker's late result after its lease was taken over, without resubmitting", async () => {
        await insertJob({});
        let releaseStaleWorker: () => void = () => {};
        (transcribeRecording as Mock).mockImplementationOnce(async () => {
            await client.execute(
                "UPDATE transcription_jobs SET claim_expires_at = 0 WHERE id = 'job-1'",
            );
            await new Promise<void>((resolve) => {
                releaseStaleWorker = resolve;
            });
            return completedFallback();
        });

        const staleRun = processDueTranscriptionJobs(1);
        await vi.waitFor(async () =>
            expect((await readJob()).claim_expires_at).toBe(0),
        );

        // The new owner sees a dispatch with an unknown outcome and fails
        // closed instead of calling the provider a second time.
        await expect(processDueTranscriptionJobs(1)).resolves.toMatchObject({
            processed: 1,
            failed: 1,
        });
        releaseStaleWorker();
        await staleRun;

        expect(transcribeRecording).toHaveBeenCalledTimes(1);
        expect(persistTranscriptionResult).not.toHaveBeenCalled();
        expect(await countFinalizations()).toBe(0);
        expect(await readJob()).toMatchObject({
            status: "failed",
            submission_state: "uncertain",
            claim_generation: 2,
            claim_token: null,
        });
    });

    it("renews the claim while a provider call runs and aborts it once the claim is lost", async () => {
        vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
        await insertJob({});
        let observedSignal: AbortSignal | undefined;
        let renewedLease = 0;
        (transcribeRecording as Mock).mockImplementationOnce(
            async (
                _userId: string,
                _recordingId: string,
                options: { signal: AbortSignal },
            ) => {
                observedSignal = options.signal;
                const initialLease = Number((await readJob()).claim_expires_at);
                await new Promise((resolve) => setTimeout(resolve, 5));
                await vi.advanceTimersByTimeAsync(100_000);
                await vi.waitFor(async () => {
                    renewedLease = Number((await readJob()).claim_expires_at);
                    expect(renewedLease).toBeGreaterThan(initialLease);
                });

                await client.execute(
                    "UPDATE transcription_jobs SET claim_token = 'other-owner' WHERE id = 'job-1'",
                );
                await vi.advanceTimersByTimeAsync(100_000);
                await vi.waitFor(() =>
                    expect(options.signal.aborted).toBe(true),
                );
                return {
                    kind: "failed",
                    error: "aborted",
                    uncertain: true,
                };
            },
        );

        await processDueTranscriptionJobs(1);

        expect(renewedLease).toBeGreaterThan(0);
        expect(observedSignal?.aborted).toBe(true);
        // The fenced write-back could not touch the row now owned elsewhere.
        expect(await readJob()).toMatchObject({
            claim_token: "other-owner",
            submission_state: "dispatching",
        });
    });

    it("fails closed when a previous worker stopped during dispatch", async () => {
        harness.privateBaseUrl = "http://transcribe.example.test";
        await insertJob({
            submission_state: "dispatching",
            submission_key: "key-1",
            claim_token: "dead-worker",
            claim_generation: 3,
            claim_expires_at: 1,
        });

        await processDueTranscriptionJobs(1);

        expect(submitVoiceTranscribeJob).not.toHaveBeenCalled();
        expect(await readJob()).toMatchObject({
            status: "failed",
            submission_state: "uncertain",
            claim_generation: 4,
        });
        expect(
            serializeTranscriptionJob(
                (await (harness.libraryDb as ReturnType<typeof drizzle>)
                    .select()
                    .from(transcriptionJobs)
                    .get()) as typeof transcriptionJobs.$inferSelect,
            ),
        ).toEqual({
            status: "failed",
            remoteStatus: null,
            requestedAt: expect.any(String),
            completedAt: expect.any(String),
            failureReason: "result-unknown",
        });
    });

    it("classifies private submission failures by how certain the outcome is", async () => {
        harness.privateBaseUrl = "http://transcribe.example.test";
        await insertJob({});
        (submitVoiceTranscribeJob as Mock).mockRejectedValueOnce(
            Object.assign(new Error("fetch failed"), {
                cause: { code: "ECONNREFUSED" },
            }),
        );
        await processDueTranscriptionJobs(1);
        expect(await readJob()).toMatchObject({
            status: "pending",
            attempts: 1,
            submission_state: null,
        });

        await client.execute(
            "UPDATE transcription_jobs SET next_poll_at = NULL WHERE id = 'job-1'",
        );
        (submitVoiceTranscribeJob as Mock).mockRejectedValueOnce(
            new Error("Voice-transcribe submit failed (422): rejected"),
        );
        await processDueTranscriptionJobs(1);
        expect(await readJob()).toMatchObject({
            status: "failed",
            submission_state: null,
        });

        await enqueueTranscriptionJobs("user-1", ["rec-1"], { force: true });
        (submitVoiceTranscribeJob as Mock).mockRejectedValueOnce(
            new Error("The socket connection was closed unexpectedly"),
        );
        await processDueTranscriptionJobs(1);
        expect(await readJob()).toMatchObject({
            status: "failed",
            submission_state: "uncertain",
        });
        expect(submitVoiceTranscribeJob).toHaveBeenCalledTimes(3);

        // A manual force retry is the only way to resubmit an uncertain job.
        await expect(
            enqueueTranscriptionJobs("user-1", ["rec-1"], { force: true }),
        ).resolves.toEqual({ queued: 1 });
        expect(await readJob()).toMatchObject({
            status: "pending",
            submission_state: null,
            claim_token: null,
        });
    });

    it("aborts an in-flight submission on shutdown and records an uncertain outcome", async () => {
        harness.privateBaseUrl = "http://transcribe.example.test";
        await insertJob({});
        let started = false;
        (submitVoiceTranscribeJob as Mock).mockImplementationOnce(
            ({ signal }: { signal: AbortSignal }) =>
                new Promise((_resolve, reject) => {
                    started = true;
                    signal.addEventListener("abort", () =>
                        reject(signal.reason),
                    );
                }),
        );

        const run = processDueTranscriptionJobs(1);
        await vi.waitFor(() => expect(started).toBe(true));
        await abortActiveTranscriptionJobs(2000);
        await run;

        expect(submitVoiceTranscribeJob).toHaveBeenCalledTimes(1);
        expect(await readJob()).toMatchObject({
            status: "failed",
            submission_state: "uncertain",
            claim_token: null,
        });
    });

    it("replays a stored result after the first apply fails, without the provider", async () => {
        await insertJob({
            status: "processing",
            provider: "voice-transcribe",
            provider_job_id: "remote-1",
            remote_status: "completed",
            claim_generation: 1,
        });
        const payload = {
            result: {
                text: "stored synthetic transcript",
                detectedLanguage: "en",
            },
        };
        await client.execute({
            sql: "INSERT INTO transcription_job_finalizations (job_id, claim_generation, provider, model, payload) VALUES ('job-1', 1, 'voice-transcribe', 'vt', ?)",
            args: [JSON.stringify(payload)],
        });
        (persistTranscriptionResult as Mock).mockRejectedValueOnce(
            new Error("transcripts shard busy"),
        );

        await processDueTranscriptionJobs(1);
        expect(await readJob()).toMatchObject({
            status: "processing",
            claim_token: null,
            last_error: "transcripts shard busy",
        });
        expect(await countFinalizations()).toBe(1);

        await client.execute(
            "UPDATE transcription_jobs SET next_poll_at = NULL WHERE id = 'job-1'",
        );
        await processDueTranscriptionJobs(1);

        expect(pollVoiceTranscribeJob).not.toHaveBeenCalled();
        expect(persistTranscriptionResult).toHaveBeenCalledTimes(2);
        const [first, second] = (persistTranscriptionResult as Mock).mock.calls;
        for (const call of [first, second]) {
            expect(call?.[0]).toMatchObject({
                recordingId: "rec-1",
                result: payload.result,
                providerName: "voice-transcribe",
                model: "vt",
                // The first apply failed before the title step, so the
                // replay still owes the title.
                generateTitle: true,
            });
        }
        expect(await readJob()).toMatchObject({
            status: "succeeded",
            claim_token: null,
        });
        expect(await countFinalizations()).toBe(0);
    });

    it("polls remote jobs, keeps transient failures retryable and finalizes completed results", async () => {
        harness.privateBaseUrl = "http://transcribe.example.test";
        await insertJob({
            status: "submitted",
            provider: "voice-transcribe",
            provider_job_id: "remote-1",
            remote_status: "queued",
            attempts: 1,
        });
        const due = () =>
            client.execute(
                "UPDATE transcription_jobs SET next_poll_at = NULL WHERE id = 'job-1'",
            );

        (pollVoiceTranscribeJob as Mock).mockResolvedValueOnce({
            id: "remote-1",
            status: "denoising",
        });
        await processDueTranscriptionJobs(1);
        expect(await readJob()).toMatchObject({
            status: "processing",
            remote_status: "denoising",
            claim_token: null,
        });

        await due();
        (pollVoiceTranscribeJob as Mock).mockRejectedValueOnce(
            new Error("The socket connection was closed unexpectedly"),
        );
        await processDueTranscriptionJobs(1);
        expect(await readJob()).toMatchObject({
            status: "processing",
            remote_status: "denoising",
        });

        await due();
        (pollVoiceTranscribeJob as Mock).mockResolvedValueOnce({
            id: "remote-1",
            status: "completed",
            result: { id: "remote-1" },
        });
        await processDueTranscriptionJobs(1);
        expect(persistTranscriptionResult).toHaveBeenCalledWith(
            expect.objectContaining({
                result: expect.objectContaining({
                    text: "synthetic transcript remote-1",
                }),
            }),
        );
        expect(await readJob()).toMatchObject({ status: "succeeded" });
        expect(await countFinalizations()).toBe(0);
        expect(submitVoiceTranscribeJob).not.toHaveBeenCalled();
    });

    it("requeues a job the remote queue reports as lost", async () => {
        harness.privateBaseUrl = "http://transcribe.example.test";
        await insertJob({
            status: "submitted",
            provider: "voice-transcribe",
            provider_job_id: "remote-1",
            attempts: 1,
        });
        (pollVoiceTranscribeJob as Mock).mockRejectedValueOnce(
            new Error(
                'Voice-transcribe job polling failed (404): {"detail":"Job not found"}',
            ),
        );

        await processDueTranscriptionJobs(1);

        expect(await readJob()).toMatchObject({
            status: "pending",
            provider_job_id: null,
            submission_state: null,
            claim_token: null,
        });
    });

    it("writes the outbox before applying and replays it after a failed first apply", async () => {
        await insertJob({});
        (transcribeRecording as Mock).mockResolvedValue(completedFallback());
        (persistTranscriptionResult as Mock).mockImplementationOnce(
            async () => {
                // The result is already durable when the shard writes start.
                expect(await countFinalizations()).toBe(1);
                throw new Error("search shard busy");
            },
        );

        await processDueTranscriptionJobs(1);
        expect(await readJob()).toMatchObject({
            status: "processing",
            remote_status: "completed",
            claim_token: null,
            last_error: "search shard busy",
        });

        await client.execute(
            "UPDATE transcription_jobs SET next_poll_at = NULL WHERE id = 'job-1'",
        );
        await processDueTranscriptionJobs(1);

        expect(transcribeRecording).toHaveBeenCalledTimes(1);
        const calls = (persistTranscriptionResult as Mock).mock.calls;
        expect(calls).toHaveLength(2);
        expect(calls[0]?.[0]).toMatchObject({ generateTitle: true });
        expect(calls[1]?.[0]).toMatchObject({
            generateTitle: true,
            result: completedFallback().result,
        });
        expect(await readJob()).toMatchObject({ status: "succeeded" });
        expect(await countFinalizations()).toBe(0);
    });

    it("keeps the outbox and does not mark success when the claim is lost during apply", async () => {
        await insertJob({});
        (transcribeRecording as Mock).mockResolvedValue(completedFallback());
        (persistTranscriptionResult as Mock).mockImplementationOnce(
            async () => {
                await client.execute(
                    "UPDATE transcription_jobs SET claim_token = 'next-owner' WHERE id = 'job-1'",
                );
            },
        );

        await processDueTranscriptionJobs(1);

        expect(await readJob()).toMatchObject({
            status: "processing",
            claim_token: "next-owner",
        });
        expect(await countFinalizations()).toBe(1);
    });

    it("gives up on a stored result after repeated apply failures and drops it", async () => {
        await insertJob({
            status: "processing",
            provider: "default",
            remote_status: "completed",
            claim_generation: 1,
        });
        await client.execute({
            sql: "INSERT INTO transcription_job_finalizations (job_id, claim_generation, provider, model, payload) VALUES ('job-1', 1, 'openai', 'whisper-1', ?)",
            args: [
                JSON.stringify({
                    result: { text: "stored", detectedLanguage: null },
                    applyAttempts: 4,
                }),
            ],
        });
        (persistTranscriptionResult as Mock).mockRejectedValueOnce(
            new Error("transcripts shard corrupt"),
        );

        await processDueTranscriptionJobs(1);

        expect(await readJob()).toMatchObject({
            status: "failed",
            last_error: "transcripts shard corrupt",
            claim_token: null,
        });
        expect(await countFinalizations()).toBe(0);
    });

    it("drops a stored result when a terminal job is force-requeued", async () => {
        await insertJob({ status: "failed", claim_generation: 2 });
        await client.execute({
            sql: "INSERT INTO transcription_job_finalizations (job_id, claim_generation, provider, model, payload) VALUES ('job-1', 2, 'openai', 'whisper-1', ?)",
            args: [JSON.stringify({ result: { text: "stale" } })],
        });

        await expect(
            enqueueTranscriptionJobs("user-1", ["rec-1"], { force: true }),
        ).resolves.toEqual({ queued: 1 });

        expect(await countFinalizations()).toBe(0);
        expect(await readJob()).toMatchObject({
            status: "pending",
            claim_generation: 2,
        });
    });

    it("keeps extra private jobs local while the in-flight limit is reached", async () => {
        harness.privateBaseUrl = "http://transcribe.example.test";
        const { listTranscriptionRuntimeSettingsForUsers } = await import(
            "@/server/modules/settings"
        );
        (
            listTranscriptionRuntimeSettingsForUsers as Mock
        ).mockResolvedValueOnce([
            {
                userId: "user-1",
                privateTranscriptionBaseUrl: harness.privateBaseUrl,
                privateTranscriptionMaxInflightJobs: 1,
            },
        ]);
        await client.execute(
            "INSERT INTO recordings (id, user_id, source_provider, source_recording_id, provider_device_id, filename, duration, start_time, end_time, storage_path) VALUES ('rec-2', 'user-1', 'test', 'rec-2', 'device-1', 'synthetic-2.m4a', 10, 1, 11, 'synthetic-2.m4a')",
        );
        await insertJob({
            status: "submitted",
            provider: "voice-transcribe",
            provider_job_id: "remote-1",
            next_poll_at: Date.now() + 60_000,
        });
        await client.execute(
            "INSERT INTO transcription_jobs (id, user_id, recording_id, status, requested_at) VALUES ('job-2', 'user-1', 'rec-2', 'pending', 2000)",
        );

        await expect(processDueTranscriptionJobs(5)).resolves.toMatchObject({
            processed: 0,
        });
        expect(submitVoiceTranscribeJob).not.toHaveBeenCalled();
    });

    it("skips the title on replay once an earlier apply got past it", async () => {
        await insertJob({
            status: "processing",
            provider: "default",
            remote_status: "completed",
            claim_generation: 1,
        });
        await client.execute({
            sql: "INSERT INTO transcription_job_finalizations (job_id, claim_generation, provider, model, payload) VALUES ('job-1', 1, 'openai', 'whisper-1', ?)",
            args: [
                JSON.stringify({
                    result: { text: "stored", detectedLanguage: null },
                    applyAttempts: 0,
                    titleGenerated: true,
                }),
            ],
        });

        await processDueTranscriptionJobs(1);

        expect(persistTranscriptionResult).toHaveBeenCalledWith(
            expect.objectContaining({ generateTitle: false }),
        );
        expect(await readJob()).toMatchObject({ status: "succeeded" });
    });

    it("marks the title as done after an apply so a later replay does not repeat it", async () => {
        await insertJob({});
        (transcribeRecording as Mock).mockResolvedValue(completedFallback());
        // Lose the claim right after the title marker is stored, so the
        // success write-back is fenced off and the outbox row survives.
        await client.execute(
            "CREATE TRIGGER steal_claim AFTER UPDATE ON transcription_job_finalizations BEGIN UPDATE transcription_jobs SET claim_token = 'next-owner' WHERE id = NEW.job_id; END",
        );

        await processDueTranscriptionJobs(1);

        const rows = await client.execute(
            "SELECT payload FROM transcription_job_finalizations WHERE job_id = 'job-1'",
        );
        expect(JSON.parse(String(rows.rows[0]?.payload))).toMatchObject({
            titleGenerated: true,
        });
        expect(await readJob()).toMatchObject({
            status: "processing",
            claim_token: "next-owner",
        });
    });

    it("re-checks ownership before each shard write", async () => {
        await insertJob({});
        (transcribeRecording as Mock).mockResolvedValue(completedFallback());
        const ownership: boolean[] = [];
        (persistTranscriptionResult as Mock).mockImplementationOnce(
            async ({ isOwned }: { isOwned: () => Promise<boolean> }) => {
                ownership.push(await isOwned());
                await client.execute(
                    "UPDATE transcription_jobs SET claim_token = 'next-owner' WHERE id = 'job-1'",
                );
                ownership.push(await isOwned());
                throw new Error("Transcription claim lost before shard write");
            },
        );

        await processDueTranscriptionJobs(1);

        expect(ownership).toEqual([true, false]);
        // The new owner keeps the stored result; nothing was failed or released.
        expect(await readJob()).toMatchObject({
            status: "processing",
            claim_token: "next-owner",
            last_error: null,
        });
        expect(await countFinalizations()).toBe(1);
    });

    // Keep this last: a stopped worker module does not start jobs again.
    it("hands back jobs claimed during shutdown without sending them", async () => {
        harness.privateBaseUrl = "http://transcribe.example.test";
        await insertJob({});

        const run = processDueTranscriptionJobs(1);
        await stopTranscriptionJobs(2000);
        await run;

        expect(submitVoiceTranscribeJob).not.toHaveBeenCalled();
        expect(await readJob()).toMatchObject({
            status: "pending",
            submission_state: null,
            claim_token: null,
            claim_expires_at: null,
        });
    });
});
