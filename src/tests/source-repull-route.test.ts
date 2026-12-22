import { beforeEach, describe, expect, it, type Mock, vi } from "vitest";

vi.mock("@/server/modules/sync/sync-recordings", () => {
    class SourceRepullError extends Error {
        constructor(public readonly reason: string) {
            super(reason);
        }
    }

    return {
        SourceRepullError,
        repullSourceRecordingForUser: vi.fn(),
    };
});

vi.mock("@/server/modules/recordings", () => {
    class RecordingSourceReportError extends Error {
        constructor(
            message: string,
            public readonly status = 404,
        ) {
            super(message);
        }
    }

    return {
        RecordingSourceReportError,
        getRecordingSourceReport: vi.fn(),
    };
});

vi.mock("@/lib/auth", () => ({
    auth: {
        api: {
            getSession: vi.fn(),
        },
    },
}));

import {
    GET as GETSourceReport,
    POST as POSTSourceReport,
} from "@/app/api/recordings/[id]/source-report/route";
import { auth } from "@/lib/auth";
import {
    getRecordingSourceReport,
    RecordingSourceReportError,
} from "@/server/modules/recordings";
import {
    getSourceRepullFailureHttpStatus,
    getSourceRepullStatus,
    repullRecordingSource,
} from "@/server/modules/sync/source-repull";
import {
    repullSourceRecordingForUser,
    SourceRepullError,
} from "@/server/modules/sync/sync-recordings";

function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<T>((resolvePromise, rejectPromise) => {
        resolve = resolvePromise;
        reject = rejectPromise;
    });
    return { promise, resolve, reject };
}

function request(method: "GET" | "POST", id: string) {
    return [
        new Request(`http://localhost/api/recordings/${id}/source-report`, {
            method,
        }),
        { params: Promise.resolve({ id }) },
    ] as const;
}

let recordingSequence = 0;
function nextRecordingId() {
    recordingSequence += 1;
    return `rec-${recordingSequence}`;
}

describe("source repull registry", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("joins concurrent repulls for the same recording and exposes running state", async () => {
        const recordingId = nextRecordingId();
        const upstream = deferred<{ recordingId: string }>();
        (repullSourceRecordingForUser as Mock).mockReturnValue(
            upstream.promise,
        );

        const first = repullRecordingSource("user-1", recordingId);
        const second = repullRecordingSource("user-1", recordingId);

        expect(second).toBe(first);
        expect(repullSourceRecordingForUser).toHaveBeenCalledTimes(1);
        expect(getSourceRepullStatus("user-1", recordingId)).toMatchObject({
            state: "running",
            finishedAt: null,
            reason: null,
        });
        expect(getSourceRepullStatus("user-2", recordingId).state).toBe("idle");

        upstream.resolve({ recordingId });
        const status = await first;

        expect(status).toMatchObject({ state: "succeeded", reason: null });
        expect(status.finishedAt).toEqual(expect.any(String));
        expect(getSourceRepullStatus("user-1", recordingId).state).toBe("idle");
    });

    it("starts a fresh run after the previous one finished", async () => {
        const recordingId = nextRecordingId();
        (repullSourceRecordingForUser as Mock)
            .mockRejectedValueOnce(
                new SourceRepullError("source-connection-unavailable"),
            )
            .mockResolvedValueOnce({ recordingId });

        await expect(
            repullRecordingSource("user-1", recordingId),
        ).resolves.toMatchObject({
            state: "failed",
            reason: "source-connection-unavailable",
        });
        await expect(
            repullRecordingSource("user-1", recordingId),
        ).resolves.toMatchObject({ state: "succeeded", reason: null });
        expect(repullSourceRecordingForUser).toHaveBeenCalledTimes(2);
    });

    it("hides unexpected errors behind the generic public reason", async () => {
        const recordingId = nextRecordingId();
        (repullSourceRecordingForUser as Mock).mockRejectedValue(
            new Error("token=secret upstream failure"),
        );
        const consoleError = vi
            .spyOn(console, "error")
            .mockImplementation(() => undefined);

        const status = await repullRecordingSource("user-1", recordingId);

        expect(status).toMatchObject({
            state: "failed",
            reason: "source-repull-failed",
        });
        expect(JSON.stringify(consoleError.mock.calls)).not.toContain("secret");
        consoleError.mockRestore();
    });

    it("forgets successful runs once they settle", async () => {
        const recordingId = nextRecordingId();
        (repullSourceRecordingForUser as Mock).mockResolvedValue({
            recordingId,
        });

        await repullRecordingSource("user-1", recordingId);

        expect(getSourceRepullStatus("user-1", recordingId).state).toBe("idle");
    });

    it("keeps a failure until source data is updated after it", async () => {
        const recordingId = nextRecordingId();
        (repullSourceRecordingForUser as Mock).mockRejectedValue(
            new SourceRepullError("source-repull-failed"),
        );
        const failed = await repullRecordingSource("user-1", recordingId);
        const finishedAt = failed.finishedAt ?? "";
        const before = new Date(Date.parse(finishedAt) - 1000).toISOString();
        const after = new Date(Date.parse(finishedAt) + 1000).toISOString();

        expect(getSourceRepullStatus("user-1", recordingId).state).toBe(
            "failed",
        );
        expect(getSourceRepullStatus("user-1", recordingId, before).state).toBe(
            "failed",
        );
        expect(getSourceRepullStatus("user-1", recordingId, after).state).toBe(
            "idle",
        );
        expect(getSourceRepullStatus("user-1", recordingId).state).toBe("idle");
    });

    it("maps failure reasons to HTTP statuses", () => {
        expect(getSourceRepullFailureHttpStatus("recording-not-found")).toBe(
            404,
        );
        expect(
            getSourceRepullFailureHttpStatus("source-recording-not-found"),
        ).toBe(404);
        expect(
            getSourceRepullFailureHttpStatus("source-repull-unavailable"),
        ).toBe(409);
        expect(
            getSourceRepullFailureHttpStatus("source-connection-unavailable"),
        ).toBe(409);
        expect(getSourceRepullFailureHttpStatus("source-repull-failed")).toBe(
            502,
        );
    });
});

describe("source-report route repull", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        (auth.api.getSession as unknown as Mock).mockResolvedValue({
            user: { id: "user-1" },
        });
        (getRecordingSourceReport as Mock).mockResolvedValue({
            sourceProvider: "ticnote",
            summaryMarkdown: "Refreshed summary",
        });
    });

    it("requires a session", async () => {
        (auth.api.getSession as unknown as Mock).mockResolvedValue(null);

        const response = await POSTSourceReport(
            ...request("POST", nextRecordingId()),
        );

        expect(response.status).toBe(401);
        expect(repullSourceRecordingForUser).not.toHaveBeenCalled();
    });

    it("re-pulls only the requested recording and returns the refreshed report", async () => {
        const recordingId = nextRecordingId();
        (repullSourceRecordingForUser as Mock).mockResolvedValue({
            recordingId,
        });

        const response = await POSTSourceReport(
            ...request("POST", recordingId),
        );

        expect(response.status).toBe(200);
        expect(response.headers.get("Cache-Control")).toBe("private, no-store");
        expect(repullSourceRecordingForUser).toHaveBeenCalledWith(
            "user-1",
            recordingId,
        );
        await expect(response.json()).resolves.toMatchObject({
            sourceProvider: "ticnote",
            summaryMarkdown: "Refreshed summary",
            repull: { state: "succeeded", reason: null },
        });
    });

    it("returns the failure reason with a matching status", async () => {
        const recordingId = nextRecordingId();
        (repullSourceRecordingForUser as Mock).mockRejectedValue(
            new SourceRepullError("source-recording-not-found"),
        );

        const response = await POSTSourceReport(
            ...request("POST", recordingId),
        );

        expect(response.status).toBe(404);
        expect(getRecordingSourceReport).not.toHaveBeenCalled();
        await expect(response.json()).resolves.toMatchObject({
            error: "Failed to repull source",
            repull: { state: "failed", reason: "source-recording-not-found" },
        });
    });

    it("keeps the failed status visible on the next report read", async () => {
        const recordingId = nextRecordingId();
        (repullSourceRecordingForUser as Mock).mockRejectedValue(
            new SourceRepullError("source-connection-unavailable"),
        );
        await POSTSourceReport(...request("POST", recordingId));

        const response = await GETSourceReport(...request("GET", recordingId));

        expect(response.status).toBe(200);
        await expect(response.json()).resolves.toMatchObject({
            repull: {
                state: "failed",
                reason: "source-connection-unavailable",
            },
        });
    });

    it("maps report read errors after a successful repull", async () => {
        const recordingId = nextRecordingId();
        (repullSourceRecordingForUser as Mock).mockResolvedValue({
            recordingId,
        });
        (getRecordingSourceReport as Mock).mockRejectedValue(
            new RecordingSourceReportError("Recording not found", 404),
        );

        const response = await POSTSourceReport(
            ...request("POST", recordingId),
        );

        expect(response.status).toBe(404);
        await expect(response.json()).resolves.toEqual({
            error: "Recording not found",
        });
    });

    it("returns a generic 500 for unexpected report errors", async () => {
        const recordingId = nextRecordingId();
        (repullSourceRecordingForUser as Mock).mockResolvedValue({
            recordingId,
        });
        (getRecordingSourceReport as Mock).mockRejectedValue(
            new Error("disk failure"),
        );
        const consoleError = vi
            .spyOn(console, "error")
            .mockImplementation(() => undefined);

        const response = await POSTSourceReport(
            ...request("POST", recordingId),
        );

        expect(response.status).toBe(500);
        await expect(response.json()).resolves.toEqual({
            error: "Failed to repull source",
        });
        consoleError.mockRestore();
    });
});
