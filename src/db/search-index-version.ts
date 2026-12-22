/**
 * Raise this when stored index rows have to be written again, for example
 * after a tokenizer change. The next migration run then queues one rebuild for
 * every user whose index is older.
 *
 * 2: the long vowel mark belongs to Japanese words; names without a speaker
 *    profile are searchable.
 */
export const SEARCH_INDEX_VERSION = 2;

/**
 * A rebuild clears the old rows first, so a failed one leaves an incomplete
 * index without any outdated row. Give it another chance on every start.
 */
export const RETRY_FAILED_SEARCH_INDEX_UPGRADES_SQL = `
    UPDATE search_index_jobs
    SET status = 'pending', attempts = 0
    WHERE status = 'failed' AND action = 'rebuild' AND id LIKE 'index-version:%'
`;

export const ENQUEUE_OUTDATED_SEARCH_INDEX_REBUILDS_SQL = `
    INSERT INTO search_index_jobs (id, user_id, entity_type, entity_id, batch_id, action)
    SELECT
        'index-version:' || lower(hex(randomblob(12))),
        outdated.user_id,
        'recording',
        outdated.user_id,
        coalesce(
            (
                SELECT active.batch_id
                FROM search_index_jobs active
                WHERE active.user_id = outdated.user_id
                    AND active.status IN ('pending', 'indexing')
                    AND active.batch_id IS NOT NULL
                LIMIT 1
            ),
            'index-version:' || lower(hex(randomblob(12)))
        ),
        'rebuild'
    FROM (
        SELECT DISTINCT user_id
        FROM search_documents
        WHERE index_version < ${SEARCH_INDEX_VERSION}
    ) outdated
    WHERE NOT EXISTS (
        SELECT 1
        FROM search_index_jobs queued
        WHERE queued.user_id = outdated.user_id
            AND queued.action = 'rebuild'
            AND queued.status = 'pending'
    )
`;
