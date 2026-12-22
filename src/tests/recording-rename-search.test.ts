import { mkdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { type Client, createClient } from "@libsql/client";
import {
    afterAll,
    beforeAll,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";

// Real SQLite shards in a throwaway directory; only the title model is replaced.
const fixture = vi.hoisted(() => {
    const { mkdtempSync } = require("node:fs") as typeof import("node:fs");
    const { tmpdir } = require("node:os") as typeof import("node:os");
    const { join } = require("node:path") as typeof import("node:path");
    const root = mkdtempSync(join(tmpdir(), "betterainote-rename-"));
    process.env.DATABASE_PATH = join(root, "db", "app.db");
    process.env.TRANSCRIPT_WORDS_DATABASE_PATH = process.env.DATABASE_PATH;
    process.env.LOCAL_STORAGE_PATH = join(root, "storage");
    return { root, title: "" };
});

vi.mock("@/server/modules/title-generation/generate-title", () => ({
    generateTitleForTranscription: async () => ({
        status: "generated",
        title: fixture.title,
    }),
    generateTitleFromTranscription: async () => fixture.title,
}));

import { getDatabaseLayout } from "@/db/paths";
import { autoRenameRecording } from "@/server/modules/recordings/auto-rename-recording";
import { renameRecording } from "@/server/modules/recordings/rename-recording";
import {
    processPendingSearchIndexJobs,
    searchLibrary,
} from "@/server/modules/search";
import { persistTranscriptionResult } from "@/server/modules/transcription/transcribe-recording";

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const USER = "user-1";
const ORIGINAL = "季度预算评审";
const layout = getDatabaseLayout(process.env.DATABASE_PATH ?? "");
const clients: Client[] = [];
let library: Client;

async function openShard(
    shard: "core" | "library" | "transcripts" | "voiceprints" | "search",
) {
    const client = createClient({ url: pathToFileURL(layout[shard]).href });
    const baseline = readFileSync(
        `src/db/migrations/${shard}/0000_${shard}_baseline.sql`,
        "utf8",
    );
    for (const statement of baseline.split("--> statement-breakpoint")) {
        if (statement.trim()) await client.execute(statement);
    }
    clients.push(client);
    return client;
}

/** Recordings whose title matches once the worker has caught up. */
async function findByTitle(query: string) {
    await processPendingSearchIndexJobs();
    const results = await searchLibrary({ userId: USER, query });
    return results
        .filter((result) => result.entityType === "recording")
        .map((result) => result.entityId);
}

describe("searching for a renamed recording", () => {
    beforeAll(async () => {
        mkdirSync(path.join(fixture.root, "db"), { recursive: true });
        const core = await openShard("core");
        library = await openShard("library");
        await openShard("transcripts");
        await openShard("voiceprints");
        await openShard("search");
        await core.execute({
            sql: "INSERT INTO users (id, email) VALUES (?, 'user@example.test')",
            args: [USER],
        });
        await core.execute({
            sql: "INSERT INTO user_settings (id, user_id, auto_generate_title) VALUES ('settings', ?, 1)",
            args: [USER],
        });
        const now = Date.now();
        await library.execute({
            sql: `INSERT INTO recordings (id, user_id, source_provider, source_recording_id, source_version,
                source_metadata, provider_device_id, filename, duration, start_time, end_time, filesize,
                file_md5, storage_type, storage_path, upstream_trashed, upstream_deleted, created_at, updated_at)
                VALUES ('rec-1', ?, 'ticnote', 'source-1', '1', '{}', 'device', ?, 1000, ?, ?, 1, 'md5',
                'local', 'a.wav', 0, 0, ?, ?)`,
            args: [USER, ORIGINAL, now, now, now, now],
        });
        fixture.title = ORIGINAL;
        await persistTranscriptionResult({
            userId: USER,
            recordingId: "rec-1",
            result: { text: "大家先看一下退款流程。", detectedLanguage: "zh" },
            providerName: "voice-transcribe",
            model: "model",
        });
    });

    beforeEach(async () => {
        await renameRecording(USER, "rec-1", ORIGINAL);
        expect(await findByTitle("季度预算")).toEqual(["rec-1"]);
    });

    afterAll(() => {
        for (const client of clients) client.close();
        rmSync(fixture.root, { force: true, recursive: true });
    });

    it("follows a manual rename and going back to the original name", async () => {
        await renameRecording(USER, "rec-1", "华东渠道复盘");
        expect(await findByTitle("华东渠道")).toEqual(["rec-1"]);
        expect(await findByTitle("季度预算")).toEqual([]);

        await renameRecording(USER, "rec-1", ORIGINAL);
        expect(await findByTitle("季度预算")).toEqual(["rec-1"]);
        expect(await findByTitle("华东渠道")).toEqual([]);
    });

    it("follows an AI rename, but not one that is only previewed", async () => {
        fixture.title = "售后工单梳理";
        await autoRenameRecording(USER, "rec-1", { apply: false });
        expect(await findByTitle("售后工单")).toEqual([]);

        await autoRenameRecording(USER, "rec-1");
        expect(await findByTitle("售后工单")).toEqual(["rec-1"]);
        expect(await findByTitle("季度预算")).toEqual([]);
    });

    it("follows the title generated after a transcription", async () => {
        fixture.title = "退款流程讨论";
        await persistTranscriptionResult({
            userId: USER,
            recordingId: "rec-1",
            result: {
                text: "季度预算只在正文里提到。",
                detectedLanguage: "zh",
            },
            providerName: "voice-transcribe",
            model: "model",
            // The worker indexes the new transcript while the title is still
            // being generated.
            isOwned: async () => {
                await processPendingSearchIndexJobs();
                return true;
            },
        });
        expect(await findByTitle("退款流程讨论")).toEqual(["rec-1"]);
        expect(await findByTitle("季度预算")).toEqual([]);

        const inBody = await searchLibrary({ userId: USER, query: "季度预算" });
        expect(inBody.map((result) => result.entityType)).toEqual([
            "transcript",
        ]);
    });
});
