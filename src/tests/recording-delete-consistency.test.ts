import { spawnSync } from "node:child_process";
import {
    chmodSync,
    existsSync,
    mkdirSync,
    readFileSync,
    renameSync,
    rmSync,
    symlinkSync,
    writeFileSync,
} from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { type Client, createClient } from "@libsql/client";
import {
    afterAll,
    afterEach,
    beforeAll,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";

// Everything here runs against real SQLite shards and real files in a
// throwaway directory; only the outside world (fetch, sources) is replaced.
const fixture = vi.hoisted(() => {
    const { mkdtempSync, realpathSync } =
        require("node:fs") as typeof import("node:fs");
    const { tmpdir } = require("node:os") as typeof import("node:os");
    const { join } = require("node:path") as typeof import("node:path");
    const root = realpathSync(
        mkdtempSync(join(tmpdir(), "betterainote-delete-")),
    );
    process.env.DATABASE_PATH = join(root, "db", "app.db");
    process.env.LOCAL_STORAGE_PATH = join(root, "storage");
    // Explicit, so a developer's .env can never point child processes elsewhere.
    process.env.TRANSCRIPT_WORDS_DATABASE_PATH = process.env.DATABASE_PATH;
    return { root, source: { recordings: [] as unknown[] } };
});

vi.mock("@/lib/data-sources", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/data-sources")>()),
    getEnabledSourceConnectionsForUser: vi.fn(async (userId: string) => [
        { provider: "ticnote", userId, authMode: null },
    ]),
    sourceConnectionSupportsWorkerSync: () => true,
    createSourceProviderClient: () => ({
        listRecordings: async () => fixture.source.recordings,
    }),
}));

import { getDatabaseLayout } from "@/db/paths";
import { LocalStorage } from "@/lib/storage/local-storage";
import {
    deleteRecordingForUser,
    processDueRecordingDeletions,
    RECORDING_CLEANUP_STEPS,
} from "@/server/modules/recordings/delete-recording";
import { searchLibrary } from "@/server/modules/search";
import { upsertSearchDocument } from "@/server/modules/search/index-writer";
import {
    rebuildSearchIndexForAllUsers,
    rebuildSearchIndexForUser,
} from "@/server/modules/search/rebuild";
import { syncRecordingSpeakers } from "@/server/modules/speakers/speaker-review";
import { syncRecordingsForUser } from "@/server/modules/sync/sync-recordings";
import { enqueueTranscriptionJobs } from "@/server/modules/transcription/jobs";
import { persistTranscriptionResult } from "@/server/modules/transcription/transcribe-recording";
import { persistTranscriptionWordsArtifact } from "@/server/modules/transcription/word-artifacts";

// Real disk and process work; leave room for a busy machine.
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const PROJECT_ROOT = process.cwd();
const STORAGE = path.join(fixture.root, "storage");
const layout = getDatabaseLayout(process.env.DATABASE_PATH ?? "");
const SHARDS = [
    "core",
    "library",
    "transcripts",
    "voiceprints",
    "search",
] as const;
const clients = {} as Record<(typeof SHARDS)[number] | "words", Client>;
const USER = "user-a";
const OTHER_USER = "user-b";
let counter = 0;

const fetchMock = vi.fn(async () => {
    throw new Error("network access is not allowed");
});

beforeAll(async () => {
    mkdirSync(path.join(fixture.root, "db"), { recursive: true });
    mkdirSync(STORAGE);
    for (const shard of SHARDS) {
        const client = createClient({
            url: pathToFileURL(layout[shard]).href,
        });
        const baseline = readFileSync(
            path.join(
                PROJECT_ROOT,
                `src/db/migrations/${shard}/0000_${shard}_baseline.sql`,
            ),
            "utf8",
        );
        for (const statement of baseline.split("--> statement-breakpoint")) {
            await client.execute(statement);
        }
        clients[shard] = client;
    }
    clients.words = createClient({
        url: pathToFileURL(path.join(fixture.root, "db", "app-words.db")).href,
    });
    for (const id of [USER, OTHER_USER]) {
        await clients.core.execute({
            sql: "INSERT INTO users (id, email) VALUES (?, ?)",
            args: [id, `${id}@example.test`],
        });
        await clients.core.execute({
            sql: "INSERT INTO user_settings (id, user_id, auto_generate_title) VALUES (?, ?, 0)",
            args: [id, id],
        });
    }
});

beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    fixture.source.recordings = [];
});

afterEach(() => {
    // Deleting a local copy must never reach out to the source.
    expect(fetchMock).not.toHaveBeenCalled();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

afterAll(() => {
    for (const client of Object.values(clients)) client.close();
    rmSync(fixture.root, { force: true, recursive: true });
});

async function count(
    shard: keyof typeof clients,
    table: string,
    recordingId: string,
    column = "recording_id",
) {
    const result = await clients[shard].execute({
        sql: `SELECT count(*) AS n FROM ${table} WHERE ${column} = ?`,
        args: [recordingId],
    });
    return Number(result.rows[0]?.n);
}

async function seedRecording(
    options: {
        userId?: string;
        storagePath?: string;
        sourceProvider?: string;
        upstreamDeleted?: boolean;
        file?: boolean;
    } = {},
) {
    counter += 1;
    const id = `rec-${counter}`;
    const word = `keyword${counter}x`;
    const userId = options.userId ?? USER;
    const storagePath =
        options.storagePath ?? `${userId}/ticnote/${word}.. final.mp3`;
    await clients.library.execute({
        sql: `INSERT INTO recordings (id, user_id, source_provider, source_recording_id,
            provider_device_id, filename, duration, start_time, end_time, storage_path, upstream_deleted)
            VALUES (?, ?, ?, ?, '', ?, 1000, 1, 1001, ?, ?)`,
        args: [
            id,
            userId,
            options.sourceProvider ?? "ticnote",
            `source-${id}`,
            `${word} title`,
            storagePath,
            (options.upstreamDeleted ?? true) ? 1 : 0,
        ],
    });
    await clients.library.execute({
        sql: "INSERT INTO recording_tags (id, user_id, name) VALUES (?, ?, ?)",
        args: [`tag-${id}`, userId, `tag ${id}`],
    });
    await clients.library.execute({
        sql: "INSERT INTO recording_tag_assignments (id, user_id, recording_id, tag_id) VALUES (?, ?, ?, ?)",
        args: [`assign-${id}`, userId, id, `tag-${id}`],
    });
    await clients.library.execute({
        sql: `INSERT INTO transcription_jobs (id, user_id, recording_id, status, claim_token, claim_generation)
            VALUES (?, ?, ?, 'processing', 'token', 1)`,
        args: [`job-${id}`, userId, id],
    });
    await clients.library.execute({
        sql: "INSERT INTO transcription_job_finalizations (job_id, claim_generation, provider, model, payload) VALUES (?, 1, 'p', 'm', '{}')",
        args: [`job-${id}`],
    });
    await persistTranscriptionResult(transcript(userId, id, word));
    await clients.transcripts.execute({
        sql: "INSERT INTO source_artifacts (id, recording_id, user_id, provider, artifact_type, text_content) VALUES (?, ?, ?, 'ticnote', 'official-summary', 'summary')",
        args: [`artifact-${id}`, id, userId],
    });
    await clients.transcripts.execute({
        sql: "INSERT INTO source_artifact_segments (id, source_artifact_id, recording_id, user_id, sort_order, text, content_hash) VALUES (?, ?, ?, ?, 0, 'summary', 'h')",
        args: [`artifact-segment-${id}`, `artifact-${id}`, id, userId],
    });
    if (options.file !== false && storagePath) {
        const file = path.join(STORAGE, storagePath);
        mkdirSync(path.dirname(file), { recursive: true });
        writeFileSync(file, "synthetic audio");
    }
    await rebuildSearchIndexForUser(userId);
    return { id, userId, word, storagePath };
}

function transcript(userId: string, recordingId: string, word: string) {
    return {
        userId,
        recordingId,
        providerName: "voice-transcribe",
        model: "m",
        generateTitle: false,
        result: {
            text: `Speaker 1: ${word} spoken`,
            detectedLanguage: "en",
            speakerSegments: [
                { speaker: "Speaker 1", startMs: 0, endMs: 1, text: word },
            ],
            providerPayload: {
                id: `payload-${recordingId}`,
                language: "en",
                segments: [
                    {
                        id: 0,
                        speakerLabel: "Speaker 1",
                        start: 0,
                        end: 1,
                        text: `${word} spoken`,
                        words: [{ word, start: 0, end: 1 }],
                    },
                ],
            },
        },
    } as unknown as Parameters<typeof persistTranscriptionResult>[0];
}

const CONTENT = [
    ["library", "recordings", "id"],
    ["library", "recording_tag_assignments"],
    ["library", "transcription_jobs"],
    ["transcripts", "transcriptions"],
    ["transcripts", "transcript_segments"],
    ["transcripts", "source_artifacts"],
    ["transcripts", "source_artifact_segments"],
    ["voiceprints", "recording_speakers"],
    ["words", "transcription_words_artifacts"],
    ["search", "search_documents"],
    ["search", "search_chunks"],
    ["search", "search_content_fts"],
] as const;

async function remaining(recordingId: string) {
    const left: string[] = [];
    for (const [shard, table, column] of CONTENT) {
        if ((await count(shard, table, recordingId, column)) > 0) {
            left.push(table);
        }
    }
    if (
        (await count(
            "library",
            "transcription_job_finalizations",
            `job-${recordingId}`,
            "job_id",
        )) > 0
    ) {
        left.push("transcription_job_finalizations");
    }
    return left;
}

async function deletionRow(recordingId: string) {
    const result = await clients.library.execute({
        sql: "SELECT * FROM recording_deletions WHERE recording_id = ?",
        args: [recordingId],
    });
    return result.rows[0];
}

async function makeDue(recordingId: string) {
    await clients.library.execute({
        sql: "UPDATE recording_deletions SET next_attempt_at = 1 WHERE recording_id = ?",
        args: [recordingId],
    });
}

async function failure(promise: Promise<unknown>) {
    return promise.then(
        () => {
            throw new Error("expected a failure");
        },
        (error: { code?: string; status?: number; message: string }) => error,
    );
}

const search = (userId: string, query: string) =>
    searchLibrary({ userId, query });
const audioExists = (storagePath: string) =>
    existsSync(path.join(STORAGE, storagePath));

describe("deleting a local copy", () => {
    it("removes the recording from every shard, the index and the disk", async () => {
        const kept = await seedRecording();
        const target = await seedRecording();
        // The seed really covers every table this test checks.
        expect(await remaining(target.id)).toHaveLength(CONTENT.length + 1);
        expect(await search(USER, target.word)).not.toHaveLength(0);

        await expect(deleteRecordingForUser(USER, target.id)).resolves.toEqual({
            success: true,
        });

        expect(await remaining(target.id)).toEqual([]);
        expect(audioExists(target.storagePath)).toBe(false);
        expect(await search(USER, target.word)).toEqual([]);
        expect(await deletionRow(target.id)).toMatchObject({
            last_error: null,
        });

        expect(await remaining(kept.id)).toHaveLength(CONTENT.length + 1);
        expect(audioExists(kept.storagePath)).toBe(true);
        expect(await search(USER, kept.word)).not.toHaveLength(0);
        expect(
            await count("library", "recording_tags", `tag-${target.id}`, "id"),
        ).toBe(1);
    });

    it("is idempotent for repeated and concurrent requests", async () => {
        const target = await seedRecording();
        const results = await Promise.allSettled(
            [1, 2, 3, 4].map(() => deleteRecordingForUser(USER, target.id)),
        );
        expect(results.map((result) => result.status)).toEqual(
            Array(4).fill("fulfilled"),
        );
        await expect(deleteRecordingForUser(USER, target.id)).resolves.toEqual({
            success: true,
        });
        expect(await remaining(target.id)).toEqual([]);
    });

    it("hides other users' recordings and deletions", async () => {
        const target = await seedRecording();
        expect(
            await failure(deleteRecordingForUser(OTHER_USER, target.id)),
        ).toMatchObject({ code: "not-found", status: 404 });
        expect(await remaining(target.id)).toHaveLength(CONTENT.length + 1);

        await deleteRecordingForUser(USER, target.id);
        expect(
            await failure(deleteRecordingForUser(OTHER_USER, target.id)),
        ).toMatchObject({ code: "not-found", status: 404 });
    });

    it("refuses recordings whose original still lives at the source", async () => {
        const target = await seedRecording({ upstreamDeleted: false });
        expect(
            await failure(deleteRecordingForUser(USER, target.id)),
        ).toMatchObject({ code: "source-owns-original", status: 409 });
        expect(await remaining(target.id)).toHaveLength(CONTENT.length + 1);
        expect(audioExists(target.storagePath)).toBe(true);
    });

    it("deletes recordings without a source, without audio or with audio already gone", async () => {
        for (const options of [
            { sourceProvider: "", upstreamDeleted: false },
            { storagePath: "" },
            { file: false },
            { file: false, storagePath: `${USER}/missing-folder/a.mp3` },
        ]) {
            const target = await seedRecording(options);
            await deleteRecordingForUser(USER, target.id);
            expect(await remaining(target.id)).toEqual([]);
        }
    });
});

describe("storage boundaries", () => {
    const outside = path.join(fixture.root, "outside");
    const victim = path.join(outside, "victim.mp3");

    beforeEach(() => {
        mkdirSync(outside, { recursive: true });
        mkdirSync(path.join(STORAGE, USER), { recursive: true });
        mkdirSync(path.join(STORAGE, OTHER_USER), { recursive: true });
        writeFileSync(victim, "do not delete");
        writeFileSync(path.join(STORAGE, OTHER_USER, "b.mp3"), "theirs");
        for (const link of ["link.mp3", "linked-dir"]) {
            rmSync(path.join(STORAGE, USER, link), { force: true });
        }
        symlinkSync(victim, path.join(STORAGE, USER, "link.mp3"));
        symlinkSync(outside, path.join(STORAGE, USER, "linked-dir"));
    });

    it.each([
        ["parent traversal", `${USER}/../../outside/victim.mp3`],
        ["leading traversal", "../outside/victim.mp3"],
        ["backslash traversal", `${USER}\\..\\..\\outside\\victim.mp3`],
        ["absolute path", victim],
        ["symlinked file", `${USER}/link.mp3`],
        ["symlinked folder", `${USER}/linked-dir/victim.mp3`],
        ["another user's folder", `${OTHER_USER}/b.mp3`],
        ["the user folder itself", USER],
        ["a folder", `${USER}/linked-dir`],
    ])("rejects %s and changes nothing", async (_name, storagePath) => {
        const target = await seedRecording({ storagePath, file: false });
        const error = await failure(deleteRecordingForUser(USER, target.id));

        expect(error).toMatchObject({
            code: "storage-path-rejected",
            status: 409,
        });
        expect(error.message).not.toContain(storagePath);
        expect(error.message).not.toContain(fixture.root);
        expect(readFileSync(victim, "utf8")).toBe("do not delete");
        expect(existsSync(path.join(STORAGE, OTHER_USER, "b.mp3"))).toBe(true);
        expect(await remaining(target.id)).toHaveLength(CONTENT.length + 1);
        expect(await deletionRow(target.id)).toBeUndefined();
    });

    it("does not follow a link that is swapped in after the check", async () => {
        const target = await seedRecording({
            storagePath: `${USER}/swap/victim.mp3`,
        });
        const audio = RECORDING_CLEANUP_STEPS.at(-1);
        if (!audio) throw new Error("missing step");
        const run = audio.run;
        vi.spyOn(audio, "run").mockImplementation(async (deletion) => {
            rmSync(path.join(STORAGE, USER, "swap"), { recursive: true });
            symlinkSync(outside, path.join(STORAGE, USER, "swap"));
            await run(deletion);
        });
        expect(
            await failure(deleteRecordingForUser(USER, target.id)),
        ).toMatchObject({ code: "cleanup-pending" });
        expect(readFileSync(victim, "utf8")).toBe("do not delete");
    });

    it("works when the storage root itself is a link, and fails when it is missing", async () => {
        const link = path.join(fixture.root, "storage-link");
        symlinkSync(STORAGE, link);
        const file = path.join(STORAGE, USER, "via-link.mp3");
        writeFileSync(file, "x");
        await new LocalStorage(link).deleteOwnedFile(
            USER,
            `${USER}/via-link.mp3`,
        );
        expect(existsSync(file)).toBe(false);
        await expect(
            new LocalStorage(path.join(fixture.root, "nope")).deleteOwnedFile(
                USER,
                `${USER}/a.mp3`,
            ),
        ).rejects.toMatchObject({ code: "ENOENT" });
    });

    it.skipIf(process.getuid?.() === 0)(
        "keeps the recording when its audio cannot be deleted",
        async () => {
            const target = await seedRecording({
                storagePath: `${USER}/readonly/a.mp3`,
            });
            const folder = path.join(STORAGE, USER, "readonly");
            chmodSync(folder, 0o500);
            try {
                expect(
                    await failure(deleteRecordingForUser(USER, target.id)),
                ).toMatchObject({ code: "storage-unavailable", status: 503 });
                expect(await remaining(target.id)).toHaveLength(
                    CONTENT.length + 1,
                );
            } finally {
                chmodSync(folder, 0o700);
            }
            await deleteRecordingForUser(USER, target.id);
            expect(audioExists(target.storagePath)).toBe(false);
        },
    );
});

describe("interrupted deletions", () => {
    it("leaves the recording untouched when the library commit fails", async () => {
        const target = await seedRecording();
        await clients.library.execute(
            "CREATE TRIGGER fail_delete BEFORE DELETE ON recordings BEGIN SELECT RAISE(ABORT, 'forced'); END",
        );
        try {
            await failure(deleteRecordingForUser(USER, target.id));
        } finally {
            await clients.library.execute("DROP TRIGGER fail_delete");
        }
        expect(await remaining(target.id)).toHaveLength(CONTENT.length + 1);
        expect(await deletionRow(target.id)).toBeUndefined();
        expect(audioExists(target.storagePath)).toBe(true);
    });

    it.each(
        RECORDING_CLEANUP_STEPS.map((step) => step.name),
    )("reports a failing %s step, hides the recording and recovers", async (name) => {
        for (const recover of ["request", "worker"] as const) {
            const target = await seedRecording();
            const step = RECORDING_CLEANUP_STEPS.find(
                (candidate) => candidate.name === name,
            );
            if (!step) throw new Error("missing step");
            vi.spyOn(step, "run").mockRejectedValueOnce(new Error("disk"));

            expect(
                await failure(deleteRecordingForUser(USER, target.id)),
            ).toMatchObject({ code: "cleanup-pending", status: 503 });
            expect(await deletionRow(target.id)).toMatchObject({
                attempts: 1,
                last_error: name,
                completed_at: null,
            });
            // Not searchable even while the index is not cleaned up.
            expect(await search(USER, target.word)).toEqual([]);
            expect(await remaining(target.id)).not.toContain("recordings");

            if (recover === "request") {
                await deleteRecordingForUser(USER, target.id);
            } else {
                await makeDue(target.id);
                await processDueRecordingDeletions();
            }
            expect(await remaining(target.id)).toEqual([]);
            expect(audioExists(target.storagePath)).toBe(false);
            expect((await deletionRow(target.id))?.completed_at).not.toBeNull();
        }
    });

    it("finishes after the process is killed at any step", async () => {
        const targets = [];
        for (let step = 0; step <= RECORDING_CLEANUP_STEPS.length; step += 1) {
            targets.push(await seedRecording());
        }
        for (const [step, target] of targets.entries()) {
            // Dies right before step N, i.e. after everything up to N-1.
            const child = spawnSync(
                "bun",
                [
                    "-e",
                    `const m = await import("@/server/modules/recordings/delete-recording");
                    const steps = m.RECORDING_CLEANUP_STEPS;
                    steps.splice(${step}, 0, { name: "kill", run: async () => { process.kill(process.pid, "SIGKILL"); await new Promise(() => {}); } });
                    await m.deleteRecordingForUser(${JSON.stringify(USER)}, ${JSON.stringify(target.id)});`,
                ],
                { cwd: PROJECT_ROOT, env: process.env, encoding: "utf8" },
            );
            expect(child.signal, child.stderr).toBe("SIGKILL");
            expect(await count("library", "recordings", target.id, "id")).toBe(
                0,
            );
            expect(await search(USER, target.word)).toEqual([]);
            expect(await deletionRow(target.id)).toMatchObject({
                completed_at: null,
            });
            await makeDue(target.id);
        }
        await processDueRecordingDeletions();
        for (const target of targets) {
            expect(await remaining(target.id)).toEqual([]);
            expect(audioExists(target.storagePath)).toBe(false);
        }
    }, 120_000);

    it("sweeps once more and then forgets the path", async () => {
        const target = await seedRecording();
        await deleteRecordingForUser(USER, target.id);
        expect((await deletionRow(target.id))?.storage_path).toBe(
            target.storagePath,
        );
        // A sync killed between writing the file and noticing the deletion.
        writeFileSync(path.join(STORAGE, target.storagePath), "late");
        await makeDue(target.id);
        await processDueRecordingDeletions();
        expect(audioExists(target.storagePath)).toBe(false);
        expect(await deletionRow(target.id)).toMatchObject({
            storage_path: "",
            next_attempt_at: null,
        });
    });

    it("keeps a file that another recording still uses", async () => {
        const target = await seedRecording();
        const other = await seedRecording({ storagePath: target.storagePath });
        await deleteRecordingForUser(USER, target.id);
        expect(audioExists(target.storagePath)).toBe(true);
        await deleteRecordingForUser(USER, other.id);
        expect(audioExists(target.storagePath)).toBe(false);
    });
});

describe("deletion details", () => {
    it("keeps a new file whose name differs only in case or accents", async () => {
        const target = await seedRecording({
            storagePath: `${USER}/ticnote/Caf\u00e9 Standup.mp3`,
        });
        await deleteRecordingForUser(USER, target.id);
        const variant = await seedRecording({
            storagePath: `${USER}/ticnote/cafe\u0301 standup.mp3`,
        });
        await makeDue(target.id);
        await processDueRecordingDeletions();
        expect(audioExists(variant.storagePath)).toBe(true);
    });

    it("deletes the file when a similarly named recording has its own file", async () => {
        const folder = path.join(STORAGE, USER, "case");
        mkdirSync(folder, { recursive: true });
        writeFileSync(path.join(folder, "Probe"), "");
        const caseInsensitive = existsSync(path.join(folder, "probe"));

        const target = await seedRecording({
            storagePath: `${USER}/case/Meeting.mp3`,
        });
        const other = await seedRecording({
            storagePath: `${USER}/case/meeting.mp3`,
        });
        await deleteRecordingForUser(USER, target.id);
        expect(audioExists(other.storagePath)).toBe(true);
        // One shared file on macOS, two separate files on Linux.
        expect(audioExists(target.storagePath)).toBe(caseInsensitive);
    });

    it("does not mistake an unmounted storage for a deleted file", async () => {
        const target = await seedRecording();
        const mounted = path.join(STORAGE, USER);
        renameSync(mounted, `${mounted}-away`);
        try {
            expect(
                await failure(deleteRecordingForUser(USER, target.id)),
            ).toMatchObject({ code: "storage-unavailable" });
        } finally {
            renameSync(`${mounted}-away`, mounted);
        }
        expect(await remaining(target.id)).toHaveLength(CONTENT.length + 1);
    });

    it("reports a database error after the commit as unfinished cleanup", async () => {
        const target = await seedRecording();
        await clients.library.execute(
            "CREATE TRIGGER fail_outbox BEFORE UPDATE ON recording_deletions BEGIN SELECT RAISE(ABORT, 'forced'); END",
        );
        try {
            expect(
                await failure(deleteRecordingForUser(USER, target.id)),
            ).toMatchObject({ code: "cleanup-pending", status: 503 });
        } finally {
            await clients.library.execute("DROP TRIGGER fail_outbox");
        }
        await deleteRecordingForUser(USER, target.id);
        expect((await deletionRow(target.id))?.completed_at).not.toBeNull();
    });
});

describe("late writers", () => {
    it("rejects a transcript written after the deletion, even without an ownership check", async () => {
        const target = await seedRecording();
        const late = transcript(USER, target.id, target.word);
        // Pause the worker right before its first shard write.
        let release = () => {};
        const paused = new Promise<void>((resolve) => {
            late.isOwned = async () => {
                resolve();
                await new Promise<void>((next) => {
                    release = next;
                });
                late.isOwned = async () => true;
                return true;
            };
        });
        const write = persistTranscriptionResult(late).catch(
            (error: unknown) => error,
        );
        await paused;
        await deleteRecordingForUser(USER, target.id);
        release();
        expect(await write).toBeInstanceOf(Error);

        await expect(
            syncRecordingSpeakers({
                userId: USER,
                recordingId: target.id,
                transcriptText: "Speaker 1: late",
            }),
        ).rejects.toThrow();
        await persistTranscriptionWordsArtifact({
            transcriptionId: "late",
            recordingId: target.id,
            userId: USER,
            payload: { payloadId: "p", language: null, segments: [] },
        });
        await upsertSearchDocument({
            userId: USER,
            entityType: "transcript",
            entityId: "late-segment",
            recordingId: target.id,
            title: target.word,
            body: target.word,
        });
        expect(await remaining(target.id)).toEqual([]);
        expect(await search(USER, target.word)).toEqual([]);
    });

    it("does not queue deleted recordings and still queues the rest", async () => {
        const target = await seedRecording();
        const kept = await seedRecording();
        await deleteRecordingForUser(USER, target.id);
        await clients.library.execute({
            sql: "DELETE FROM transcription_jobs WHERE recording_id = ?",
            args: [kept.id],
        });
        await expect(
            enqueueTranscriptionJobs(USER, [target.id, kept.id]),
        ).resolves.toEqual({ queued: 1 });
    });

    it("drops a sync that was importing the recording while it was deleted", async () => {
        const target = await seedRecording();
        fixture.source.recordings = [sourceItem(target, "v2")];
        const upload = LocalStorage.prototype.uploadFile;
        let uploaded = "";
        vi.spyOn(LocalStorage.prototype, "uploadFile").mockImplementation(
            async function (this: LocalStorage, key, buffer, type) {
                await deleteRecordingForUser(USER, target.id);
                uploaded = key;
                return upload.call(this, key, buffer, type);
            },
        );
        await withAudioDownload(() => syncUser());

        expect(uploaded).not.toBe("");
        expect(audioExists(uploaded)).toBe(false);
        expect(await remaining(target.id)).toEqual([]);
    });

    it("imports a recording that reappears at the source as a new one, on a new path", async () => {
        const target = await seedRecording();
        fixture.source.recordings = [sourceItem(target, "v1")];
        await withAudioDownload(() => syncUser());
        const first = await sourceRow(target.id);
        await clients.library.execute({
            sql: "UPDATE recordings SET upstream_deleted = 1 WHERE id = ?",
            args: [target.id],
        });
        await deleteRecordingForUser(USER, target.id);

        await withAudioDownload(() => syncUser());
        const second = await sourceRow(target.id);
        expect(second?.id).not.toBe(target.id);
        expect(second?.storage_path).not.toBe(first?.storage_path);
        await makeDue(target.id);
        await processDueRecordingDeletions();
        expect(audioExists(String(second?.storage_path))).toBe(true);
    });

    function sourceItem(target: { id: string; word: string }, version: string) {
        return {
            sourceProvider: "ticnote",
            sourceRecordingId: `source-${target.id}`,
            filename: `${target.word} import`,
            durationMs: 1000,
            startTime: new Date(1),
            endTime: new Date(1001),
            version,
            audioDownload: {
                url: "https://audio.example.test/a.mp3",
                fileExtension: "mp3",
            },
            artifacts: { summaryMarkdown: "late summary" },
        };
    }

    async function sourceRow(recordingId: string) {
        const result = await clients.library.execute({
            sql: "SELECT id, storage_path FROM recordings WHERE source_recording_id = ?",
            args: [`source-${recordingId}`],
        });
        return result.rows[0];
    }

    // Wait for the transcription queue so nothing still writes afterwards.
    function syncUser() {
        return syncRecordingsForUser(USER, { awaitTranscriptionQueue: true });
    }

    /** The sync itself downloads audio; everything else stays offline. */
    async function withAudioDownload(run: () => Promise<unknown>) {
        const download = vi.fn(
            async () => new Response(new Uint8Array([1, 2, 3])),
        );
        vi.stubGlobal("fetch", download);
        await run();
        vi.stubGlobal("fetch", fetchMock);
        for (const [url] of download.mock.calls as unknown as [unknown][]) {
            expect(String(url)).toBe("https://audio.example.test/a.mp3");
        }
    }
});

describe("search leftovers", () => {
    it("clears old orphans on rebuild, even for users without recordings", async () => {
        const userId = "user-without-recordings";
        await clients.transcripts.execute({
            sql: "INSERT INTO transcript_segments (id, recording_id, user_id, transcript_origin, sort_seq_ms, text, content_hash) VALUES ('old-seg', 'old-rec', ?, 'local', 0, 'orphanword spoken', 'h')",
            args: [userId],
        });
        await upsertSearchDocument({
            userId,
            entityType: "transcript",
            entityId: "old-seg",
            recordingId: "old-rec",
            body: "orphanword spoken",
        });
        await clients.search.execute(
            "INSERT INTO search_content_fts (rowid, body, entity_type, entity_id, recording_id) VALUES (999999, 'loose', 'transcript', 'x', 'loose-rec')",
        );
        expect(await search(userId, "orphanword")).not.toHaveLength(0);

        await rebuildSearchIndexForAllUsers();

        expect(await search(userId, "orphanword")).toEqual([]);
        expect(await count("search", "search_chunks", "old-rec")).toBe(0);
        expect(await count("search", "search_content_fts", "old-rec")).toBe(0);
        expect(await count("search", "search_content_fts", "loose-rec")).toBe(
            0,
        );
    });
});
