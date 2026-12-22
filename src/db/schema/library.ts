import {
    index,
    integer,
    sqliteTable,
    text,
    unique,
} from "drizzle-orm/sqlite-core";
import { nanoid } from "nanoid";
import { bool, jsonText, timestampMs } from "./common";

export const sourceDevices = sqliteTable(
    "source_devices",
    {
        id: text("id")
            .primaryKey()
            .$defaultFn(() => nanoid()),
        userId: text("user_id").notNull(),
        provider: text("provider").notNull(),
        providerDeviceId: text("provider_device_id").notNull(),
        name: text("name").notNull(),
        model: text("model").notNull(),
        versionNumber: integer("version_number"),
        createdAt: timestampMs("created_at").notNull().defaultNow(),
        updatedAt: timestampMs("updated_at").notNull().defaultNow(),
    },
    (table) => ({
        userDeviceUnique: unique().on(
            table.userId,
            table.provider,
            table.providerDeviceId,
        ),
        userIdIdx: index("source_devices_user_id_idx").on(table.userId),
    }),
);

export const recordings = sqliteTable(
    "recordings",
    {
        id: text("id")
            .primaryKey()
            .$defaultFn(() => nanoid()),
        userId: text("user_id").notNull(),
        sourceProvider: text("source_provider").notNull(),
        sourceRecordingId: text("source_recording_id").notNull(),
        sourceVersion: text("source_version"),
        sourceMetadata: jsonText<Record<string, unknown>>("source_metadata"),
        providerDeviceId: text("provider_device_id").notNull(),
        filename: text("filename").notNull(),
        duration: integer("duration").notNull(),
        startTime: timestampMs("start_time").notNull(),
        endTime: timestampMs("end_time").notNull(),
        filesize: integer("filesize").notNull().default(0),
        fileMd5: text("file_md5").notNull().default(""),
        storageType: text("storage_type").notNull().default("local"),
        storagePath: text("storage_path").notNull().default(""),
        downloadedAt: timestampMs("downloaded_at"),
        upstreamTrashed: bool("upstream_trashed").notNull().default(false),
        upstreamDeleted: bool("upstream_deleted").notNull().default(false),
        /**
         * How far the last import got, see `sync/import-state.ts`. Null for
         * recordings imported before this was tracked.
         */
        sourceImportState: text("source_import_state"),
        createdAt: timestampMs("created_at").notNull().defaultNow(),
        updatedAt: timestampMs("updated_at").notNull().defaultNow(),
    },
    (table) => ({
        userSourceRecordingUnique: unique().on(
            table.userId,
            table.sourceProvider,
            table.sourceRecordingId,
        ),
        userIdIdx: index("recordings_user_id_idx").on(table.userId),
        sourceIdx: index(
            "recordings_source_provider_source_recording_id_idx",
        ).on(table.sourceProvider, table.sourceRecordingId),
        userStartTimeIdx: index("recordings_user_id_start_time_idx").on(
            table.userId,
            table.startTime,
        ),
    }),
);

export const recordingTags = sqliteTable(
    "recording_tags",
    {
        id: text("id")
            .primaryKey()
            .$defaultFn(() => nanoid()),
        userId: text("user_id").notNull(),
        name: text("name").notNull(),
        color: text("color").notNull().default("gray"),
        icon: text("icon").notNull().default("tag"),
        createdAt: timestampMs("created_at").notNull().defaultNow(),
        updatedAt: timestampMs("updated_at").notNull().defaultNow(),
    },
    (table) => ({
        userNameUnique: unique().on(table.userId, table.name),
        userIdIdx: index("recording_tags_user_id_idx").on(table.userId),
    }),
);

export const recordingTagAssignments = sqliteTable(
    "recording_tag_assignments",
    {
        id: text("id")
            .primaryKey()
            .$defaultFn(() => nanoid()),
        userId: text("user_id").notNull(),
        recordingId: text("recording_id")
            .notNull()
            .references(() => recordings.id, { onDelete: "cascade" }),
        tagId: text("tag_id")
            .notNull()
            .references(() => recordingTags.id, { onDelete: "cascade" }),
        createdAt: timestampMs("created_at").notNull().defaultNow(),
    },
    (table) => ({
        userRecordingTagUnique: unique().on(
            table.userId,
            table.recordingId,
            table.tagId,
        ),
        userRecordingIdx: index("recording_tag_assignments_recording_idx").on(
            table.userId,
            table.recordingId,
        ),
        userTagIdx: index("recording_tag_assignments_tag_idx").on(
            table.userId,
            table.tagId,
        ),
    }),
);

export const transcriptionJobs = sqliteTable(
    "transcription_jobs",
    {
        id: text("id")
            .primaryKey()
            .$defaultFn(() => nanoid()),
        userId: text("user_id").notNull(),
        recordingId: text("recording_id")
            .notNull()
            .unique()
            .references(() => recordings.id, { onDelete: "cascade" }),
        status: text("status").notNull().default("pending"),
        force: bool("force").notNull().default(false),
        provider: text("provider"),
        model: text("model"),
        providerJobId: text("provider_job_id"),
        remoteStatus: text("remote_status"),
        attempts: integer("attempts").notNull().default(0),
        compressionWarning: text("compression_warning"),
        lastError: text("last_error"),
        requestedAt: timestampMs("requested_at").notNull().defaultNow(),
        startedAt: timestampMs("started_at"),
        submittedAt: timestampMs("submitted_at"),
        lastPolledAt: timestampMs("last_polled_at"),
        completedAt: timestampMs("completed_at"),
        nextPollAt: timestampMs("next_poll_at"),
        // Worker-internal claim and submission bookkeeping; never serialized.
        claimToken: text("claim_token"),
        claimGeneration: integer("claim_generation").notNull().default(0),
        claimExpiresAt: timestampMs("claim_expires_at"),
        claimHeartbeatAt: timestampMs("claim_heartbeat_at"),
        submissionKey: text("submission_key"),
        submissionState: text("submission_state"),
        createdAt: timestampMs("created_at").notNull().defaultNow(),
        updatedAt: timestampMs("updated_at").notNull().defaultNow(),
    },
    (table) => ({
        userIdIdx: index("transcription_jobs_user_id_idx").on(table.userId),
        statusIdx: index("transcription_jobs_status_idx").on(table.status),
        requestedAtIdx: index("transcription_jobs_requested_at_idx").on(
            table.requestedAt,
        ),
    }),
);

// Successful provider results wait here until every shard write has been
// applied, so a crashed or fenced worker can replay them without the provider.
export const transcriptionJobFinalizations = sqliteTable(
    "transcription_job_finalizations",
    {
        jobId: text("job_id")
            .primaryKey()
            .references(() => transcriptionJobs.id, { onDelete: "cascade" }),
        claimGeneration: integer("claim_generation").notNull(),
        provider: text("provider").notNull(),
        model: text("model").notNull(),
        payload: jsonText<unknown>("payload").notNull(),
        createdAt: timestampMs("created_at").notNull().defaultNow(),
    },
);

// Outbox for deleting a recording's local copy: the row is written in the same
// transaction that removes the recording, and stays due until every shard and
// the audio file are cleaned up.
export const recordingDeletions = sqliteTable(
    "recording_deletions",
    {
        recordingId: text("recording_id").primaryKey(),
        userId: text("user_id").notNull(),
        /** Cleared once the final sweep is done: it contains the title. */
        storagePath: text("storage_path").notNull().default(""),
        /** Kept forever so a later import never reuses the deleted path. */
        storageKeyHash: text("storage_key_hash"),
        attempts: integer("attempts").notNull().default(0),
        lastError: text("last_error"),
        nextAttemptAt: timestampMs("next_attempt_at"),
        createdAt: timestampMs("created_at").notNull().defaultNow(),
        completedAt: timestampMs("completed_at"),
    },
    (table) => ({
        nextAttemptAtIdx: index("recording_deletions_next_attempt_at_idx").on(
            table.nextAttemptAt,
        ),
        storageKeyHashIdx: index("recording_deletions_storage_key_hash_idx").on(
            table.storageKeyHash,
        ),
    }),
);

export const librarySchema = {
    sourceDevices,
    recordings,
    recordingTags,
    recordingTagAssignments,
    transcriptionJobs,
    transcriptionJobFinalizations,
    recordingDeletions,
};
