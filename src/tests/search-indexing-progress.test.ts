import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { type Client, createClient, type InValue } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// Real SQLite shards; no database mocks.
const testDir = mkdtempSync(
    path.join(tmpdir(), "betterainote-search-progress-"),
);
process.env.APP_URL = "http://127.0.0.1:3214";
process.env.BETTER_AUTH_SECRET = "0123456789abcdef".repeat(4);
process.env.DATABASE_PATH = path.join(testDir, "betterainote.db");

let client: Client;
let indexer: typeof import("@/server/modules/search/indexer");
let processor: typeof import("@/server/modules/search/job-processor");
let queries: typeof import("@/server/modules/search/queries");

async function applyBaseline(shard: "library" | "voiceprints" | "search") {
    const shardClient = createClient({
        url: pathToFileURL(path.join(testDir, `betterainote-${shard}.db`)).href,
    });
    const baseline = readFileSync(
        path.join(
            process.cwd(),
            `src/db/migrations/${shard}/0000_${shard}_baseline.sql`,
        ),
        "utf8",
    );
    for (const statement of baseline.split("--> statement-breakpoint")) {
        if (statement.trim()) await shardClient.execute(statement);
    }
    return shardClient;
}

function queueJob(
    userId: string,
    entityId: string,
    entityType: "tag" | "transcript" = "tag",
) {
    return indexer.enqueueSearchIndexJob({ userId, entityType, entityId });
}

function progress(userId: string) {
    return indexer.getSearchIndexingProgress({ userId });
}

async function batchIds(userId: string) {
    const result = await client.execute({
        sql: "SELECT DISTINCT batch_id FROM search_index_jobs WHERE user_id = ?",
        args: [userId],
    });
    return result.rows.map((row) => row.batch_id);
}

async function explain(statement: { sql: string; params: unknown[] }) {
    const result = await client.execute({
        sql: `EXPLAIN QUERY PLAN ${statement.sql}`,
        args: statement.params as InValue[],
    });
    return result.rows.map((row) => String(row.detail));
}

describe("search indexing progress on real SQLite", () => {
    beforeAll(async () => {
        (await applyBaseline("library")).close();
        (await applyBaseline("voiceprints")).close();
        client = await applyBaseline("search");
        indexer = await import("@/server/modules/search/indexer");
        processor = await import("@/server/modules/search/job-processor");
        queries = await import("@/server/modules/search/queries");
    });

    beforeEach(async () => {
        await client.execute("DELETE FROM search_index_jobs");
    });

    afterAll(() => {
        client.close();
        rmSync(testDir, { force: true, recursive: true });
    });

    it("counts a batch from zero to its total and then ends it", async () => {
        await Promise.all(
            ["a", "b", "c"].map((entityId) => queueJob("user-1", entityId)),
        );
        await queueJob("user-2", "other");
        // Keep the other user's job out of this run.
        await client.execute({
            sql: "UPDATE search_index_jobs SET scheduled_at = ? WHERE user_id = 'user-2'",
            args: [Date.now() + 60 * 60 * 1000],
        });

        expect(await batchIds("user-1")).toHaveLength(1);
        expect(await batchIds("user-2")).not.toEqual(await batchIds("user-1"));

        const completed: number[] = [];
        for (let step = 0; step < 4; step += 1) {
            const current = await progress("user-1");
            if (!current.active) break;
            expect(current.totalJobs).toBe(3);
            completed.push(current.completedJobs);
            await processor.processPendingSearchIndexJobs({ limit: 1 });
        }
        expect(completed).toEqual([0, 1, 2]);
        expect(await progress("user-1")).toEqual({
            active: false,
            pendingJobs: 0,
            indexingJobs: 0,
            completedJobs: 0,
            totalJobs: 0,
        });
        expect(await progress("user-2")).toMatchObject({
            active: true,
            completedJobs: 0,
            totalJobs: 1,
        });

        // The next change starts over instead of counting finished batches.
        await queueJob("user-1", "d");
        expect(await progress("user-1")).toMatchObject({
            active: true,
            completedJobs: 0,
            totalJobs: 1,
        });
        expect(await batchIds("user-1")).toHaveLength(2);
    });

    it("stops indexing once a job runs out of attempts", async () => {
        await queueJob("user-1", "ok");
        // The transcripts shard has no tables here, so this rebuild really fails.
        await queueJob("user-1", "broken", "transcript");

        await processor.processPendingSearchIndexJobs({ maxAttempts: 2 });
        expect(await progress("user-1")).toMatchObject({
            active: true,
            completedJobs: 1,
            totalJobs: 2,
        });

        await processor.processPendingSearchIndexJobs({ maxAttempts: 2 });
        const { rows } = await client.execute(
            "SELECT status, attempts FROM search_index_jobs WHERE entity_id = 'broken'",
        );
        expect(rows[0]).toMatchObject({ status: "failed", attempts: 2 });
        expect((await progress("user-1")).active).toBe(false);
    });

    it("recovers jobs a dead worker left indexing, but not running ones", async () => {
        await queueJob("user-1", "retry");
        await queueJob("user-1", "exhausted");
        await queueJob("user-1", "running");
        const now = Date.now();
        await client.execute({
            sql: "UPDATE search_index_jobs SET status = 'indexing', started_at = ?, attempts = CASE entity_id WHEN 'exhausted' THEN 2 ELSE 0 END",
            args: [now - 16 * 60 * 1000],
        });
        await client.execute({
            sql: "UPDATE search_index_jobs SET started_at = ? WHERE entity_id = 'running'",
            args: [now - 60 * 1000],
        });

        await processor.processPendingSearchIndexJobs();

        const { rows } = await client.execute(
            "SELECT entity_id, status, attempts FROM search_index_jobs ORDER BY entity_id",
        );
        expect(rows.map((row) => ({ ...row }))).toMatchObject([
            { entity_id: "exhausted", status: "failed", attempts: 3 },
            { entity_id: "retry", status: "completed", attempts: 1 },
            { entity_id: "running", status: "indexing", attempts: 0 },
        ]);
        expect(await progress("user-1")).toMatchObject({
            active: true,
            completedJobs: 2,
            totalJobs: 3,
        });
    });

    it("uses indexes for every job query", async () => {
        const db = drizzle(client);
        const render = (query: Parameters<typeof db.run>[0]) =>
            // biome-ignore lint/suspicious/noExplicitAny: dialect is internal to drizzle
            (db as any).dialect.sqlToQuery(query);
        const now = new Date();
        const jobTable = /search_index_jobs|active/;

        const progressPlan = (
            await explain(
                render(queries.buildSearchIndexingProgressQuery("user-1")),
            )
        ).filter((detail) => jobTable.test(detail));
        expect(progressPlan).toHaveLength(4);
        for (const detail of progressPlan) {
            expect(detail).toContain(
                "USING COVERING INDEX search_index_jobs_user_progress_idx (user_id=? AND status=?",
            );
        }
        // Finished jobs are looked up per batch, not across the user's history.
        expect(
            progressPlan.filter((detail) => detail.includes("batch_id=?")),
        ).toHaveLength(1);

        expect(
            (
                await explain(
                    queries
                        .buildPendingSearchIndexJobsQuery({ limit: 50, now })
                        .toSQL(),
                )
            ).join("\n"),
        ).toBe(
            "SEARCH search_index_jobs USING INDEX search_index_jobs_pending_idx (status=? AND scheduled_at<?)",
        );
        expect(
            (
                await explain(
                    queries
                        .buildRecoverStaleSearchIndexJobsQuery({
                            startedBefore: now,
                            maxAttempts: 3,
                            now,
                        })
                        .toSQL(),
                )
            ).join("\n"),
        ).toContain(
            "SEARCH search_index_jobs USING INDEX search_index_jobs_pending_idx (status=?)",
        );
        const batchQuery = render(
            queries.buildSearchIndexJobBatchId("user-1", "new"),
        );
        expect(
            (
                await explain({
                    ...batchQuery,
                    sql: `SELECT ${batchQuery.sql}`,
                })
            ).join("\n"),
        ).toContain(
            "SEARCH active USING COVERING INDEX search_index_jobs_user_progress_idx (user_id=? AND status=? AND batch_id>?)",
        );
    });
});
