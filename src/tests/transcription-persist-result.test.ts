import { beforeEach, describe, expect, it, type Mock, vi } from "vitest";

const calls = vi.hoisted(() => [] as string[]);

vi.mock("@/db", () => ({
    db: {
        select: vi.fn(),
        insert: vi.fn(),
        update: vi.fn(),
    },
}));

vi.mock("@/server/modules/search/indexer", () => ({
    replaceTranscriptSegmentsForTranscription: vi.fn(async () => {
        calls.push("segments");
    }),
}));

vi.mock("@/server/modules/transcription/word-artifacts", () => ({
    persistTranscriptionWordsArtifact: vi.fn(async () => {
        calls.push("words");
    }),
    splitVoiceTranscribePayloadWords: vi.fn(() => ({
        sanitizedPayload: null,
        wordsArtifact: null,
    })),
}));

vi.mock("@/server/modules/speakers/speaker-review", () => ({
    syncRecordingSpeakers: vi.fn(async () => {
        calls.push("speakers");
    }),
}));

vi.mock("@/server/modules/title-generation/generate-title", () => ({
    generateTitleFromTranscription: vi.fn(async () => {
        calls.push("title");
        return null;
    }),
}));

vi.mock("@/server/modules/data-sources", () => ({
    writeRecordingTitleToSource: vi.fn(),
}));

import { db } from "@/db";
import { replaceTranscriptSegmentsForTranscription } from "@/server/modules/search/indexer";
import { generateTitleFromTranscription } from "@/server/modules/title-generation/generate-title";
import { persistTranscriptionResult } from "@/server/modules/transcription/transcribe-recording";

function selectRows(rows: unknown[]) {
    return {
        from: () => ({
            where: () => ({ limit: () => Promise.resolve(rows) }),
        }),
    };
}

const recording = {
    id: "rec-1",
    userId: "user-1",
    filename: "synthetic.m4a",
    startTime: new Date("2026-04-18T10:00:00.000Z"),
};

function mockReads(existingTranscription: unknown) {
    (db.select as Mock)
        .mockReturnValueOnce(selectRows([recording]))
        .mockReturnValueOnce(
            selectRows(existingTranscription ? [existingTranscription] : []),
        )
        .mockReturnValueOnce(selectRows([{ autoGenerateTitle: true }]));
}

const params = {
    userId: "user-1",
    recordingId: "rec-1",
    result: { text: "synthetic transcript", detectedLanguage: "en" },
    providerName: "openai",
    model: "whisper-1",
};

describe("persistTranscriptionResult", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        calls.length = 0;
    });

    it("converges on the stored row when a concurrent insert won the recording", async () => {
        mockReads(null);
        const onConflictDoUpdate = vi.fn(() => ({
            returning: () => Promise.resolve([{ id: "existing-row" }]),
        }));
        const values = vi.fn(() => ({ onConflictDoUpdate }));
        (db.insert as Mock).mockReturnValue({ values });

        await persistTranscriptionResult(params);

        expect(onConflictDoUpdate).toHaveBeenCalledWith(
            expect.objectContaining({
                set: expect.objectContaining({ text: "synthetic transcript" }),
            }),
        );
        expect(replaceTranscriptSegmentsForTranscription).toHaveBeenCalledWith(
            expect.objectContaining({ transcriptionId: "existing-row" }),
        );
        expect(calls).toEqual(["segments", "words", "speakers", "title"]);
    });

    it("stops before the next shard write once ownership is lost", async () => {
        mockReads({ id: "row-1", speakerMap: null });
        const where = vi.fn().mockResolvedValue(undefined);
        (db.update as Mock).mockReturnValue({ set: () => ({ where }) });
        const ownership = [true, true, false];
        const isOwned = vi.fn(async () => ownership.shift() ?? false);

        await expect(
            persistTranscriptionResult({ ...params, isOwned }),
        ).rejects.toThrow("claim lost");

        expect(where).toHaveBeenCalledTimes(1);
        expect(calls).toEqual(["segments"]);
        expect(generateTitleFromTranscription).not.toHaveBeenCalled();
    });

    it("skips the title model when asked to", async () => {
        mockReads({ id: "row-1", speakerMap: null });
        (db.update as Mock).mockReturnValue({
            set: () => ({ where: vi.fn().mockResolvedValue(undefined) }),
        });

        await persistTranscriptionResult({ ...params, generateTitle: false });

        expect(calls).toEqual(["segments", "words", "speakers"]);
    });
});
