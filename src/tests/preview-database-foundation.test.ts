import { execFileSync } from "node:child_process";
import {
    existsSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    rmSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createClient } from "@libsql/client";
import { describe, expect, it } from "vitest";
import { getDatabaseLayout } from "@/db/paths";
import { SEARCH_INDEX_VERSION } from "@/db/search-index-version";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PROJECT_ROOT = path.resolve(ROOT, "..");

function readProjectFile(relativePath: string) {
    return readFileSync(path.join(ROOT, relativePath), "utf8");
}

function migrationSqlFiles(shard: string) {
    return readdirSync(path.join(ROOT, "db/migrations", shard))
        .filter((entry) => entry.endsWith(".sql"))
        .sort();
}

function runMigrate(databasePath: string) {
    execFileSync("bun", ["./src/db/migrate.ts"], {
        cwd: PROJECT_ROOT,
        encoding: "utf8",
        env: {
            ...process.env,
            DATABASE_PATH: databasePath,
        },
    });
}

async function readCoreColumnNames(databasePath: string) {
    const client = createClient({ url: pathToFileURL(databasePath).href });
    try {
        const result = await client.execute("PRAGMA table_info(user_settings)");
        return result.rows.map((row) => String(row.name));
    } finally {
        await client.close();
    }
}

async function readColumnNames(databasePath: string, table: string) {
    const client = createClient({ url: pathToFileURL(databasePath).href });
    try {
        const result = await client.execute(`PRAGMA table_info(${table})`);
        return result.rows.map((row) => String(row.name));
    } finally {
        await client.close();
    }
}

async function hasTable(databasePath: string, table: string) {
    const client = createClient({ url: pathToFileURL(databasePath).href });
    try {
        const result = await client.execute({
            sql: "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?",
            args: [table],
        });
        return result.rows.length === 1;
    } finally {
        await client.close();
    }
}

describe("preview database foundation", () => {
    it("derives a rebuildable search sidecar next to the business databases", () => {
        expect(getDatabaseLayout("/tmp/betterainote.db")).toMatchObject({
            core: "/tmp/betterainote.db",
            library: "/tmp/betterainote-library.db",
            transcripts: "/tmp/betterainote-transcripts.db",
            voiceprints: "/tmp/betterainote-voiceprints.db",
            search: "/tmp/betterainote-search.db",
        });
    });

    it("adds normalized transcript segment tables for local and source transcripts", () => {
        const migrationPath = path.join(
            ROOT,
            "db/migrations/transcripts/0000_transcripts_baseline.sql",
        );

        expect(existsSync(migrationPath)).toBe(true);

        const migration = readFileSync(migrationPath, "utf8");

        expect(migration).toContain("CREATE TABLE `transcript_segments`");
        expect(migration).toContain("`transcript_origin` text NOT NULL");
        expect(migration).toContain("`source_artifact_id` text");
        expect(migration).toContain("`sort_seq_ms` integer NOT NULL");
        expect(migration).toContain(
            "CREATE INDEX `transcript_segments_user_recording_sort_idx`",
        );
        expect(migration).toContain("CREATE TABLE `source_artifact_segments`");
    });

    it("keeps the preview database contract as shard baselines instead of development migration fragments", () => {
        expect(migrationSqlFiles("core")).toEqual(["0000_core_baseline.sql"]);
        expect(migrationSqlFiles("library")).toEqual([
            "0000_library_baseline.sql",
        ]);
        expect(migrationSqlFiles("transcripts")).toEqual([
            "0000_transcripts_baseline.sql",
        ]);
        expect(migrationSqlFiles("voiceprints")).toEqual([
            "0000_voiceprints_baseline.sql",
        ]);
        expect(migrationSqlFiles("search")).toEqual([
            "0000_search_baseline.sql",
        ]);

        const coreBaseline = readProjectFile(
            "db/migrations/core/0000_core_baseline.sql",
        );
        const coreSchema = readProjectFile("db/schema/core.ts");

        expect(coreBaseline).toContain(
            "`private_transcription_no_repeat_ngram_size` integer",
        );
        expect(coreBaseline).toContain(
            "`display_density` text DEFAULT 'comfy' NOT NULL",
        );
        expect(coreBaseline).toContain(
            "`default_volume` integer DEFAULT 80 NOT NULL",
        );
        expect(coreBaseline).toContain(
            "`auto_transcribe` integer DEFAULT 1 NOT NULL",
        );
        expect(coreBaseline).toContain("`default_transcription_provider` text");
        expect(coreBaseline).toContain(
            "`transcription_engine` text DEFAULT 'voscript' NOT NULL",
        );
        expect(coreBaseline).toContain("`vstream_module_specifier` text");
        expect(coreSchema).toContain(
            'defaultVolume: integer("default_volume").notNull().default(80)',
        );
        expect(coreSchema).toContain(
            'autoTranscribe: bool("auto_transcribe").notNull().default(true)',
        );
        expect(coreSchema).toContain(
            'defaultTranscriptionProvider: text("default_transcription_provider")',
        );
        expect(coreSchema).toContain(
            'transcriptionEngine: text("transcription_engine")',
        );
        expect(coreSchema).toContain(
            'vstreamModuleSpecifier: text("vstream_module_specifier")',
        );
        expect(
            readProjectFile("db/migrations/library/0000_library_baseline.sql"),
        ).toContain("CREATE TABLE `recording_tags`");
    });

    it("defines the search sidecar as a rebuildable recordings/transcripts/speakers/tags index", () => {
        const migrationPath = path.join(
            ROOT,
            "db/migrations/search/0000_search_baseline.sql",
        );

        expect(existsSync(migrationPath)).toBe(true);

        const migration = readFileSync(migrationPath, "utf8");

        expect(migration).toContain("CREATE TABLE `search_documents`");
        expect(migration).toContain("CREATE TABLE `search_chunks`");
        expect(migration).toContain(
            "CREATE VIRTUAL TABLE `search_content_fts`",
        );
        expect(migration).not.toContain("content=''");
        expect(migration).toContain("CREATE TABLE `search_index_jobs`");
        expect(migration).toContain("CREATE TABLE `search_tombstones`");
        expect(migration).toContain("`idempotency_key` text");
        expect(migration).toContain("search_index_jobs_idempotency_key_unique");
        expect(migration).toContain("`index_version` integer");
        expect(migration).toContain("`content_hash` text NOT NULL");
        expect(migration).toContain(
            "CHECK (`entity_type` IN ('recording','transcript','speaker','tag'))",
        );
        expect(migration).not.toContain("provider_payload");
        expect(migration).not.toContain("source_report");

        const voiceprintsMigration = readProjectFile(
            "db/migrations/voiceprints/0000_voiceprints_baseline.sql",
        );
        expect(voiceprintsMigration).toContain(
            "CREATE TABLE `speaker_profile_retry_authorizations`",
        );
        expect(voiceprintsMigration).toContain(
            "speaker_profile_retry_authorizations_nonce_unique",
        );
    });

    it("wires the search shard through runtime migration and E2E setup", () => {
        const migrateScript = readProjectFile("db/migrate.ts");
        const e2eSetupScript = readProjectFile("../scripts/e2e-setup.mjs");

        expect(migrateScript).toContain("layout.search");
        expect(migrateScript).toContain("migrations/search");
        expect(migrateScript).toContain("PRAGMA table_info(user_settings)");
        expect(migrateScript).toContain(
            "ALTER TABLE user_settings ADD COLUMN default_transcription_provider text",
        );
        expect(e2eSetupScript).toContain("search:");
        expect(e2eSetupScript).toContain("migrations/search");
    });

    it("adds the default provider column to a legacy core database and remains idempotent", async () => {
        const tempDir = mkdtempSync(
            path.join(os.tmpdir(), "betterainote-migration-"),
        );
        const databasePath = path.join(tempDir, "legacy.db");

        try {
            runMigrate(databasePath);

            const legacyClient = createClient({
                url: pathToFileURL(databasePath).href,
            });
            try {
                await legacyClient.execute(
                    "ALTER TABLE user_settings DROP COLUMN default_transcription_provider",
                );
                await legacyClient.execute(
                    "ALTER TABLE user_settings DROP COLUMN transcription_engine",
                );
                await legacyClient.execute(
                    "ALTER TABLE user_settings DROP COLUMN vstream_module_specifier",
                );
            } finally {
                await legacyClient.close();
            }

            runMigrate(databasePath);
            runMigrate(databasePath);

            const columns = await readCoreColumnNames(databasePath);
            expect(columns).toContain("default_transcription_provider");
            expect(columns).toContain("transcription_engine");
            expect(columns).toContain("vstream_module_specifier");
        } finally {
            rmSync(tempDir, { force: true, recursive: true });
        }
    });

    it("keeps speaker retry durability available for fresh and already-migrated preview shards", async () => {
        const tempDir = mkdtempSync(
            path.join(os.tmpdir(), "betterainote-speaker-retry-migration-"),
        );
        const databasePath = path.join(tempDir, "preview.db");
        const layout = getDatabaseLayout(databasePath);

        try {
            runMigrate(databasePath);

            expect(
                await readColumnNames(layout.search, "search_index_jobs"),
            ).toContain("idempotency_key");
            expect(
                await hasTable(
                    layout.voiceprints,
                    "speaker_profile_retry_authorizations",
                ),
            ).toBe(true);

            const searchClient = createClient({
                url: pathToFileURL(layout.search).href,
            });
            const voiceprintsClient = createClient({
                url: pathToFileURL(layout.voiceprints).href,
            });
            try {
                await searchClient.execute(
                    "DROP INDEX search_index_jobs_idempotency_key_unique",
                );
                await searchClient.execute(
                    "ALTER TABLE search_index_jobs DROP COLUMN idempotency_key",
                );
                await voiceprintsClient.execute(
                    "DROP TABLE speaker_profile_retry_authorizations",
                );
            } finally {
                await Promise.all([
                    searchClient.close(),
                    voiceprintsClient.close(),
                ]);
            }

            runMigrate(databasePath);
            runMigrate(databasePath);

            expect(
                await readColumnNames(layout.search, "search_index_jobs"),
            ).toContain("idempotency_key");
            expect(
                await hasTable(
                    layout.voiceprints,
                    "speaker_profile_retry_authorizations",
                ),
            ).toBe(true);
        } finally {
            rmSync(tempDir, { force: true, recursive: true });
        }
    });

    it("adds search job batches and the progress index to a legacy search shard", async () => {
        const tempDir = mkdtempSync(
            path.join(os.tmpdir(), "betterainote-search-batch-migration-"),
        );
        const databasePath = path.join(tempDir, "preview.db");
        const layout = getDatabaseLayout(databasePath);

        try {
            runMigrate(databasePath);

            const client = createClient({
                url: pathToFileURL(layout.search).href,
            });
            try {
                await client.execute(
                    "DROP INDEX search_index_jobs_user_progress_idx",
                );
                await client.execute(
                    "ALTER TABLE search_index_jobs DROP COLUMN batch_id",
                );
                for (const [id, userId, status] of [
                    ["pending", "user-1", "pending"],
                    ["indexing", "user-1", "indexing"],
                    ["done", "user-1", "completed"],
                    ["other", "user-2", "pending"],
                ]) {
                    await client.execute({
                        sql: "INSERT INTO search_index_jobs (id, user_id, entity_type, entity_id, action, status) VALUES (?, ?, 'tag', ?, 'upsert', ?)",
                        args: [id, userId, id, status],
                    });
                }

                runMigrate(databasePath);
                runMigrate(databasePath);

                const jobs = await client.execute(
                    "SELECT id, batch_id FROM search_index_jobs ORDER BY id",
                );
                expect(
                    Object.fromEntries(
                        jobs.rows.map((row) => [row.id, row.batch_id]),
                    ),
                ).toEqual({
                    done: null,
                    indexing: "upgrade:user-1",
                    other: "upgrade:user-2",
                    pending: "upgrade:user-1",
                });
                const indexColumns = await client.execute(
                    "PRAGMA index_info(search_index_jobs_user_progress_idx)",
                );
                expect(indexColumns.rows.map((row) => row.name)).toEqual([
                    "user_id",
                    "status",
                    "batch_id",
                ]);
            } finally {
                client.close();
            }
        } finally {
            rmSync(tempDir, { force: true, recursive: true });
        }
    });

    it("queues one rebuild for every user whose search index is outdated", async () => {
        const tempDir = mkdtempSync(
            path.join(os.tmpdir(), "betterainote-search-version-migration-"),
        );
        const databasePath = path.join(tempDir, "preview.db");
        const client = createClient({
            url: pathToFileURL(getDatabaseLayout(databasePath).search).href,
        });
        const readJobs = async () =>
            (
                await client.execute(
                    "SELECT user_id, action, status, batch_id FROM search_index_jobs ORDER BY user_id",
                )
            ).rows.map((row) => ({ ...row }));

        try {
            runMigrate(databasePath);
            expect(await readJobs()).toEqual([]);

            for (const [id, userId, version] of [
                ["old-1", "outdated", 1],
                ["old-2", "outdated", 1],
                ["mixed-1", "partly-outdated", 1],
                ["mixed-2", "partly-outdated", SEARCH_INDEX_VERSION],
                ["new", "current", SEARCH_INDEX_VERSION],
            ]) {
                await client.execute({
                    sql: "INSERT INTO search_documents (id, user_id, entity_type, entity_id, content_hash, index_version) VALUES (?, ?, 'tag', ?, 'hash', ?)",
                    args: [id, userId, id, version],
                });
            }
            runMigrate(databasePath);
            runMigrate(databasePath);

            const jobs = await readJobs();
            expect(jobs).toEqual(
                ["outdated", "partly-outdated"].map((userId) => ({
                    user_id: userId,
                    action: "rebuild",
                    status: "pending",
                    batch_id: expect.stringMatching(/^index-version:/),
                })),
            );

            // A rebuild that failed for good has already removed the old rows.
            for (const statement of [
                "DELETE FROM search_documents",
                "UPDATE search_index_jobs SET status = 'failed', attempts = 3 WHERE user_id = 'outdated'",
                "UPDATE search_index_jobs SET status = 'completed' WHERE user_id = 'partly-outdated'",
            ]) {
                await client.execute(statement);
            }
            runMigrate(databasePath);
            expect((await readJobs()).map((job) => job.status)).toEqual([
                "pending",
                "completed",
            ]);
        } finally {
            client.close();
            rmSync(tempDir, { force: true, recursive: true });
        }
    });

    it("adds durable transcription claim columns and the finalization outbox to a legacy library shard", async () => {
        const tempDir = mkdtempSync(
            path.join(os.tmpdir(), "betterainote-claim-migration-"),
        );
        const databasePath = path.join(tempDir, "preview.db");
        const layout = getDatabaseLayout(databasePath);
        const claimColumns = [
            "claim_token",
            "claim_generation",
            "claim_expires_at",
            "claim_heartbeat_at",
            "submission_key",
            "submission_state",
        ];

        try {
            runMigrate(databasePath);
            expect(
                await readColumnNames(layout.library, "transcription_jobs"),
            ).toEqual(expect.arrayContaining(claimColumns));

            const libraryClient = createClient({
                url: pathToFileURL(layout.library).href,
            });
            try {
                await libraryClient.execute(
                    "DROP TABLE transcription_job_finalizations",
                );
                await libraryClient.execute(
                    "ALTER TABLE recordings DROP COLUMN source_import_state",
                );
                for (const column of claimColumns) {
                    await libraryClient.execute(
                        `ALTER TABLE transcription_jobs DROP COLUMN ${column}`,
                    );
                }
            } finally {
                await libraryClient.close();
            }

            runMigrate(databasePath);
            runMigrate(databasePath);

            expect(
                await readColumnNames(layout.library, "recordings"),
            ).toContain("source_import_state");
            expect(
                await readColumnNames(layout.library, "transcription_jobs"),
            ).toEqual(expect.arrayContaining(claimColumns));
            expect(
                await hasTable(
                    layout.library,
                    "transcription_job_finalizations",
                ),
            ).toBe(true);
        } finally {
            rmSync(tempDir, { force: true, recursive: true });
        }
    });

    it("adds the deletion outbox and late-write guards to legacy shards without touching their rows", async () => {
        const tempDir = mkdtempSync(
            path.join(os.tmpdir(), "betterainote-delete-migration-"),
        );
        const databasePath = path.join(tempDir, "preview.db");
        const layout = getDatabaseLayout(databasePath);
        const guarded = {
            transcripts: [
                "transcriptions",
                "transcript_segments",
                "source_artifacts",
                "source_artifact_segments",
            ],
            voiceprints: ["recording_speakers"],
            search: ["search_documents", "search_chunks"],
        } as const;
        const run = async (
            shard: keyof typeof layout,
            statements: string[],
        ) => {
            const client = createClient({
                url: pathToFileURL(layout[shard]).href,
            });
            try {
                let rows: unknown[] = [];
                for (const statement of statements) {
                    rows = (await client.execute(statement)).rows;
                }
                return rows as Record<string, unknown>[];
            } finally {
                client.close();
            }
        };
        const insertSpeaker = (id: string, recordingId: string) =>
            `INSERT INTO recording_speakers (id, user_id, recording_id, raw_label) VALUES ('${id}', 'u', '${recordingId}', 'A')`;

        try {
            runMigrate(databasePath);
            // Turn the shards back into their previous shape, with data.
            await run("library", ["DROP TABLE recording_deletions"]);
            for (const [shard, tables] of Object.entries(guarded)) {
                await run(
                    shard as keyof typeof guarded,
                    tables.map(
                        (table) =>
                            `DROP TRIGGER ${table}_deleted_recording_guard`,
                    ),
                );
            }
            await run("transcripts", ["DROP TABLE deleted_recordings"]);
            await run("voiceprints", [
                "DROP TABLE deleted_recordings",
                insertSpeaker("legacy", "rec-legacy"),
            ]);

            runMigrate(databasePath);
            runMigrate(databasePath);

            expect(await hasTable(layout.library, "recording_deletions")).toBe(
                true,
            );
            for (const [shard, tables] of Object.entries(guarded)) {
                const triggers = await run(shard as keyof typeof guarded, [
                    "SELECT tbl_name FROM sqlite_master WHERE type = 'trigger' ORDER BY tbl_name",
                ]);
                expect(triggers.map((row) => row.tbl_name)).toEqual(
                    [...tables].sort(),
                );
            }
            expect(
                await run("voiceprints", ["SELECT id FROM recording_speakers"]),
            ).toMatchObject([{ id: "legacy" }]);
            await run("voiceprints", [
                "INSERT INTO deleted_recordings (recording_id) VALUES ('rec-gone')",
                insertSpeaker("new", "rec-new"),
            ]);
            await expect(
                run("voiceprints", [insertSpeaker("late", "rec-gone")]),
            ).rejects.toThrow("recording was deleted");
        } finally {
            rmSync(tempDir, { force: true, recursive: true });
        }
    });

    it("keeps the newest transcript per recording before enforcing one transcript per recording", async () => {
        const tempDir = mkdtempSync(
            path.join(os.tmpdir(), "betterainote-transcript-unique-"),
        );
        const databasePath = path.join(tempDir, "preview.db");
        const layout = getDatabaseLayout(databasePath);

        try {
            runMigrate(databasePath);
            const client = createClient({
                url: pathToFileURL(layout.transcripts).href,
            });
            try {
                await client.execute(
                    "DROP INDEX transcriptions_recording_id_unique",
                );
                for (const [id, createdAt] of [
                    ["older", 1000],
                    ["newer", 2000],
                ] as const) {
                    await client.execute({
                        sql: "INSERT INTO transcriptions (id, recording_id, user_id, text, provider, model, created_at) VALUES (?, 'rec-dup', 'user-1', ?, 'test', 'test', ?)",
                        args: [id, `synthetic ${id}`, createdAt],
                    });
                    await client.execute({
                        sql: "INSERT INTO transcript_segments (id, user_id, recording_id, transcription_id, transcript_origin, text, content_hash, sort_seq_ms) VALUES (?, 'user-1', 'rec-dup', ?, 'local', 'synthetic', 'hash', 0)",
                        args: [`segment-${id}`, id],
                    });
                }
            } finally {
                client.close();
            }

            runMigrate(databasePath);
            runMigrate(databasePath);

            const check = createClient({
                url: pathToFileURL(layout.transcripts).href,
            });
            try {
                const rows = await check.execute(
                    "SELECT id FROM transcriptions WHERE recording_id = 'rec-dup'",
                );
                expect(rows.rows.map((row) => row.id)).toEqual(["newer"]);
                const segments = await check.execute(
                    "SELECT transcription_id FROM transcript_segments WHERE recording_id = 'rec-dup'",
                );
                expect(
                    segments.rows.map((row) => row.transcription_id),
                ).toEqual(["newer"]);
                await expect(
                    check.execute(
                        "INSERT INTO transcriptions (id, recording_id, user_id, text, provider, model) VALUES ('third', 'rec-dup', 'user-1', 'synthetic', 'test', 'test')",
                    ),
                ).rejects.toThrow();
            } finally {
                check.close();
            }
        } finally {
            rmSync(tempDir, { force: true, recursive: true });
        }
    });
});
