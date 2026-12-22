import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { type Client, createClient } from "@libsql/client";
import {
    afterAll,
    afterEach,
    beforeAll,
    describe,
    expect,
    it,
    vi,
} from "vitest";

vi.mock("@/lib/auth", () => ({
    auth: {
        api: { getSession: async () => ({ user: { id: "user-1" } }) },
    },
}));

// Real SQLite shards; only the session is mocked.
const testDir = mkdtempSync(
    path.join(tmpdir(), "betterainote-search-library-"),
);
process.env.APP_URL = "http://127.0.0.1:3214";
process.env.BETTER_AUTH_SECRET = "0123456789abcdef".repeat(4);
process.env.DATABASE_PATH = path.join(testDir, "betterainote.db");

const RECORDINGS = {
    training: "客服培训复盘 — 含周会跟进",
    scattered: "客服接待与新人培训",
    pieces: "客服，服培，培训",
    mixed: "总结第3季度OKR复盘",
    japanese: "定例ミーティング議事録",
    vowelMark: "新サーバー移行計画",
    korean: "주간회의 정리",
    numeric: "2026 Q2 roadmap",
    loneCharacter: "会 agenda",
    symbols: 'C++ "评审会议" (draft) AND 结论*',
};

let library: Client;
let transcripts: Client;
let voiceprints: Client;
let search: Client;
let searchModule: typeof import("@/server/modules/search");
let writer: typeof import("@/server/modules/search/index-writer");
let route: typeof import("@/app/api/search/route");

function openShard(shard: string) {
    return createClient({
        url: pathToFileURL(path.join(testDir, `betterainote-${shard}.db`)).href,
    });
}

async function applyBaseline(
    shard: "library" | "transcripts" | "voiceprints" | "search",
) {
    const client = openShard(shard);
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

async function find(query: string, userId = "user-1") {
    const results = await searchModule.searchLibrary({ userId, query });
    return results.map((result) => result.entityId).sort();
}

function requestSearch(query: string) {
    return route.GET(
        new Request(
            `http://localhost/api/search?q=${encodeURIComponent(query)}`,
        ),
    );
}

describe("library search on real SQLite", () => {
    beforeAll(async () => {
        library = await applyBaseline("library");
        transcripts = await applyBaseline("transcripts");
        voiceprints = await applyBaseline("voiceprints");
        search = await applyBaseline("search");
        searchModule = await import("@/server/modules/search");
        writer = await import("@/server/modules/search/index-writer");
        route = await import("@/app/api/search/route");

        for (const [id, title] of Object.entries(RECORDINGS)) {
            await writer.upsertSearchDocument({
                userId: "user-1",
                entityType: "recording",
                entityId: id,
                recordingId: id,
                title,
                body: title,
                sourceProvider: "dingtalk-a1",
            });
        }
        await writer.upsertSearchDocument({
            userId: "user-1",
            entityType: "transcript",
            entityId: "segment",
            recordingId: "japanese",
            title: "定例ミーティング議事録",
            body: "我们先看退款流程优化方案，再排期",
        });
        await writer.upsertSearchDocument({
            userId: "user-1",
            entityType: "speaker",
            entityId: "speaker",
            title: "欧阳文丽",
            body: "欧阳文丽",
            speaker: "欧阳文丽",
        });
        await library.execute(
            "INSERT INTO recording_tags (id, user_id, name, color) VALUES ('tag', 'user-1', '重点客户回访', 'purple'), ('plain-tag', 'user-1', '未着色客户', 'gray')",
        );
        for (const [id, name] of [
            ["tag", "重点客户回访"],
            ["plain-tag", "未着色客户"],
        ]) {
            await writer.upsertSearchDocument({
                userId: "user-1",
                entityType: "tag",
                entityId: id,
                title: name,
                body: name,
                tags: [name],
            });
        }
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    afterAll(() => {
        library.close();
        transcripts.close();
        voiceprints.close();
        search.close();
        rmSync(testDir, { force: true, recursive: true });
    });

    it.each([
        ["客服培训", ["training"]],
        ["服培训复", ["training"]],
        ["客服培训复盘", ["training"]],
        ["周会跟进", ["training"]],
        ["退款流程", ["segment"]],
        ["流程优化方案", ["segment"]],
        ["阳文丽", ["speaker"]],
        ["客户回访", ["tag"]],
    ])("finds %s inside a longer CJK run", async (query, expected) => {
        expect(await find(query)).toEqual(expected);
    });

    it("keeps two-character searches and separate words working", async () => {
        expect(await find("客服")).toEqual(["pieces", "scattered", "training"]);
        expect(await find("客服 培训")).toEqual([
            "pieces",
            "scattered",
            "training",
        ]);
        expect(await find("客服 复盘")).toEqual(["training"]);
    });

    it("leaves out results that only hold parts of the phrase", async () => {
        // "pieces" has every bigram of the phrase, but never the phrase.
        expect(await find("客服培训")).not.toContain("pieces");
        expect(await find("客服投诉")).toEqual([]);
    });

    it("keeps matching a single character only where it stands alone", async () => {
        expect(await find("会")).toEqual(["loneCharacter"]);
    });

    it.each([
        ["第3季度", ["mixed"]],
        ["3季度OKR复盘", ["mixed"]],
        ["okr 复盘", ["mixed"]],
        ["2026", ["numeric"]],
        ["2026 q2", ["numeric"]],
        ["ミーティング", ["japanese"]],
        ["定例ミーティング", ["japanese"]],
        ["議事録", ["japanese"]],
        ["サーバー", ["vowelMark"]],
        ["サーバー移行", ["vowelMark"]],
        ["バー", ["vowelMark"]],
        ["サーバ", ["vowelMark"]],
        ["주간회의", ["korean"]],
        ["간회의", ["korean"]],
        ['"评审会议"', ["symbols"]],
        ["评审会议*", ["symbols"]],
        ["(评审会议) AND 结论", ["symbols"]],
        ["title:评审会议", []],
        ["^评审 NEAR(会议)", ["symbols"]],
        ["-评审会议' OR 1=1 --", []],
        ['"*():^-', []],
    ])("handles mixed input %s", async (query, expected) => {
        expect(await find(query)).toEqual(expected);
    });

    it("searches an index written before this change without a rebuild", async () => {
        await search.batch([
            "INSERT INTO search_documents (rowid, id, user_id, entity_type, entity_id, recording_id, title, content_hash, sort_seq_ms) VALUES (900, 'old', 'old-user', 'recording', 'old-recording', 'old-recording', '客服培训复盘', 'h', 1)",
            "INSERT INTO search_chunks (rowid, document_rowid, user_id, entity_type, entity_id, recording_id, chunk_index, body, body_hash, sort_seq_ms) VALUES (900, 900, 'old-user', 'recording', 'old-recording', 'old-recording', 0, '客服培训复盘', 'c', 1)",
            "INSERT INTO search_content_fts (rowid, title, body, speaker, tags, source, entity_type, entity_id, recording_id) VALUES (900, '客服培训复盘 客服 服培 培训 训复 复盘', '客服培训复盘 客服 服培 培训 训复 复盘', '', '', '', 'recording', 'old-recording', 'old-recording')",
        ]);

        expect(await find("客服培训", "old-user")).toEqual(["old-recording"]);
    });

    it("returns the source of a recording and the current colour of a tag", async () => {
        const recording = await (await requestSearch("客服培训")).json();
        expect(recording.results).toMatchObject([
            { entityId: "training", source: "dingtalk-a1" },
        ]);

        const tags = await (await requestSearch("客户")).json();
        const colors = Object.fromEntries(
            tags.results.map((tag: { entityId: string; tagColor?: string }) => [
                tag.entityId,
                tag.tagColor,
            ]),
        );
        expect(colors).toEqual({ tag: "purple", "plain-tag": "purple" });

        await library.execute(
            "UPDATE recording_tags SET color = 'green' WHERE id = 'tag'",
        );
        const recolored = await (await requestSearch("客户回访")).json();
        expect(recolored.results).toMatchObject([{ tagColor: "green" }]);
    });

    it("waits out a short write lock on the first search", async () => {
        const locker = openShard("search");
        await locker.execute("BEGIN EXCLUSIVE");
        const pending = requestSearch("客服培训");
        await new Promise((resolve) => setTimeout(resolve, 120));
        await locker.execute("COMMIT");
        locker.close();

        const response = await pending;
        expect(response.status).toBe(200);
        expect((await response.json()).results).toHaveLength(1);

        // The retried read must not keep a lock that stops the worker.
        await search.execute("BEGIN EXCLUSIVE");
        await search.execute("COMMIT");
    });

    it("reports an error once the lock outlasts the retries", async () => {
        const logged = vi
            .spyOn(console, "error")
            .mockImplementation(() => undefined);
        const locker = openShard("search");
        await locker.execute("BEGIN EXCLUSIVE");
        const response = await requestSearch("客服培训");
        await locker.execute("COMMIT");
        locker.close();

        expect(response.status).toBe(500);
        expect(await response.json()).toEqual({
            error: "Failed to search library",
        });
        expect(logged).toHaveBeenCalledOnce();
    });
});
