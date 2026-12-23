import { mkdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { type Client, createClient, type InValue } from "@libsql/client";
import {
    afterAll,
    afterEach,
    beforeAll,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";

// The route runs against a real library shard in a throwaway directory; only
// the signed-in session is replaced.
const fixture = vi.hoisted(() => {
    const { mkdtempSync, realpathSync } =
        require("node:fs") as typeof import("node:fs");
    const { tmpdir } = require("node:os") as typeof import("node:os");
    const { join } = require("node:path") as typeof import("node:path");
    const root = realpathSync(
        mkdtempSync(join(tmpdir(), "betterainote-activity-")),
    );
    process.env.DATABASE_PATH = join(root, "db", "app.db");
    process.env.TRANSCRIPT_WORDS_DATABASE_PATH = process.env.DATABASE_PATH;
    return { root, getSession: vi.fn() };
});

vi.mock("@/lib/auth", () => ({
    auth: { api: { getSession: fixture.getSession } },
}));

import { GET } from "@/app/api/recordings/activity/route";
import { getDatabaseLayout } from "@/db/paths";
import type { TranscriptionActivityResponse } from "@/lib/transcription/job-state";

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const USER = "user-a";
const OTHER_USER = "user-b";
const SINCE = "2026-05-01T12:00:00.000Z";
const BEFORE = Date.parse(SINCE) - 60_000;
const AFTER = Date.parse(SINCE) + 60_000;
const SECRET_ERROR = "401 upstream said secret-token-value";
let library: Client;

beforeAll(async () => {
    mkdirSync(path.join(fixture.root, "db"), { recursive: true });
    const layout = getDatabaseLayout(process.env.DATABASE_PATH ?? "");
    library = createClient({ url: pathToFileURL(layout.library).href });
    const baseline = readFileSync(
        path.join(
            process.cwd(),
            "src/db/migrations/library/0000_library_baseline.sql",
        ),
        "utf8",
    );
    for (const statement of baseline.split("--> statement-breakpoint")) {
        await library.execute(statement);
    }
});

beforeEach(async () => {
    await library.execute("DELETE FROM transcription_jobs");
    await library.execute("DELETE FROM recordings");
    fixture.getSession.mockResolvedValue({ user: { id: USER } });
});

afterEach(() => {
    vi.restoreAllMocks();
});

afterAll(() => {
    library.close();
    rmSync(fixture.root, { force: true, recursive: true });
});

async function insert(table: string, row: Record<string, InValue>) {
    const columns = Object.keys(row);
    await library.execute({
        sql: `INSERT INTO ${table} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`,
        args: Object.values(row),
    });
}

async function seed(
    id: string,
    {
        completedAt = null as number | null,
        jobUserId = undefined as string | undefined,
        lastError = null as string | null,
        requestedAt = BEFORE,
        sourceProvider = "ticnote",
        status = "failed",
        storagePath = `private/${id}.mp3`,
        title = `Title ${id}`,
        trashed = false,
        userId = USER,
    } = {},
) {
    await insert("recordings", {
        id,
        user_id: userId,
        source_provider: sourceProvider,
        source_recording_id: `source-${id}`,
        provider_device_id: "device",
        filename: title,
        duration: 1,
        start_time: BEFORE,
        end_time: BEFORE,
        storage_path: storagePath,
        upstream_trashed: trashed ? 1 : 0,
    });
    await insert("transcription_jobs", {
        id: `job-${id}`,
        user_id: jobUserId ?? userId,
        recording_id: id,
        status,
        remote_status: status === "processing" ? "transcribing" : null,
        requested_at: requestedAt,
        completed_at: completedAt,
        last_error: lastError,
        provider_job_id: "secret-provider-job",
        claim_token: "secret-claim-token",
        submission_key: "secret-submission-key",
    });
}

async function read(query = "") {
    const response = await GET(
        new Request(`http://app.test/api/recordings/activity${query}`),
    );
    return {
        response,
        body: (await response.json()) as TranscriptionActivityResponse,
    };
}

const ids = (body: TranscriptionActivityResponse) =>
    body.entries.map((entry) => entry.recordingId).sort();

describe("transcription activity route", () => {
    it("asks for a session and reads nothing without one", async () => {
        await seed("mine");
        fixture.getSession.mockResolvedValue(null);

        const { response, body } = await read();

        expect(response.status).toBe(401);
        expect(body).toEqual({ error: "Unauthorized" });
    });

    it("returns only the signed-in user's runs", async () => {
        await seed("mine");
        await seed("theirs", { userId: OTHER_USER });
        // A job row that names someone else's recording is not a way in.
        await seed("crossed", { userId: OTHER_USER, jobUserId: USER });

        const { response, body } = await read();

        expect(response.status).toBe(200);
        expect(response.headers.get("cache-control")).toBe("private, no-store");
        expect(ids(body)).toEqual(["mine"]);
    });

    it("sends the public job, the title and whether it can run again, nothing else", async () => {
        await seed("failed-one", {
            lastError: SECRET_ERROR,
            completedAt: AFTER,
        });

        const { body } = await read();

        expect(body.entries).toEqual([
            {
                recordingId: "failed-one",
                title: "Title failed-one",
                canRetranscribe: true,
                job: {
                    status: "failed",
                    remoteStatus: null,
                    requestedAt: new Date(BEFORE).toISOString(),
                    completedAt: new Date(AFTER).toISOString(),
                    failureReason: "service-failed",
                },
            },
        ]);
        expect(JSON.stringify(body)).not.toMatch(
            /secret|private\/|upstream said/,
        );
    });

    it("says which recordings cannot be transcribed again", async () => {
        await seed("no-audio", { storagePath: "" });
        await seed("unsupported", { sourceProvider: "iflyrec" });

        const { body } = await read();

        expect(body.entries.map((entry) => entry.canRetranscribe)).toEqual([
            false,
            false,
        ]);
    });

    it("covers every recording, far more than one list page, newest run first", async () => {
        for (let index = 0; index < 230; index += 1) {
            await seed(`rec-${String(index).padStart(3, "0")}`, {
                requestedAt: BEFORE + index,
            });
        }

        const { body } = await read();

        expect(body.entries).toHaveLength(230);
        expect(body.entries[0]?.recordingId).toBe("rec-229");
        expect(body.entries.at(-1)?.recordingId).toBe("rec-000");
    });

    it("returns running and failed runs, and finished ones only since the given time", async () => {
        await seed("queued", { status: "pending" });
        await seed("running", { status: "processing" });
        await seed("sent", { status: "submitted" });
        await seed("broken", { status: "failed", completedAt: BEFORE });
        await seed("done-earlier", {
            status: "succeeded",
            completedAt: BEFORE,
        });
        // Finished between two requests, never seen running.
        await seed("done-since", { status: "succeeded", completedAt: AFTER });

        const always = ["broken", "queued", "running", "sent"];
        expect(ids((await read()).body)).toEqual(always);
        const since = await read(
            `?completedSince=${encodeURIComponent(SINCE)}`,
        );
        expect(ids(since.body)).toEqual(
            [...always, "done-since"].sort((a, b) => a.localeCompare(b)),
        );
        expect(Date.parse(since.body.checkedAt)).not.toBeNaN();
    });

    it("leaves out recordings the list hides, and deleted ones", async () => {
        await seed("kept");
        await seed("trashed", { trashed: true });
        await seed("deleted");
        await library.execute("DELETE FROM recordings WHERE id = 'deleted'");

        expect(ids((await read()).body)).toEqual(["kept"]);
    });

    it("follows a changed title", async () => {
        await seed("renamed");
        await library.execute("UPDATE recordings SET filename = 'New name'");

        expect((await read()).body.entries[0]?.title).toBe("New name");
    });

    it("rejects a time it cannot read", async () => {
        const { response, body } = await read("?completedSince=yesterday");

        expect(response.status).toBe(400);
        expect(body).toEqual({ error: "Invalid completedSince" });
    });

    it("answers a failure without the internal error", async () => {
        vi.spyOn(console, "error").mockImplementation(() => undefined);
        fixture.getSession.mockRejectedValue(new Error(SECRET_ERROR));

        const { response, body } = await read();

        expect(response.status).toBe(500);
        expect(body).toEqual({
            error: "Failed to fetch transcription activity",
        });
    });
});
