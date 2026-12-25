import { mkdirSync } from "node:fs";
import path from "node:path";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import {
    CREATE_DELETED_RECORDINGS_TABLE_SQL,
    createDeletedRecordingGuardSql,
    createSearchTombstoneGuardSql,
    SEARCH_RECORDING_TABLES,
    TRANSCRIPT_RECORDING_TABLES,
    VOICEPRINT_RECORDING_TABLES,
} from "./deleted-recordings";
import { getDatabaseLayout, resolveDatabaseUrl } from "./paths";
import {
    ENQUEUE_OUTDATED_SEARCH_INDEX_REBUILDS_SQL,
    RETRY_FAILED_SEARCH_INDEX_UPGRADES_SQL,
} from "./search-index-version";

// Migration boundary:
// - The shard baseline folders in `src/db/migrations/{core,library,transcripts,voiceprints,search}`
//   are the only migration source-of-truth.
// - There is no legacy unified migration chain to keep in sync anymore.
// - If schema changes, update the matching shard schema in `src/db/schema/*`
//   and the matching shard baseline here.

async function migrateDatabase(databasePath: string, migrationsFolder: string) {
    mkdirSync(path.dirname(path.resolve(databasePath)), { recursive: true });

    const client = createClient({ url: resolveDatabaseUrl(databasePath) });

    try {
        await migrate(drizzle(client), { migrationsFolder });
    } finally {
        await client.close();
    }
}

async function ensureCoreCompatibilityColumns(databasePath: string) {
    const client = createClient({ url: resolveDatabaseUrl(databasePath) });

    try {
        const usersColumns = await client.execute("PRAGMA table_info(users)");
        const hasAnonymousColumn = usersColumns.rows.some(
            (row) => row.name === "is_anonymous",
        );

        if (!hasAnonymousColumn) {
            await client.execute(
                "ALTER TABLE users ADD COLUMN is_anonymous integer DEFAULT 0 NOT NULL",
            );
        }

        const userSettingsColumns = await client.execute(
            "PRAGMA table_info(user_settings)",
        );
        const userSettingsColumnNames = new Set(
            userSettingsColumns.rows.map((row) => row.name),
        );

        if (!userSettingsColumnNames.has("display_density")) {
            await client.execute(
                "ALTER TABLE user_settings ADD COLUMN display_density text DEFAULT 'comfy' NOT NULL",
            );
        }

        if (!userSettingsColumnNames.has("default_transcription_provider")) {
            await client.execute(
                "ALTER TABLE user_settings ADD COLUMN default_transcription_provider text",
            );
        }

        if (!userSettingsColumnNames.has("transcription_engine")) {
            await client.execute(
                "ALTER TABLE user_settings ADD COLUMN transcription_engine text DEFAULT 'voscript' NOT NULL",
            );
        }

        if (!userSettingsColumnNames.has("vstream_module_specifier")) {
            await client.execute(
                "ALTER TABLE user_settings ADD COLUMN vstream_module_specifier text",
            );
        }

        const sourceConnectionColumns = await client.execute(
            "PRAGMA table_info(source_connections)",
        );
        const sourceConnectionColumnNames = new Set(
            sourceConnectionColumns.rows.map((row) => row.name),
        );

        if (!sourceConnectionColumnNames.has("sync_status")) {
            await client.execute(
                "ALTER TABLE source_connections ADD COLUMN sync_status text DEFAULT 'idle' NOT NULL",
            );
        }

        if (!sourceConnectionColumnNames.has("last_sync_error")) {
            await client.execute(
                "ALTER TABLE source_connections ADD COLUMN last_sync_error text",
            );
        }

        if (!sourceConnectionColumnNames.has("last_sync_started_at")) {
            await client.execute(
                "ALTER TABLE source_connections ADD COLUMN last_sync_started_at integer",
            );
        }

        if (!sourceConnectionColumnNames.has("last_sync_finished_at")) {
            await client.execute(
                "ALTER TABLE source_connections ADD COLUMN last_sync_finished_at integer",
            );
        }
    } finally {
        await client.close();
    }
}

async function ensureLibraryCompatibility(databasePath: string) {
    const client = createClient({ url: resolveDatabaseUrl(databasePath) });

    try {
        const recordingColumns = await client.execute(
            "PRAGMA table_info(recordings)",
        );
        if (
            !recordingColumns.rows.some(
                (row) => row.name === "source_import_state",
            )
        ) {
            await client.execute(
                "ALTER TABLE recordings ADD COLUMN source_import_state text",
            );
        }

        const jobColumns = await client.execute(
            "PRAGMA table_info(transcription_jobs)",
        );
        const jobColumnNames = new Set(jobColumns.rows.map((row) => row.name));
        const claimColumns = [
            ["claim_token", "text"],
            ["claim_generation", "integer DEFAULT 0 NOT NULL"],
            ["claim_expires_at", "integer"],
            ["claim_heartbeat_at", "integer"],
            ["submission_key", "text"],
            ["submission_state", "text"],
        ] as const;

        for (const [name, definition] of claimColumns) {
            if (!jobColumnNames.has(name)) {
                await client.execute(
                    `ALTER TABLE transcription_jobs ADD COLUMN ${name} ${definition}`,
                );
            }
        }

        await client.execute(`
            CREATE TABLE IF NOT EXISTS transcription_job_finalizations (
                job_id text PRIMARY KEY NOT NULL,
                claim_generation integer NOT NULL,
                provider text NOT NULL,
                model text NOT NULL,
                payload text NOT NULL,
                created_at integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
                FOREIGN KEY (job_id) REFERENCES transcription_jobs(id) ON UPDATE no action ON DELETE cascade
            )
        `);

        await client.execute(`
            CREATE TABLE IF NOT EXISTS recording_deletions (
                recording_id text PRIMARY KEY NOT NULL,
                user_id text NOT NULL,
                storage_path text DEFAULT '' NOT NULL,
                storage_key_hash text,
                attempts integer DEFAULT 0 NOT NULL,
                last_error text,
                next_attempt_at integer,
                created_at integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
                completed_at integer
            )
        `);
        await client.execute(
            "CREATE INDEX IF NOT EXISTS recording_deletions_next_attempt_at_idx ON recording_deletions (next_attempt_at)",
        );
        await client.execute(
            "CREATE INDEX IF NOT EXISTS recording_deletions_storage_key_hash_idx ON recording_deletions (storage_key_hash)",
        );
    } finally {
        await client.close();
    }
}

async function ensureTranscriptsCompatibility(databasePath: string) {
    const client = createClient({ url: resolveDatabaseUrl(databasePath) });

    try {
        // Older databases may hold several local transcripts for one
        // recording. Keep the newest one (and its segments) before adding the
        // uniqueness guarantee.
        await client.execute("BEGIN IMMEDIATE");
        try {
            const duplicates = `
                SELECT id FROM transcriptions AS candidate
                WHERE EXISTS (
                    SELECT 1 FROM transcriptions AS newer
                    WHERE newer.recording_id = candidate.recording_id
                      AND (
                          newer.created_at > candidate.created_at
                          OR (
                              newer.created_at = candidate.created_at
                              AND newer.rowid > candidate.rowid
                          )
                      )
                )
            `;
            await client.execute(
                `DELETE FROM transcript_segments WHERE transcription_id IN (${duplicates})`,
            );
            await client.execute(
                `DELETE FROM transcriptions WHERE id IN (${duplicates})`,
            );
            await client.execute(
                "CREATE UNIQUE INDEX IF NOT EXISTS transcriptions_recording_id_unique ON transcriptions (recording_id)",
            );
            await client.execute("COMMIT");
        } catch (error) {
            await client.execute("ROLLBACK");
            throw error;
        }

        await client.execute(CREATE_DELETED_RECORDINGS_TABLE_SQL);
        for (const table of TRANSCRIPT_RECORDING_TABLES) {
            await client.execute(createDeletedRecordingGuardSql(table));
        }
    } finally {
        await client.close();
    }
}

async function ensureVoiceprintsCompatibility(databasePath: string) {
    const client = createClient({ url: resolveDatabaseUrl(databasePath) });

    try {
        await client.execute(`
            CREATE TABLE IF NOT EXISTS speaker_profile_retry_authorizations (
                id text PRIMARY KEY NOT NULL,
                user_id text NOT NULL,
                mutation text NOT NULL,
                profile_id text NOT NULL,
                nonce text NOT NULL,
                expires_at integer NOT NULL,
                consumed_at integer,
                created_at integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL,
                updated_at integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL
            )
        `);
        await client.execute(
            "CREATE UNIQUE INDEX IF NOT EXISTS speaker_profile_retry_authorizations_nonce_unique ON speaker_profile_retry_authorizations (nonce)",
        );
        await client.execute(
            "CREATE INDEX IF NOT EXISTS speaker_profile_retry_authorizations_user_expiry_idx ON speaker_profile_retry_authorizations (user_id, expires_at)",
        );

        await client.execute(CREATE_DELETED_RECORDINGS_TABLE_SQL);
        for (const table of VOICEPRINT_RECORDING_TABLES) {
            await client.execute(createDeletedRecordingGuardSql(table));
        }
    } finally {
        await client.close();
    }
}

async function ensureSearchCompatibility(databasePath: string) {
    const client = createClient({ url: resolveDatabaseUrl(databasePath) });

    try {
        const columns = await client.execute(
            "PRAGMA table_info(search_index_jobs)",
        );
        const columnNames = new Set(columns.rows.map((row) => row.name));

        if (!columnNames.has("idempotency_key")) {
            await client.execute(
                "ALTER TABLE search_index_jobs ADD COLUMN idempotency_key text",
            );
        }

        if (!columnNames.has("batch_id")) {
            await client.execute(
                "ALTER TABLE search_index_jobs ADD COLUMN batch_id text",
            );
        }

        // Jobs still queued from an older version join one batch per user.
        await client.execute(
            "UPDATE search_index_jobs SET batch_id = 'upgrade:' || user_id WHERE batch_id IS NULL AND status IN ('pending', 'indexing')",
        );
        await client.execute(
            "CREATE INDEX IF NOT EXISTS search_index_jobs_user_progress_idx ON search_index_jobs (user_id, status, batch_id)",
        );

        await client.execute(
            "CREATE UNIQUE INDEX IF NOT EXISTS search_index_jobs_idempotency_key_unique ON search_index_jobs (idempotency_key)",
        );

        for (const table of SEARCH_RECORDING_TABLES) {
            await client.execute(createSearchTombstoneGuardSql(table));
        }

        await client.execute(RETRY_FAILED_SEARCH_INDEX_UPGRADES_SQL);
        await client.execute(ENQUEUE_OUTDATED_SEARCH_INDEX_REBUILDS_SQL);
    } finally {
        await client.close();
    }
}

const runMigrate = async () => {
    const databasePath = process.env.DATABASE_PATH;
    if (!databasePath) {
        throw new Error("DATABASE_PATH is not defined");
    }

    const layout = getDatabaseLayout(databasePath);
    const start = Date.now();

    console.log("⏳ Running BetterAINote shard migrations...");

    await migrateDatabase(layout.core, "./src/db/migrations/core");
    await ensureCoreCompatibilityColumns(layout.core);
    await migrateDatabase(layout.library, "./src/db/migrations/library");
    await ensureLibraryCompatibility(layout.library);
    await migrateDatabase(
        layout.transcripts,
        "./src/db/migrations/transcripts",
    );
    await ensureTranscriptsCompatibility(layout.transcripts);
    await migrateDatabase(
        layout.voiceprints,
        "./src/db/migrations/voiceprints",
    );
    await ensureVoiceprintsCompatibility(layout.voiceprints);
    await migrateDatabase(layout.search, "./src/db/migrations/search");
    await ensureSearchCompatibility(layout.search);

    console.log("✅ Migrations completed in", Date.now() - start, "ms");
    process.exit(0);
};

runMigrate().catch((err) => {
    console.error("❌ Migration failed");
    console.error(err);
    process.exit(1);
});
