import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { type Client, createClient } from "@libsql/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// Real SQLite shards and the real job processor; nothing is mocked.
const testDir = mkdtempSync(
    path.join(tmpdir(), "betterainote-search-details-"),
);
process.env.APP_URL = "http://127.0.0.1:3214";
process.env.BETTER_AUTH_SECRET = "0123456789abcdef".repeat(4);
process.env.DATABASE_PATH = path.join(testDir, "betterainote.db");

const SHARDS = ["library", "transcripts", "voiceprints", "search"] as const;
const START = Date.UTC(2026, 3, 22, 6);

let shards: Record<(typeof SHARDS)[number], Client>;
let searchModule: typeof import("@/server/modules/search");
let jobs: typeof import("@/server/modules/search/job-processor");
let speakers: typeof import("@/server/modules/speakers");
let speakerMap: typeof import("@/server/modules/recordings/speaker-map");
let readModel: typeof import("@/server/modules/recordings/read-model");

async function openShard(shard: (typeof SHARDS)[number]) {
    const client = createClient({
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
        if (statement.trim()) await client.execute(statement);
    }
    return client;
}

async function addRecording(input: {
    id: string;
    title: string;
    source: string;
    durationMs?: number;
    userId?: string;
}) {
    await shards.library.execute({
        sql: "INSERT INTO recordings (id, user_id, source_provider, source_recording_id, provider_device_id, filename, duration, start_time, end_time) VALUES (?, ?, ?, ?, 'device', ?, ?, ?, ?)",
        args: [
            input.id,
            input.userId ?? "user-1",
            input.source,
            input.id,
            input.title,
            input.durationMs ?? 872_000,
            START,
            START,
        ],
    });
}

async function addSegments(
    recordingId: string,
    origin: "local" | "source",
    segments: Array<[speaker: string | null, text: string]>,
    userId = "user-1",
) {
    for (const [index, [speaker, text]] of segments.entries()) {
        await shards.transcripts.execute({
            sql: "INSERT INTO transcript_segments (id, recording_id, user_id, transcript_origin, raw_speaker_label, start_ms, end_ms, sort_seq_ms, text, content_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'h')",
            args: [
                `${recordingId}-${origin}-${index}`,
                recordingId,
                userId,
                origin,
                speaker,
                index * 60_000,
                index * 60_000 + 30_000,
                index,
                text,
            ],
        });
    }
}

async function addTranscription(
    recordingId: string,
    speakerMap: Record<string, string> | null,
    payload: unknown = null,
) {
    await shards.transcripts.execute({
        sql: "INSERT INTO transcriptions (id, recording_id, user_id, text, provider, model, speaker_map, provider_payload) VALUES (?, ?, 'user-1', 'text', 'voice-transcribe', 'm', ?, ?)",
        args: [
            `${recordingId}-transcription`,
            recordingId,
            speakerMap && JSON.stringify(speakerMap),
            payload ? JSON.stringify(payload) : null,
        ],
    });
}

function find(query: string, userId = "user-1") {
    return searchModule.searchLibrary({ userId, query });
}

async function drain() {
    const result = await jobs.processPendingSearchIndexJobs({ limit: 200 });
    expect(result.failed).toBe(0);
}

describe("search result details on real SQLite", () => {
    beforeAll(async () => {
        shards = Object.fromEntries(
            await Promise.all(
                SHARDS.map(async (shard) => [shard, await openShard(shard)]),
            ),
        );
        searchModule = await import("@/server/modules/search");
        jobs = await import("@/server/modules/search/job-processor");
        speakers = await import("@/server/modules/speakers");
        speakerMap = await import("@/server/modules/recordings/speaker-map");

        readModel = await import("@/server/modules/recordings/read-model");
        await addRecording({
            id: "weekly",
            title: "产品周会",
            source: "dingtalk-a1",
        });
        await addRecording({
            id: "training",
            title: "客服培训复盘",
            source: "ticnote",
            durationMs: 0,
        });
        await addRecording({
            id: "foreign",
            title: "外部会议",
            source: "ticnote",
            userId: "user-2",
        });
        await shards.library.batch([
            "INSERT INTO recording_tags (id, user_id, name, color, icon) VALUES ('shared', 'user-1', '重点客户', 'green', 'heart'), ('unused', 'user-1', '闲置客户', 'gray', 'rocket')",
            "INSERT INTO recording_tag_assignments (id, user_id, recording_id, tag_id) VALUES ('a', 'user-1', 'weekly', 'shared'), ('b', 'user-1', 'training', 'shared')",
        ]);

        // SPEAKER_01 is linked to a profile, SPEAKER_02 only has a name.
        await addSegments("weekly", "local", [
            ["SPEAKER_01", "退款流程先对齐"],
            ["SPEAKER_02", "排期放到下周"],
            ["SPEAKER_02", "预算另外讨论"],
            ["SPEAKER_03", "没有名字的人"],
        ]);
        await addSegments("weekly", "source", [
            ["兆和", "来源逐字稿第一段"],
            ["志远", "来源逐字稿第二段"],
            ["说话人 1", "来源逐字稿第三段"],
        ]);
        await addTranscription("weekly", {
            SPEAKER_01: "志远",
            SPEAKER_02: "文丽",
        });
        // The recognized name is only in the provider payload.
        await addSegments("training", "local", [["S0", "培训材料更新"]]);
        await addTranscription("training", null, {
            speakerMap: { S0: { matchedName: "思齐" } },
            segments: [],
        });
        // One colleague without a profile, named by the source and locally.
        for (let index = 0; index < 12; index += 1) {
            const id = `daily-${index}`;
            await addRecording({ id, title: `站会 ${index}`, source: "plaud" });
            if (index === 0) {
                await addSegments(id, "local", [["S0", "站会内容"]]);
                await addTranscription(id, null, {
                    speakerMap: { S0: { matchedName: "欧阳小梅" } },
                    segments: [],
                });
            } else {
                await addSegments(id, "source", [["欧阳小梅", "站会内容"]]);
            }
        }
        await addRecording({
            id: "one-on-one",
            title: "欧阳小梅一对一沟通",
            source: "plaud",
        });
        await addSegments(
            "foreign",
            "source",
            [["文丽", "别人的录音"]],
            "user-2",
        );
        await shards.voiceprints.batch([
            "INSERT INTO speaker_profiles (id, user_id, display_name) VALUES ('zhiyuan', 'user-1', '志远'), ('silent', 'user-1', '志明')",
            "INSERT INTO recording_speakers (id, user_id, recording_id, raw_label, matched_profile_id, segment_count) VALUES ('r1', 'user-1', 'weekly', 'SPEAKER_01', 'zhiyuan', 1), ('r2', 'user-1', 'weekly', 'SPEAKER_02', NULL, 2), ('r3', 'user-1', 'gone', 'S', 'zhiyuan', 9)",
        ]);

        // An index from before the change; its rebuild is queued by migrate.
        await shards.search.batch([
            "INSERT INTO search_documents (rowid, id, user_id, entity_type, entity_id, recording_id, title, content_hash, index_version) VALUES (900, 'old', 'user-1', 'recording', 'weekly', 'weekly', '产品周会', 'h', 1)",
            "INSERT INTO search_chunks (rowid, document_rowid, user_id, entity_type, entity_id, recording_id, chunk_index, body, body_hash) VALUES (900, 900, 'user-1', 'recording', 'weekly', 'weekly', 0, '产品周会', 'h')",
            "INSERT INTO search_content_fts (rowid, title, body, entity_type, entity_id, recording_id) VALUES (900, '产品周会', '产品周会 产品 品周 周会', 'recording', 'weekly', 'weekly')",
        ]);
        const { ENQUEUE_OUTDATED_SEARCH_INDEX_REBUILDS_SQL } = await import(
            "@/db/search-index-version"
        );
        await shards.search.execute(ENQUEUE_OUTDATED_SEARCH_INDEX_REBUILDS_SQL);
        const { enqueueSearchIndexJob } = await import(
            "@/server/modules/search/indexer"
        );
        await enqueueSearchIndexJob({
            userId: "user-2",
            entityType: "recording",
            entityId: "foreign",
        });
        await drain();
    });

    afterAll(() => {
        for (const client of Object.values(shards)) client.close();
        rmSync(testDir, { force: true, recursive: true });
    });

    it("leaves no outdated rows after the queued rebuild", async () => {
        const outdated = await shards.search.execute(
            "SELECT count(*) AS total FROM search_documents WHERE index_version < 2",
        );
        expect(Number(outdated.rows[0].total)).toBe(0);
    });

    it("returns the time and length of a recording", async () => {
        expect(await find("产品周会")).toMatchObject([
            {
                entityType: "recording",
                source: "dingtalk-a1",
                recording: {
                    title: "产品周会",
                    durationMs: 872_000,
                    startTime: new Date(START).toISOString(),
                },
            },
        ]);
    });

    it("names the speaker the transcript shows", async () => {
        const speakerOf = async (query: string) =>
            (await find(query)).map((result) => result.speaker);
        expect(await speakerOf("退款流程")).toEqual(["志远"]);
        expect(await speakerOf("培训材料")).toEqual(["思齐"]);
        expect(await speakerOf("第一段")).toEqual(["兆和"]);
        expect(await speakerOf("没有名字的人")).toEqual(["SPEAKER_03"]);
    });

    it("counts the recordings and sources of a tag and returns its icon", async () => {
        const tags = await find("客户");
        expect(
            Object.fromEntries(
                tags.map((tag) => [
                    tag.entityId,
                    [
                        tag.recordingCount,
                        tag.sourceCount,
                        tag.tagColor,
                        tag.tagIcon,
                    ],
                ]),
            ),
        ).toEqual({
            shared: [2, 2, "green", "heart"],
            unused: [0, 0, "purple", "tag"],
        });
    });

    it("counts only existing recordings for a speaker profile", async () => {
        expect(await find("志远")).toMatchObject([
            {
                entityId: "zhiyuan",
                recordingId: null,
                recordingCount: 1,
                segmentCount: 1,
            },
        ]);
        expect(await find("志明")).toMatchObject([
            { entityId: "silent", recordingCount: 0, segmentCount: 0 },
        ]);
    });

    it("finds transcript names without a profile, bound to their recording", async () => {
        expect(await find("文丽")).toMatchObject([
            {
                entityType: "speaker",
                recordingId: "weekly",
                recording: { title: "产品周会" },
                segmentCount: 2,
                title: "文丽",
            },
        ]);
        expect(await find("兆和")).toMatchObject([
            { recordingId: "weekly", segmentCount: 1 },
        ]);
        expect(await find("思齐")).toMatchObject([{ recordingId: "training" }]);
        // Other users keep their own names.
        expect(await find("文丽", "user-2")).toMatchObject([
            { recordingId: "foreign" },
        ]);
    });

    it.each([
        "SPEAKER_03",
        "说话人",
    ])("does not offer the placeholder %s as a speaker", async (query) => {
        const results = await find(query);
        expect(
            results.filter((result) => result.entityType === "speaker"),
        ).toEqual([]);
    });

    it("offers a name heard in many recordings once, as a list filter", async () => {
        const results = await searchModule.searchLibrary({
            userId: "user-1",
            query: "欧阳小梅",
            limit: 8,
        });
        expect(results).toHaveLength(2);
        expect(results).toEqual(
            expect.arrayContaining([
                expect.objectContaining({ entityId: "one-on-one" }),
                expect.objectContaining({
                    entityType: "speaker",
                    recordingId: null,
                    recordingCount: 12,
                    segmentCount: 12,
                    speaker: "欧阳小梅",
                }),
            ]),
        );

        const filtered = await readModel.queryRecordingsForUser("user-1", {
            includeTranscript: false,
            speaker: "欧阳小梅",
        });
        expect(filtered.pagination.total).toBe(12);

        // Its newest recording is being deleted; the name stays findable.
        const entries = await shards.search.execute(
            "SELECT recording_id FROM search_documents WHERE title = '欧阳小梅' ORDER BY sort_seq_ms DESC, rowid DESC LIMIT 1",
        );
        await shards.library.execute({
            sql: "INSERT INTO recording_deletions (recording_id, user_id) VALUES (?, 'user-1')",
            args: [entries.rows[0].recording_id],
        });
        expect(
            (await find("欧阳小梅")).filter(
                (result) => result.entityType === "speaker",
            ),
        ).toHaveLength(1);
    });

    it("follows a renamed transcript speaker", async () => {
        await speakerMap.updateRecordingSpeakerMap("user-1", "weekly", {
            SPEAKER_01: "志远",
            SPEAKER_02: "若琳",
        });
        await drain();
        expect(await find("文丽")).toEqual([]);
        expect(await find("若琳")).toMatchObject([{ recordingId: "weekly" }]);
    });

    it("finds the name the transcript shows even if the label is linked to another", async () => {
        await speakerMap.updateRecordingSpeakerMap("user-1", "weekly", {
            SPEAKER_01: "志强",
            SPEAKER_02: "若琳",
        });
        await drain();
        expect(await find("志强")).toMatchObject([{ recordingId: "weekly" }]);
        await speakerMap.updateRecordingSpeakerMap("user-1", "weekly", {
            SPEAKER_01: "志远",
            SPEAKER_02: "若琳",
        });
        await drain();
    });

    it("binds the name to its recording once the profile is deleted", async () => {
        await speakers.deleteSpeakerProfileForUser("user-1", "zhiyuan");
        await drain();
        expect(await find("志远")).toMatchObject([
            { recordingId: "weekly", segmentCount: 1 },
        ]);
    });
});
