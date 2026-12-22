import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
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

// Real SQLite shards, real files and a local HTTP upstream. Syncs that get
// interrupted run in a child process, which is really killed.
const testDir = mkdtempSync(path.join(tmpdir(), "betterainote-interrupt-"));
process.env.APP_URL = "http://127.0.0.1:3216";
process.env.BETTER_AUTH_SECRET = "0123456789abcdef".repeat(4);
process.env.ENCRYPTION_KEY = "0123456789abcdef".repeat(4);
process.env.DATABASE_PATH = path.join(testDir, "app.db");
process.env.LOCAL_STORAGE_PATH = path.join(testDir, "storage");
process.env.TRANSCRIPT_WORDS_DATABASE_PATH = process.env.DATABASE_PATH;

const USER = "user-1";
const SHARDS = [
    "core",
    "library",
    "transcripts",
    "voiceprints",
    "search",
] as const;
const db = {} as Record<(typeof SHARDS)[number], Client>;

interface Note {
    id: string;
    version: number;
    word: string;
    hasAudio?: boolean;
    hasText?: boolean;
}
let notes: Note[] = [];
let downloads: string[] = [];
let answerAudio: (() => Promise<number>) | null = null;
let baseUrl = "";
const audioOf = (note: Note) => `audio ${note.id} v${note.version}`.repeat(20);

const upstream = createServer((request, response) => {
    const url = new URL(request.url ?? "", "http://upstream");
    const id = url.pathname.split("/").at(-1);
    const note = notes.find((item) => item.id === id);
    if (url.pathname.startsWith("/audio/") && note) {
        downloads.push(note.id);
        const status = answerAudio ? answerAudio() : Promise.resolve(200);
        void status.then((code) => response.writeHead(code).end(audioOf(note)));
        return;
    }
    let data: unknown = null;
    if (url.pathname.endsWith("/chats")) {
        data = [{ name: "Recordings", project_id: "p1" }];
    } else if (url.pathname.endsWith("/file-tree")) {
        data = notes.map((item) => ({ id: item.id, name: item.id }));
    } else if (note) {
        data = {
            duration: 60,
            startTime: 1_760_000_000_000,
            title: `Note ${note.id}`,
            updateTime: note.version,
            ...(note.hasAudio === false
                ? {}
                : { formatUrl: `${baseUrl}/audio/${note.id}?f=a.wav` }),
            ...(note.hasText === false
                ? {}
                : {
                      summaryJson: JSON.stringify({
                          md: `Summary ${note.word}`,
                      }),
                      transcribeJson: JSON.stringify([
                          {
                              end: 2,
                              speaker: "A",
                              start: 1,
                              text: `${note.word} spoken`,
                          },
                          {
                              end: 4,
                              speaker: "B",
                              start: 3,
                              text: `${note.word} answered`,
                          },
                      ]),
                  }),
        };
    }
    response.setHeader("Content-Type", "application/json");
    response.end(JSON.stringify({ code: 200, data }));
});

let sync: typeof import("@/server/modules/sync/sync-recordings");
let search: typeof import("@/server/modules/search");
let recordingsModule: typeof import("@/server/modules/recordings/delete-recording");
let encrypt: typeof import("@/lib/encryption").encrypt;

/**
 * Runs one sync in a child that kills itself right before its `step`-th write.
 * Writes are SQL statements that change something, transaction boundaries, and
 * two for the audio file: before it and after half of it.
 */
async function syncAndKill(step: number, repullId?: string) {
    const script = `
        const { default: Native } = await import("libsql");
        let writes = 0;
        const step = () => {
            writes += 1;
            if (writes === ${step}) process.kill(process.pid, "SIGKILL");
        };
        const wrap = (statement, sql) => {
            if (!/^\\s*(insert|update|delete|begin|commit)/i.test(sql)) return statement;
            for (const method of ["run", "all"]) {
                const call = statement[method].bind(statement);
                statement[method] = (...args) => { step(); return call(...args); };
            }
            return statement;
        };
        const prepare = Native.prototype.prepare;
        Native.prototype.prepare = function (sql) { return wrap(prepare.call(this, sql), sql); };
        const { LocalStorage } = await import("@/lib/storage/local-storage");
        const upload = LocalStorage.prototype.uploadFile;
        LocalStorage.prototype.uploadFile = async function (key, buffer, type) {
            step();
            await upload.call(this, key, buffer.subarray(0, buffer.length / 2), type);
            step();
            return upload.call(this, key, buffer, type);
        };
        const sync = await import("@/server/modules/sync/sync-recordings");
        const result = await ${
            repullId
                ? `sync.repullSourceRecordingForUser("${USER}", "${repullId}")`
                : `sync.syncRecordingsForUser("${USER}")`
        };
        if (result.errors?.length > 0) throw new Error(result.errors.join());
        console.log("writes=" + writes);
        process.exit(0);
    `;
    const child = spawn("bun", ["-e", script], {
        cwd: process.cwd(),
        env: process.env,
    });
    let output = "";
    child.stdout.on("data", (chunk) => {
        output += chunk;
    });
    child.stderr.on("data", (chunk) => {
        output += chunk;
    });
    const signal = await new Promise<string | null>((resolve) =>
        child.on("close", (_code, killedBy) => resolve(killedBy)),
    );
    const writes = /writes=(\d+)/.exec(output)?.[1];
    if (signal !== "SIGKILL" && !writes) throw new Error(output);
    return { killed: signal === "SIGKILL", writes: Number(writes) };
}

async function syncNow() {
    const result = await sync.syncRecordingsForUser(USER);
    expect(result.errors).toEqual([]);
    return result;
}

const read = async (shard: (typeof SHARDS)[number], query: string) =>
    (await db[shard].execute(query)).rows.map((row) => ({ ...row }));

/** Everything a sync stores, without generated ids and timestamps. */
async function readLibrary() {
    const notesById = new Map<unknown, unknown>(
        (
            await read(
                "library",
                "SELECT id, source_recording_id FROM recordings",
            )
        ).map((row) => [row.id, row.source_recording_id]),
    );
    const named = (rows: Array<Record<string, unknown>>) =>
        rows
            .map(({ recording_id, ...row }) =>
                JSON.stringify({ ...row, note: notesById.get(recording_id) }),
            )
            .sort();
    const recordings = await read(
        "library",
        `SELECT source_recording_id, source_version, filename, duration,
            storage_path, filesize, upstream_deleted, source_import_state
         FROM recordings ORDER BY source_recording_id`,
    );
    return {
        recordings,
        audio: recordings.map((row) =>
            row.storage_path
                ? readFileSync(
                      path.join(testDir, "storage", String(row.storage_path)),
                      "utf8",
                  )
                : null,
        ),
        jobs: named(
            await read(
                "library",
                "SELECT recording_id, user_id, status, force, attempts FROM transcription_jobs",
            ),
        ),
        artifacts: named(
            await read(
                "transcripts",
                "SELECT recording_id, artifact_type, text_content, markdown_content, payload FROM source_artifacts",
            ),
        ),
        artifactSegments: named(
            await read(
                "transcripts",
                "SELECT recording_id, segment_type, heading, sort_order, text FROM source_artifact_segments",
            ),
        ),
        transcriptSegments: named(
            await read(
                "transcripts",
                "SELECT recording_id, raw_speaker_label, sort_seq_ms, text FROM transcript_segments",
            ),
        ),
    };
}

async function readIndex() {
    await search.processPendingSearchIndexJobs();
    return (
        await read(
            "search",
            "SELECT entity_type, title, content_hash FROM search_documents WHERE deleted_at IS NULL",
        )
    )
        .map((row) => JSON.stringify(row))
        .sort();
}

/** A finished library must stay untouched and must not be downloaded again. */
async function expectSettled() {
    const before = await readLibrary();
    const jobs = await read("search", "SELECT id FROM search_index_jobs");
    downloads = [];
    expect(await syncNow()).toMatchObject({
        newRecordings: 0,
        pendingTranscriptionIds: [],
        updatedRecordings: 0,
    });
    expect(downloads).toEqual([]);
    expect(await readLibrary()).toEqual(before);
    expect(await read("search", "SELECT id FROM search_index_jobs")).toEqual(
        jobs,
    );
}

async function reset() {
    for (const [shard, tables] of [
        [
            "library",
            ["transcription_jobs", "recording_deletions", "recordings"],
        ],
        [
            "transcripts",
            [
                "transcriptions",
                "source_artifacts",
                "source_artifact_segments",
                "transcript_segments",
                "deleted_recordings",
            ],
        ],
        [
            "search",
            [
                "search_index_jobs",
                "search_tombstones",
                "search_content_fts",
                "search_chunks",
                "search_documents",
            ],
        ],
        ["core", ["user_settings", "source_connections"]],
    ] as const) {
        for (const table of tables)
            await db[shard].execute(`DELETE FROM ${table}`);
    }
    rmSync(path.join(testDir, "storage"), { force: true, recursive: true });
    const now = Date.now() - 60_000;
    await db.core.execute({
        sql: `INSERT INTO source_connections
                (id, user_id, provider, enabled, auth_mode, base_url, config,
                 secret_config, sync_status, created_at, updated_at)
              VALUES ('c1', ?, 'ticnote', 1, 'bearer', ?, '{}', ?, 'idle', ?, ?)`,
        args: [
            USER,
            baseUrl,
            encrypt(JSON.stringify({ bearerToken: "fake" })),
            now,
            now,
        ],
    });
    downloads = [];
}

async function setAutoTranscribe(enabled: boolean, updatedAt: number) {
    await db.core.execute({
        sql: "INSERT OR REPLACE INTO user_settings (id, user_id, auto_transcribe, auto_generate_title, created_at, updated_at) VALUES ('s1', ?, ?, 0, ?, ?)",
        args: [USER, enabled ? 1 : 0, updatedAt, updatedAt],
    });
}

/** The state after a kill right behind the recording row. */
async function dropSourceData() {
    for (const table of [
        "source_artifacts",
        "source_artifact_segments",
        "transcript_segments",
    ])
        await db.transcripts.execute(`DELETE FROM ${table}`);
}

const forgetImportState = () =>
    db.library.execute("UPDATE recordings SET source_import_state = NULL");

describe("sync after an interruption", () => {
    beforeAll(async () => {
        for (const shard of SHARDS) {
            const suffix = shard === "core" ? "" : `-${shard}`;
            db[shard] = createClient({
                url: pathToFileURL(path.join(testDir, `app${suffix}.db`)).href,
            });
            const baseline = readFileSync(
                `src/db/migrations/${shard}/0000_${shard}_baseline.sql`,
                "utf8",
            );
            for (const statement of baseline.split("--> statement-breakpoint"))
                if (statement.trim()) await db[shard].execute(statement);
        }
        await db.core.execute({
            sql: "INSERT INTO users (id, email) VALUES (?, 'interrupt@example.test')",
            args: [USER],
        });
        await new Promise<void>((resolve) =>
            upstream.listen(0, "127.0.0.1", resolve),
        );
        baseUrl = `http://127.0.0.1:${(upstream.address() as AddressInfo).port}`;
        ({ encrypt } = await import("@/lib/encryption"));
        sync = await import("@/server/modules/sync/sync-recordings");
        search = await import("@/server/modules/search");
        recordingsModule = await import(
            "@/server/modules/recordings/delete-recording"
        );
    }, 60_000);

    beforeEach(async () => {
        notes = [
            { id: "note-a", version: 1, word: "alpha" },
            { id: "note-b", version: 1, word: "bravo" },
        ];
        answerAudio = null;
        await reset();
        vi.spyOn(console, "error").mockImplementation(() => {});
        vi.spyOn(console, "warn").mockImplementation(() => {});
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    afterAll(async () => {
        upstream.closeAllConnections();
        await new Promise((resolve) => upstream.close(resolve));
        for (const client of Object.values(db)) client.close();
        rmSync(testDir, { force: true, recursive: true });
    });

    it.each([
        ["a first import", false],
        ["an update of imported recordings", true],
    ])(
        "completes %s killed before any of its writes",
        async (_name, isUpdate) => {
            const prepare = async () => {
                await reset();
                for (const note of notes) note.version = 1;
                if (!isUpdate) return;
                await syncNow();
                await readIndex();
                notes = notes.map((note) => ({
                    ...note,
                    version: 2,
                    word: `${note.word}new`,
                }));
            };
            const words = notes.map((note) => note.word);
            const restoreWords = () => {
                notes = notes.map((note, index) => ({
                    ...note,
                    word: words[index],
                }));
            };

            await prepare();
            const { writes } = await syncAndKill(0);
            const expected = await readLibrary();
            const expectedIndex = await readIndex();
            expect(expected.recordings).toHaveLength(2);
            expect(expected.jobs).toHaveLength(2);
            expect(expected.artifacts).toHaveLength(6);
            expect(expected.audio).toEqual(notes.map(audioOf));
            expect(writes).toBeGreaterThan(20);

            for (let step = 1; step <= writes; step += 1) {
                restoreWords();
                await prepare();
                downloads = [];
                expect(await syncAndKill(step), `step ${step}`).toMatchObject({
                    killed: true,
                });
                const [stored] = await read(
                    "library",
                    `SELECT count(*) AS n FROM recordings
                 WHERE source_version = ${notes[0].version}
                 AND coalesce(source_import_state, '') NOT LIKE 'audio:%'`,
                );
                downloads = [];

                await syncNow();

                // Audio that was stored completely is not fetched again.
                expect(downloads, `step ${step}`).toHaveLength(
                    2 - Number(stored.n),
                );
                expect(await readLibrary(), `step ${step}`).toEqual(expected);
                expect(await readIndex(), `step ${step}`).toEqual(
                    expectedIndex,
                );
                await expectSettled();
            }
        },
        300_000,
    );

    it("repairs the audio of a re-pull that was killed while writing the file", async () => {
        await syncNow();
        const expected = await readLibrary();
        const [recording] = expected.recordings;
        const file = path.join(
            testDir,
            "storage",
            String(recording.storage_path),
        );
        const [row] = await read(
            "library",
            "SELECT id FROM recordings ORDER BY source_recording_id",
        );
        // Its writes start with the mark, the empty file and half of the file.
        expect(await syncAndKill(3, String(row.id))).toMatchObject({
            killed: true,
        });
        const damaged = readFileSync(file, "utf8");
        expect(damaged).toHaveLength(audioOf(notes[0]).length / 2);

        // Half a file must not reach a transcription provider.
        await db.library.execute({
            sql: "DELETE FROM transcription_jobs WHERE recording_id != ?",
            args: [String(row.id)],
        });
        const { processDueTranscriptionJobs } = await import(
            "@/server/modules/transcription/jobs"
        );
        expect(await processDueTranscriptionJobs()).toMatchObject({
            processed: 0,
        });

        // Without a download address the broken file has to stay marked.
        notes[0].hasAudio = false;
        await syncNow();
        expect(readFileSync(file, "utf8")).toBe(damaged);

        notes[0].hasAudio = true;
        await syncNow();
        const { jobs, ...repaired } = await readLibrary();
        const { jobs: allJobs, ...original } = expected;
        expect(repaired).toEqual(original);
        expect(jobs).toEqual([allJobs[0]]);
        await expectSettled();
    });

    it("neither transcribes nor reindexes while damaged audio cannot be downloaded", async () => {
        notes = notes.slice(0, 1);
        await setAutoTranscribe(false, Date.now() - 60_000);
        await syncNow();
        await db.library.execute(
            "UPDATE recordings SET source_import_state = 'audio:gone'",
        );
        await setAutoTranscribe(true, Date.now());
        notes[0].version = 2;
        answerAudio = async () => 503;
        await syncNow();
        const jobs = () =>
            read("library", "SELECT status FROM transcription_jobs");
        const indexJobs = () =>
            read("search", "SELECT id FROM search_index_jobs");
        const before = await indexJobs();
        expect(await syncNow()).toMatchObject({ updatedRecordings: 0 });
        expect(await indexJobs()).toEqual(before);
        expect(await jobs()).toEqual([]);

        // A kill between a transcript and its segments is still repaired.
        await db.transcripts.execute("DELETE FROM transcript_segments");
        await syncNow();
        expect((await readLibrary()).transcriptSegments).toHaveLength(2);

        answerAudio = null;
        await syncNow();
        expect(await jobs()).toEqual([{ status: "pending" }]);
        const library = await readLibrary();
        expect(library.audio).toEqual([audioOf(notes[0])]);
        await expectSettled();
    });

    it("keeps the mark of another sync that is replacing the audio", async () => {
        notes = notes.slice(0, 1);
        await syncNow();
        notes[0].version = 2;
        answerAudio = async () => {
            await db.library.execute(
                "UPDATE recordings SET source_import_state = 'audio:other'",
            );
            return 503;
        };
        await syncNow();
        expect((await readLibrary()).recordings).toMatchObject([
            { source_import_state: "audio:other", source_version: "2" },
        ]);
    });

    describe("recordings imported before interruptions were tracked", () => {
        it("adds everything an interrupted import left out", async () => {
            await syncNow();
            const expected = await readLibrary();
            const expectedIndex = await readIndex();
            await dropSourceData();
            await db.library.execute("DELETE FROM transcription_jobs");
            for (const table of [
                "search_index_jobs",
                "search_content_fts",
                "search_chunks",
                "search_documents",
            ])
                await db.search.execute(`DELETE FROM ${table}`);
            await forgetImportState();
            downloads = [];

            const result = await syncNow();

            expect(result.updatedRecordings).toBe(2);
            expect(result.pendingTranscriptionIds).toHaveLength(2);
            expect(downloads).toEqual([]);
            expect(await readLibrary()).toEqual(expected);
            expect(await readIndex()).toEqual(expectedIndex);
            await expectSettled();
        });

        it("replaces segments and index entries that are older than their transcript", async () => {
            await syncNow();
            const expected = await readLibrary();
            const expectedIndex = await readIndex();
            await db.transcripts.execute(
                "UPDATE transcript_segments SET text = 'old', content_hash = 'old' WHERE text LIKE 'alpha%'",
            );
            await db.search.execute(
                "UPDATE search_documents SET content_hash = 'old' WHERE entity_type = 'transcript'",
            );
            await forgetImportState();

            await syncNow();

            expect(await readLibrary()).toEqual(expected);
            expect(await readIndex()).toEqual(expectedIndex);
        });

        it("leaves intact recordings alone and does not count them as updated", async () => {
            await syncNow();
            const expected = await readLibrary();
            await forgetImportState();
            downloads = [];
            expect(await syncNow()).toMatchObject({
                pendingTranscriptionIds: [],
                updatedRecordings: 0,
            });
            expect(downloads).toEqual([]);
            expect(await readLibrary()).toEqual(expected);
        });

        const dropJobs = async () => {
            await db.library.execute("DELETE FROM transcription_jobs");
            await forgetImportState();
        };
        const jobCount = async () =>
            (await read("library", "SELECT id FROM transcription_jobs")).length;

        it("does not transcribe what was imported while that may have been off", async () => {
            await setAutoTranscribe(false, Date.now() - 60_000);
            await syncNow();
            expect(await jobCount()).toBe(0);
            await forgetImportState();
            await setAutoTranscribe(true, Date.now() + 1000);
            // The source has a transcript now that it did not have before.
            await dropSourceData();

            await syncNow();

            expect(await jobCount()).toBe(0);
            expect((await readLibrary()).artifacts).toHaveLength(6);
        });

        it("transcribes when the settings prove that it was on", async () => {
            await setAutoTranscribe(true, Date.now() - 60_000);
            await syncNow();
            await dropJobs();
            await syncNow();
            expect(await jobCount()).toBe(2);
        });

        it("transcribes when missing segments prove an interruption", async () => {
            await syncNow();
            await dropJobs();
            await setAutoTranscribe(true, Date.now() + 1000);
            await db.transcripts.execute(
                "DELETE FROM transcript_segments WHERE text LIKE 'alpha%'",
            );
            await syncNow();
            expect(await jobCount()).toBe(1);
        });

        it("never transcribes a recording twice", async () => {
            await syncNow();
            await dropJobs();
            for (const { id } of await read(
                "library",
                "SELECT id FROM recordings",
            ))
                await db.transcripts.execute({
                    sql: "INSERT INTO transcriptions (id, recording_id, user_id, text, provider, model) VALUES (?, ?, ?, 'done', 'p', 'm')",
                    args: [`t-${id}`, id, USER],
                });
            await syncNow();
            expect(await jobCount()).toBe(0);
        });
    });

    it("keeps looking for source data while the source answers only partly", async () => {
        await syncNow();
        const expected = await readLibrary();
        await dropSourceData();
        await db.library.execute(
            "UPDATE recordings SET source_import_state = 'pending:gone'",
        );
        const provider = await import(
            "@/lib/data-sources/providers/ticnote/definition"
        );
        const list = provider.TicNoteSourceClient.prototype.listRecordings;
        const partly = vi
            .spyOn(provider.TicNoteSourceClient.prototype, "listRecordings")
            .mockImplementation(async function (
                this: InstanceType<typeof provider.TicNoteSourceClient>,
            ) {
                return (await list.call(this)).map((item) => ({
                    ...item,
                    artifacts: { detailPayload: {}, incomplete: true },
                }));
            });

        await syncNow();
        const states = async () =>
            (
                await read(
                    "library",
                    "SELECT source_import_state AS state FROM recordings",
                )
            ).map((row) => String(row.state).split(":")[0]);
        expect(await states()).toEqual(["partial", "partial"]);
        // Nothing new to store, so the same answer changes nothing.
        await expectSettled();

        partly.mockRestore();
        await syncNow();
        expect(await readLibrary()).toEqual(expected);
        await expectSettled();
    });

    it("finishes a recording that has no source data at all", async () => {
        notes = [{ id: "note-a", version: 1, word: "x", hasText: false }];
        await syncNow();
        await db.library.execute(
            "UPDATE recordings SET source_import_state = 'pending:gone'",
        );
        await syncNow();
        expect((await readLibrary()).recordings).toMatchObject([
            { source_import_state: "complete" },
        ]);
    });

    it("does not bring back a recording that was deleted after the interruption", async () => {
        await syncNow();
        const [target] = await read(
            "library",
            "SELECT id FROM recordings WHERE source_recording_id = 'note-a'",
        );
        await db.library.execute(
            "UPDATE recordings SET source_import_state = 'pending:gone', upstream_deleted = 1",
        );
        notes = notes.slice(1);
        await recordingsModule.deleteRecordingForUser(USER, String(target.id));

        await syncNow();

        const library = await readLibrary();
        expect(library.recordings).toMatchObject([
            { source_import_state: "complete", source_recording_id: "note-b" },
        ]);
        expect(library.jobs).toHaveLength(1);
        for (const table of ["source_artifacts", "transcript_segments"])
            expect(
                await read(
                    "transcripts",
                    `SELECT id FROM ${table} WHERE recording_id = '${target.id}'`,
                ),
            ).toEqual([]);
    });

    it("waits for a disconnected source and continues after it is connected again", async () => {
        await syncNow();
        const expected = await readLibrary();
        await dropSourceData();
        await db.library.execute(
            "UPDATE recordings SET source_import_state = 'pending:gone'",
        );
        await db.core.execute("UPDATE source_connections SET enabled = 0");
        await sync.syncRecordingsForUser(USER);
        expect((await readLibrary()).artifacts).toEqual([]);

        await db.core.execute("UPDATE source_connections SET enabled = 1");
        await syncNow();
        expect(await readLibrary()).toEqual(expected);
    });

    it("resumes index jobs of a stopped worker without counting an attempt", async () => {
        await syncNow();
        const minutesAgo = (minutes: number) => Date.now() - minutes * 60_000;
        const setStarted = (startedAt: number) =>
            db.search.execute({
                sql: "UPDATE search_index_jobs SET status = 'indexing', started_at = ?",
                args: [startedAt],
            });
        const statuses = async () =>
            (
                await read(
                    "search",
                    "SELECT status || attempts AS s FROM search_index_jobs",
                )
            ).map((row) => row.s);

        await setStarted(minutesAgo(2));
        await search.processPendingSearchIndexJobs({
            workerStartedAt: new Date(minutesAgo(3)),
        });
        expect(await statuses()).toEqual(["indexing0", "indexing0"]);

        await search.processPendingSearchIndexJobs({
            workerStartedAt: new Date(minutesAgo(1)),
        });
        expect(await statuses()).toEqual(["completed0", "completed0"]);
    });
});
