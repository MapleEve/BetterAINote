import { and, asc, eq, lte, type SQL, sql } from "drizzle-orm";
import { db } from "@/db";
import { searchIndexJobs } from "@/db/schema/search";
import type { SearchEntityType } from "./search-repository";

export type SearchRowsQueryInput = {
    userId: string;
    matchQuery: string;
    /** Text the matched chunk has to contain as written. */
    phrases?: string[];
    entityTypes: SearchEntityType[];
    limit: number;
    excludedRecordingIds?: string[];
};

export function buildSearchRowsQuery(input: SearchRowsQueryInput) {
    const excludedIds = (input.excludedRecordingIds ?? []).map(
        (recordingId) => sql`${recordingId}`,
    );
    const excludeRecordings = (recordingId: SQL) =>
        excludedIds.length > 0
            ? sql`AND coalesce(${recordingId}, '') NOT IN (${sql.join(excludedIds, sql`, `)})`
            : sql``;
    const phraseSql = (input.phrases ?? []).map(
        (phrase) => sql`AND instr(c.body, ${phrase}) > 0`,
    );
    const entityTypeSql = input.entityTypes.map(
        (entityType) => sql`${entityType}`,
    );

    return sql`
        SELECT
            d.rowid AS documentRowid,
            c.rowid AS chunkRowid,
            d.entity_type AS entityType,
            d.entity_id AS entityId,
            d.recording_id AS recordingId,
            d.title AS title,
            c.body AS body,
            f.speaker AS speaker,
            f.tags AS tags,
            d.source_provider AS source,
            c.start_ms AS startMs,
            c.end_ms AS endMs,
            c.sort_seq_ms AS sortSeqMs,
            bm25(search_content_fts) AS rank
        FROM search_content_fts f
        JOIN search_chunks c ON c.rowid = f.rowid
        JOIN search_documents d ON d.rowid = c.document_rowid
        WHERE d.user_id = ${input.userId}
            AND d.deleted_at IS NULL
            AND d.entity_type IN (${sql.join(entityTypeSql, sql`, `)})
            ${excludeRecordings(sql`d.recording_id`)}
            -- A name bound to several recordings counts as one result.
            AND NOT (
                d.entity_type = 'speaker'
                AND d.recording_id IS NOT NULL
                AND EXISTS (
                    SELECT 1
                    FROM search_documents newer
                    WHERE newer.user_id = d.user_id
                        AND newer.entity_type = 'speaker'
                        AND newer.recording_id IS NOT NULL
                        AND newer.title = d.title
                        ${excludeRecordings(sql`newer.recording_id`)}
                        AND (newer.sort_seq_ms, newer.rowid) > (d.sort_seq_ms, d.rowid)
                )
            )
            AND search_content_fts MATCH ${input.matchQuery}
            ${sql.join(phraseSql, sql` `)}
        ORDER BY rank ASC, d.sort_seq_ms DESC, c.chunk_index ASC
        LIMIT ${input.limit}
    `;
}

/**
 * Batch for a newly queued job: the user's active batch, or a new one when
 * nothing is active. Evaluated inside the INSERT so concurrent writers agree.
 */
export function buildSearchIndexJobBatchId(userId: string, newBatchId: string) {
    return sql<string>`coalesce(
        (
            SELECT active.batch_id
            FROM search_index_jobs active
            WHERE active.user_id = ${userId}
                AND active.status IN ('pending', 'indexing')
                AND active.batch_id IS NOT NULL
            LIMIT 1
        ),
        ${newBatchId}
    )`;
}

/**
 * Counts one user's active jobs plus the finished jobs of the same batch, in
 * one statement so a job finishing mid-read is never counted twice.
 */
export function buildSearchIndexingProgressQuery(userId: string) {
    return sql`
        SELECT
            (
                SELECT count(*) FROM search_index_jobs
                WHERE user_id = ${userId} AND status = 'pending'
            ) AS pendingJobs,
            (
                SELECT count(*) FROM search_index_jobs
                WHERE user_id = ${userId} AND status = 'indexing'
            ) AS indexingJobs,
            (
                SELECT count(*) FROM search_index_jobs
                WHERE user_id = ${userId}
                    AND status IN ('completed', 'failed')
                    AND batch_id IN (
                        SELECT batch_id FROM search_index_jobs
                        WHERE user_id = ${userId}
                            AND status IN ('pending', 'indexing')
                    )
            ) AS finishedJobs
    `;
}

export function buildPendingSearchIndexJobsQuery(input: {
    limit: number;
    now: Date;
}) {
    return db
        .select({
            id: searchIndexJobs.id,
            userId: searchIndexJobs.userId,
            entityType: searchIndexJobs.entityType,
            entityId: searchIndexJobs.entityId,
            action: searchIndexJobs.action,
            attempts: searchIndexJobs.attempts,
        })
        .from(searchIndexJobs)
        .where(
            and(
                eq(searchIndexJobs.status, "pending"),
                lte(searchIndexJobs.scheduledAt, input.now),
            ),
        )
        .orderBy(asc(searchIndexJobs.scheduledAt))
        .limit(input.limit);
}

/** Returns the jobs a stopped worker left behind to the queue. */
export function buildResumeSearchIndexJobsQuery(input: {
    startedBefore: Date;
    now: Date;
}) {
    return db
        .update(searchIndexJobs)
        .set({
            status: "pending",
            scheduledAt: input.now,
            updatedAt: input.now,
        })
        .where(
            and(
                eq(searchIndexJobs.status, "indexing"),
                lte(searchIndexJobs.startedAt, input.startedBefore),
            ),
        );
}

/** Returns interrupted jobs to the queue, or fails them once out of attempts. */
export function buildRecoverStaleSearchIndexJobsQuery(input: {
    startedBefore: Date;
    maxAttempts: number;
    now: Date;
}) {
    return db
        .update(searchIndexJobs)
        .set({
            attempts: sql`${searchIndexJobs.attempts} + 1`,
            status: sql`CASE WHEN ${searchIndexJobs.attempts} + 1 >= ${input.maxAttempts} THEN 'failed' ELSE 'pending' END`,
            lastError: "Search indexing was interrupted",
            scheduledAt: input.now,
            updatedAt: input.now,
        })
        .where(
            and(
                eq(searchIndexJobs.status, "indexing"),
                lte(searchIndexJobs.startedAt, input.startedBefore),
            ),
        );
}
