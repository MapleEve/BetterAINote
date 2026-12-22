import { beforeEach, describe, expect, it, type Mock, vi } from "vitest";
import { sourceConnections } from "@/db/schema/core";
import { recordings } from "@/db/schema/library";
import { sourceArtifacts } from "@/db/schema/transcripts";

vi.mock("@/db", () => ({
    db: {
        select: vi.fn(),
        insert: vi.fn(),
        update: vi.fn(),
    },
    libraryDb: {
        batch: (queries: unknown[]) => Promise.all(queries),
    },
}));

vi.mock("@/lib/data-sources", () => ({
    getEnabledSourceConnectionsForUser: vi.fn(),
    createSourceProviderClient: vi.fn(),
    sourceConnectionSupportsWorkerSync: vi.fn(
        (connection: { provider: string; authMode?: string | null }) =>
            !(
                connection.provider === "feishu-minutes" &&
                connection.authMode === "web-reverse"
            ),
    ),
    isSourceProvider: vi.fn((provider: string) =>
        [
            "plaud",
            "ticnote",
            "dingtalk-a1",
            "feishu-minutes",
            "iflyrec",
        ].includes(provider),
    ),
    canRecordingUsePrivateTranscribe: vi.fn(() => true),
}));

vi.mock("@/lib/storage/factory", () => ({
    createUserStorageProvider: vi.fn().mockResolvedValue({
        uploadFile: vi.fn(),
    }),
}));

vi.mock("@/server/modules/transcription/jobs", () => ({
    buildQueueTranscriptionQuery: vi.fn(async () => []),
}));

vi.mock("@/server/modules/search/indexer", () => ({
    replaceSourceArtifactSegmentsForArtifact: vi
        .fn()
        .mockResolvedValue(undefined),
    runWithSqliteBusyRetry: (operation: () => Promise<unknown>) => operation(),
}));

import { db } from "@/db";
import {
    createSourceProviderClient,
    getEnabledSourceConnectionsForUser,
} from "@/lib/data-sources";
import { replaceSourceArtifactSegmentsForArtifact } from "@/server/modules/search/indexer";
import {
    repullSourceRecordingForUser,
    SourceRepullError,
} from "@/server/modules/sync/sync-recordings";
import { buildQueueTranscriptionQuery } from "@/server/modules/transcription/jobs";

const USER_ID = "user-1";
const RECORDING_ID = "rec-1";

const existingRecording = {
    id: RECORDING_ID,
    userId: USER_ID,
    sourceProvider: "ticnote",
    sourceRecordingId: "source-rec-1",
    sourceVersion: "v1",
    storagePath: "user-1/recordings/file.mp3",
    downloadedAt: new Date("2026-01-01T10:00:00Z"),
    filesize: 10,
    duration: 60000,
    startTime: new Date("2026-01-01T10:00:00Z"),
    endTime: new Date("2026-01-01T10:01:00Z"),
};

const upstreamRecording = {
    sourceProvider: "ticnote",
    sourceRecordingId: "source-rec-1",
    filename: "Weekly sync",
    durationMs: 60000,
    startTime: new Date("2026-01-01T10:00:00Z"),
    endTime: new Date("2026-01-01T10:01:00Z"),
    version: "v1",
    audioDownload: null,
    artifacts: {
        transcriptText: "Speaker 1: hello",
        transcriptSegments: [
            { speaker: "Speaker 1", startMs: 0, endMs: 1000, text: "hello" },
        ],
        summaryMarkdown: "Refreshed summary",
    },
};

function limitSelect(rows: unknown[]) {
    return {
        from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
                limit: vi.fn().mockResolvedValue(rows),
            }),
        }),
    };
}

async function expectRepullFailure(reason: string) {
    const failure = await repullSourceRecordingForUser(
        USER_ID,
        RECORDING_ID,
    ).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(SourceRepullError);
    expect((failure as SourceRepullError).reason).toBe(reason);
}

describe("repullSourceRecordingForUser", () => {
    let updateSet: Mock;
    let insertValues: Mock;
    let onConflictDoUpdate: Mock;

    beforeEach(() => {
        vi.clearAllMocks();
        updateSet = vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
                returning: vi.fn().mockResolvedValue([{ id: RECORDING_ID }]),
            }),
        });
        (db.update as Mock).mockReturnValue({ set: updateSet });
        onConflictDoUpdate = vi.fn().mockResolvedValue(undefined);
        insertValues = vi.fn().mockReturnValue({
            onConflictDoUpdate,
            returning: vi.fn().mockResolvedValue([{ id: "unexpected" }]),
        });
        (db.insert as Mock).mockReturnValue({ values: insertValues });
        (getEnabledSourceConnectionsForUser as Mock).mockResolvedValue([
            { provider: "plaud", userId: USER_ID },
            { provider: "ticnote", userId: USER_ID },
        ]);
    });

    it("rejects recordings the user does not own", async () => {
        (db.select as Mock).mockReturnValueOnce(limitSelect([]));

        await expectRepullFailure("recording-not-found");
        expect(getEnabledSourceConnectionsForUser).not.toHaveBeenCalled();
    });

    it("rejects recordings whose provider cannot be re-pulled", async () => {
        (db.select as Mock).mockReturnValueOnce(
            limitSelect([
                { ...existingRecording, sourceProvider: "local-upload" },
            ]),
        );

        await expectRepullFailure("source-repull-unavailable");
        expect(createSourceProviderClient).not.toHaveBeenCalled();
    });

    it("requires an enabled sync-capable connection for the recording provider", async () => {
        (db.select as Mock).mockReturnValueOnce(
            limitSelect([existingRecording]),
        );
        (getEnabledSourceConnectionsForUser as Mock).mockResolvedValue([
            { provider: "plaud", userId: USER_ID },
        ]);

        await expectRepullFailure("source-connection-unavailable");
        expect(createSourceProviderClient).not.toHaveBeenCalled();
    });

    it("maps upstream listing failures to a public reason", async () => {
        (db.select as Mock).mockReturnValueOnce(
            limitSelect([existingRecording]),
        );
        (createSourceProviderClient as Mock).mockReturnValue({
            listRecordings: vi.fn().mockRejectedValue(new Error("boom")),
        });
        const consoleError = vi
            .spyOn(console, "error")
            .mockImplementation(() => undefined);

        await expectRepullFailure("source-repull-failed");
        consoleError.mockRestore();
    });

    it("reports when the upstream no longer lists the recording", async () => {
        (db.select as Mock).mockReturnValueOnce(
            limitSelect([existingRecording]),
        );
        (createSourceProviderClient as Mock).mockReturnValue({
            listRecordings: vi
                .fn()
                .mockResolvedValue([
                    { ...upstreamRecording, sourceRecordingId: "other" },
                ]),
        });

        await expectRepullFailure("source-recording-not-found");
        expect(db.update).not.toHaveBeenCalled();
        expect(db.insert).not.toHaveBeenCalled();
    });

    it("re-imports only the requested recording even when the source version is unchanged", async () => {
        (db.select as Mock)
            .mockReturnValueOnce(limitSelect([existingRecording]))
            .mockReturnValueOnce(limitSelect([existingRecording]))
            .mockReturnValueOnce(
                limitSelect([
                    {
                        id: "artifact-1",
                        recordingId: RECORDING_ID,
                        textContent: "Speaker 1: hello",
                        markdownContent: null,
                        payload: null,
                    },
                ]),
            );
        const otherUpstreamRecording = {
            ...upstreamRecording,
            sourceRecordingId: "source-rec-2",
            filename: "Unrelated",
        };
        (createSourceProviderClient as Mock).mockReturnValue({
            listRecordings: vi
                .fn()
                .mockResolvedValue([otherUpstreamRecording, upstreamRecording]),
        });

        await expect(
            repullSourceRecordingForUser(USER_ID, RECORDING_ID),
        ).resolves.toEqual({ recordingId: RECORDING_ID });

        expect(createSourceProviderClient).toHaveBeenCalledWith(
            expect.objectContaining({ provider: "ticnote" }),
        );
        expect(db.update).toHaveBeenCalledTimes(1);
        expect(db.update).toHaveBeenCalledWith(recordings);
        expect(db.update).not.toHaveBeenCalledWith(sourceConnections);
        expect(updateSet).toHaveBeenCalledWith(
            expect.objectContaining({
                filename: "Weekly sync",
                sourceRecordingId: "source-rec-1",
                storagePath: existingRecording.storagePath,
            }),
        );
        expect(db.insert).toHaveBeenCalledWith(sourceArtifacts);
        expect(db.insert).not.toHaveBeenCalledWith(recordings);
        expect(insertValues).toHaveBeenCalledWith(
            expect.objectContaining({
                recordingId: RECORDING_ID,
                artifactType: "official-summary",
                markdownContent: "Refreshed summary",
            }),
        );
        expect(replaceSourceArtifactSegmentsForArtifact).toHaveBeenCalledWith(
            expect.objectContaining({
                sourceArtifactId: "artifact-1",
                recordingId: RECORDING_ID,
            }),
        );
        expect(buildQueueTranscriptionQuery).not.toHaveBeenCalled();
    });

    it("fails when persisting the re-pulled recording fails", async () => {
        (db.select as Mock)
            .mockReturnValueOnce(limitSelect([existingRecording]))
            .mockReturnValueOnce(limitSelect([existingRecording]));
        (createSourceProviderClient as Mock).mockReturnValue({
            listRecordings: vi.fn().mockResolvedValue([upstreamRecording]),
        });
        updateSet.mockReturnValue({
            where: vi.fn().mockRejectedValue(new Error("SQLITE_BUSY")),
        });
        const consoleError = vi
            .spyOn(console, "error")
            .mockImplementation(() => undefined);

        await expectRepullFailure("source-repull-failed");
        expect(db.insert).not.toHaveBeenCalled();
        consoleError.mockRestore();
    });
});
