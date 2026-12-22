// A deleted recording leaves a marker in every shard that stored its content.
// The marker is committed together with the shard purge, and these triggers
// reject any later insert for it, so a stalled transcription or sync worker
// cannot write the content back no matter how late it resumes.

const RECORDING_DELETED_MESSAGE = "recording was deleted";

export const CREATE_DELETED_RECORDINGS_TABLE_SQL = `
    CREATE TABLE IF NOT EXISTS deleted_recordings (
        recording_id text PRIMARY KEY NOT NULL,
        deleted_at integer DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer)) NOT NULL
    )
`;

export function createDeletedRecordingGuardSql(table: string) {
    return `
        CREATE TRIGGER IF NOT EXISTS ${table}_deleted_recording_guard
        BEFORE INSERT ON ${table}
        WHEN EXISTS (SELECT 1 FROM deleted_recordings WHERE recording_id = NEW.recording_id)
        BEGIN SELECT RAISE(ABORT, '${RECORDING_DELETED_MESSAGE}'); END
    `;
}

/** The search shard already keeps tombstones, so its guards read those. */
export function createSearchTombstoneGuardSql(table: string) {
    return `
        CREATE TRIGGER IF NOT EXISTS ${table}_deleted_recording_guard
        BEFORE INSERT ON ${table}
        WHEN EXISTS (
            SELECT 1 FROM search_tombstones
            WHERE user_id = NEW.user_id AND entity_type = 'recording' AND entity_id = NEW.recording_id
        )
        BEGIN SELECT RAISE(ABORT, '${RECORDING_DELETED_MESSAGE}'); END
    `;
}

export const TRANSCRIPT_RECORDING_TABLES = [
    "transcriptions",
    "transcript_segments",
    "source_artifacts",
    "source_artifact_segments",
] as const;
export const VOICEPRINT_RECORDING_TABLES = ["recording_speakers"] as const;
export const SEARCH_RECORDING_TABLES = [
    "search_documents",
    "search_chunks",
] as const;

export function isDeletedRecordingWriteError(error: unknown): boolean {
    let current: unknown = error;
    for (let depth = 0; depth < 5 && current instanceof Error; depth += 1) {
        if (current.message.includes(RECORDING_DELETED_MESSAGE)) {
            return true;
        }
        current = current.cause;
    }
    return false;
}
