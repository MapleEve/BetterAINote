import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { type Client, createClient } from "@libsql/client";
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

// Real SQLite shards in a throwaway directory. The voice service is a local
// HTTP server reached through the real client; all speakers are made up.
const fixture = vi.hoisted(() => {
    const { mkdtempSync, realpathSync } =
        require("node:fs") as typeof import("node:fs");
    const { tmpdir } = require("node:os") as typeof import("node:os");
    const { join } = require("node:path") as typeof import("node:path");
    const root = realpathSync(
        mkdtempSync(join(tmpdir(), "betterainote-speakers-")),
    );
    process.env.DATABASE_PATH = join(root, "db", "app.db");
    process.env.LOCAL_STORAGE_PATH = join(root, "storage");
    return { root, voiceServiceUrl: null as string | null };
});

vi.mock("@/server/modules/voice-transcribe/access", async () => {
    const { VoiceTranscribeClient } = await vi.importActual<
        typeof import("@/lib/voice-transcribe/client")
    >("@/lib/voice-transcribe/client");
    return {
        getVoiceTranscribeAccessForUser: async () => ({
            client: fixture.voiceServiceUrl
                ? new VoiceTranscribeClient({
                      baseUrl: fixture.voiceServiceUrl,
                      apiKey: null,
                  } as ConstructorParameters<typeof VoiceTranscribeClient>[0])
                : null,
            reason: null,
        }),
    };
});

import { getDatabaseLayout } from "@/db/paths";
import { applySpeakerMap } from "@/lib/transcription/voice-transcribe-metadata";
import { deleteRecordingForUser } from "@/server/modules/recordings/delete-recording";
import { queryRecordingsForUser } from "@/server/modules/recordings/read-model";
import {
    getRecordingSpeakersReview,
    updateRecordingSpeakerReview,
} from "@/server/modules/recordings/speakers-review";
import {
    getRecordingRawTranscriptReadResponse,
    getRecordingSpeakerTranscriptReadResponse,
} from "@/server/modules/recordings/transcript-read";
import { searchLibrary } from "@/server/modules/search";
import { processPendingSearchIndexJobs } from "@/server/modules/search/job-processor";
import { persistTranscriptionResult } from "@/server/modules/transcription/transcribe-recording";

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const layout = getDatabaseLayout(process.env.DATABASE_PATH ?? "");
const SHARDS = [
    "core",
    "library",
    "transcripts",
    "voiceprints",
    "search",
] as const;
const clients = {} as Record<(typeof SHARDS)[number], Client>;
const USER = "user-a";
const REC = "rec-1";
const [A, B, C] = ["SPEAKER_00", "SPEAKER_01", "SPEAKER_02"];

let server: Server;
let enrollments: Record<string, string>[] = [];
let voiceServiceStatus = 200;
let failEnrollmentFor: string | null = null;

beforeAll(async () => {
    mkdirSync(path.join(fixture.root, "db"), { recursive: true });
    for (const shard of SHARDS) {
        const client = createClient({ url: pathToFileURL(layout[shard]).href });
        const baseline = readFileSync(
            path.join(
                process.cwd(),
                `src/db/migrations/${shard}/0000_${shard}_baseline.sql`,
            ),
            "utf8",
        );
        for (const statement of baseline.split("--> statement-breakpoint")) {
            await client.execute(statement);
        }
        clients[shard] = client;
    }
    await clients.core.execute(
        "INSERT INTO users (id, email) VALUES ('user-a', 'a@example.test')",
    );
    await clients.core.execute(
        "INSERT INTO user_settings (id, user_id, auto_generate_title) VALUES ('user-a', 'user-a', 0)",
    );

    server = createServer((request, response) => {
        let body = "";
        request.on("data", (chunk) => {
            body += chunk;
        });
        request.on("end", () => {
            const fields = Object.fromEntries(
                Array.from(
                    body.matchAll(/name="([^"]+)"\r\n\r\n([^\r]*)\r\n/g),
                    (match) => [match[1], match[2]],
                ),
            );
            if (fields.speaker_label === failEnrollmentFor) {
                response.statusCode = 500;
                response.end("{}");
                return;
            }
            response.statusCode = voiceServiceStatus;
            response.setHeader("Content-Type", "application/json");
            if (voiceServiceStatus !== 200) {
                response.end(JSON.stringify({ detail: "internal details" }));
                return;
            }
            enrollments.push(fields);
            response.end(
                JSON.stringify({
                    action: fields.speaker_id ? "updated" : "created",
                    speaker_id:
                        fields.speaker_id ?? `voice-${enrollments.length}`,
                }),
            );
        });
    });
    await new Promise<void>((resolve) =>
        server.listen(0, "127.0.0.1", resolve),
    );
});

beforeEach(async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    enrollments = [];
    voiceServiceStatus = 200;
    failEnrollmentFor = null;
    fixture.voiceServiceUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    for (const [shard, tables] of [
        ["library", ["recordings", "recording_deletions"]],
        [
            "transcripts",
            ["transcriptions", "transcript_segments", "deleted_recordings"],
        ],
        [
            "voiceprints",
            ["recording_speakers", "speaker_profiles", "deleted_recordings"],
        ],
        [
            "search",
            [
                "search_documents",
                "search_chunks",
                "search_index_jobs",
                "search_tombstones",
            ],
        ],
    ] as const) {
        for (const table of tables) {
            await clients[shard].execute(`DELETE FROM ${table}`);
        }
    }
});

afterEach(() => {
    vi.restoreAllMocks();
});

afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
    for (const client of Object.values(clients)) client.close();
    rmSync(fixture.root, { force: true, recursive: true });
});

async function addProfile(id: string, name: string, voiceprint: string | null) {
    await clients.voiceprints.execute({
        sql: "INSERT INTO speaker_profiles (id, user_id, display_name, voiceprint_ref) VALUES (?, ?, ?, ?)",
        args: [id, USER, name, voiceprint],
    });
}

function transcript(matches: Record<string, [string, string, number]> = {}) {
    const segments = [
        [A, 0, 6, "First topic is the quarterly plan."],
        [B, 6, 8, "I agree with that."],
        [C, 8, 10, "Let us move on."],
        [A, 10, 12, "Second topic."],
    ] as const;
    return {
        userId: USER,
        recordingId: REC,
        providerName: "voice-transcribe",
        model: "m",
        generateTitle: false,
        result: {
            text: segments
                .map(([label, , , text]) => `${label}: ${text}`)
                .join("\n\n"),
            detectedLanguage: "en",
            providerJobId: "job-1",
            speakerSegments: segments.map(([speaker, start, end, text]) => ({
                speaker,
                startMs: start * 1000,
                endMs: end * 1000,
                text,
            })),
            providerPayload: {
                id: "job-1",
                language: "en",
                segments: segments.map(([label, start, end, text], id) => ({
                    id,
                    speakerLabel: label,
                    speakerId: matches[label]?.[0] ?? null,
                    speakerName: matches[label]?.[1] ?? null,
                    start,
                    end,
                    text,
                })),
                speakerMap: Object.fromEntries(
                    Object.entries(matches).map(
                        ([label, [matchedId, matchedName, similarity]]) => [
                            label,
                            { matchedId, matchedName, similarity },
                        ],
                    ),
                ),
            },
        },
    } as unknown as Parameters<typeof persistTranscriptionResult>[0];
}

async function seed(
    matches?: Record<string, [string, string, number]>,
    storagePath = `${USER}/audio.mp3`,
) {
    await clients.library.execute({
        sql: `INSERT INTO recordings (id, user_id, source_provider, source_recording_id,
            provider_device_id, filename, duration, start_time, end_time, storage_path, upstream_deleted)
            VALUES (?, ?, 'ticnote', 'source-1', '', 'Weekly', 12000, 1, 12001, ?, 1)`,
        args: [REC, USER, storagePath],
    });
    await persistTranscriptionResult(transcript(matches));
}

const update = (body: Record<string, unknown>) =>
    updateRecordingSpeakerReview(USER, REC, body);

async function speaker(rawLabel: string) {
    const review = await getRecordingSpeakersReview(USER, REC);
    return review.speakers.find((item) => item.rawLabel === rawLabel);
}

async function profiles() {
    const rows = await clients.voiceprints.execute(
        "SELECT id, display_name, voiceprint_ref FROM speaker_profiles ORDER BY display_name",
    );
    return rows.rows.map((row) => [row.display_name, row.voiceprint_ref]);
}

async function spokenBy() {
    const { body } = await getRecordingSpeakerTranscriptReadResponse(USER, REC);
    const { segments, displayText } = body.transcript as {
        segments: { speakerLabel: string; displaySpeaker: string }[];
        displayText: string;
    };
    return { names: segments.map((item) => item.displaySpeaker), displayText };
}

/** Search lists saved speakers as results of their own. */
async function searchedSpeakers(query: string) {
    await processPendingSearchIndexJobs({ limit: 50 });
    const hits = await searchLibrary({ userId: USER, query });
    return hits
        .filter((hit) => hit.entityType === "speaker")
        .map((hit) => hit.speaker);
}

/** Choosing a speaker result filters the recording list by that name. */
async function recordingsWith(speakerName: string) {
    const { recordings } = await queryRecordingsForUser(USER, {
        speaker: speakerName,
        includeTranscript: false,
    });
    return recordings.map((recording) => recording.id);
}

describe("reviewing the speakers of a recording", () => {
    it("reports talk time, playable samples and the recognized speaker", async () => {
        await addProfile("p-ada", "Ada", "voice-ada");
        await seed({
            [A]: ["voice-ada", "Ada (old name)", 1.42],
            [B]: ["voice-new", "Grace", 0.8],
        });

        const review = await getRecordingSpeakersReview(USER, REC);

        expect(review.canEnrollVoiceprint).toBe(true);
        expect(review.speakers).toHaveLength(3);
        expect(await speaker(A)).toMatchObject({
            segmentCount: 2,
            totalDurationMs: 8000,
            hasPlayableSample: true,
            suggestion: {
                profileId: "p-ada",
                name: "Ada",
                voiceprintRef: "voice-ada",
                similarity: 1.42,
            },
        });
        // Known to the voice service only.
        expect(await speaker(B)).toMatchObject({
            suggestion: { profileId: null, name: "Grace" },
        });
        expect((await speaker(C))?.suggestion).toBeNull();
    });

    it("offers no sample when the recording has no audio", async () => {
        await seed({}, "");

        expect((await speaker(A))?.hasPlayableSample).toBe(false);
    });

    it("hides recordings of other users", async () => {
        await seed();

        await expect(
            getRecordingSpeakersReview("user-b", REC),
        ).rejects.toMatchObject({ status: 404 });
        await expect(
            updateRecordingSpeakerReview("user-b", REC, {
                rawLabel: A,
                profileName: "Mallory",
            }),
        ).rejects.toMatchObject({ status: 404 });
        expect(await profiles()).toEqual([]);
    });
});

describe("changing a speaker", () => {
    it("renames in the review, the transcript and the search results", async () => {
        await seed({ [B]: ["voice-new", "Grace", 0.8] });
        expect(await searchedSpeakers("Hopper")).toEqual([]);

        const result = await update({ rawLabel: A, profileName: "Hopper" });

        expect(enrollments).toEqual([
            {
                tr_id: "job-1",
                speaker_label: A,
                speaker_name: "Hopper",
            },
        ]);
        expect(result.speakerMap).toEqual({ [A]: "Hopper", [B]: "Grace" });
        expect(await speaker(A)).toMatchObject({
            matchedProfileName: "Hopper",
            hasVoiceprint: true,
        });
        expect((await spokenBy()).names).toEqual([
            "Hopper",
            "Grace",
            C,
            "Hopper",
        ]);
        expect((await spokenBy()).displayText).toContain("Hopper: First topic");
        expect(await searchedSpeakers("Hopper")).toEqual(["Hopper"]);
        expect(await recordingsWith("Hopper")).toEqual([REC]);

        await update({ rawLabel: A, profileName: "Lovelace" });
        expect(await searchedSpeakers("Lovelace")).toEqual(["Lovelace"]);
        expect(await recordingsWith("Lovelace")).toEqual([REC]);
        expect(await recordingsWith("Hopper")).toEqual([]);
    });

    it("keeps the other recognized names when no names were saved yet", async () => {
        await seed({
            [A]: ["voice-a", "Ada", 1],
            [B]: ["voice-b", "Grace", 1],
        });
        await clients.transcripts.execute(
            "UPDATE transcriptions SET speaker_map = NULL",
        );

        await update({ rawLabel: A, profileName: "Hopper" });

        expect((await spokenBy()).names).toEqual([
            "Hopper",
            "Grace",
            C,
            "Hopper",
        ]);
    });

    it("merges several labels into one saved speaker", async () => {
        await addProfile("p-ada", "Ada", "voice-ada");
        await seed();

        await update({ rawLabels: [A, B], profileId: "p-ada" });

        expect(enrollments.map((item) => item.speaker_label)).toEqual([A, B]);
        expect(
            enrollments.every((item) => item.speaker_id === "voice-ada"),
        ).toBe(true);
        expect((await speaker(A))?.matchedProfileId).toBe("p-ada");
        expect((await speaker(B))?.matchedProfileId).toBe("p-ada");
        expect((await spokenBy()).names).toEqual(["Ada", "Ada", C, "Ada"]);
        expect(await searchedSpeakers("Ada")).toEqual(["Ada"]);
    });

    it("unlinks without falling back to the recognized name, even after a retranscription", async () => {
        const matches: Record<string, [string, string, number]> = {
            [A]: ["voice-ada", "Ada", 1],
        };
        await addProfile("p-ada", "Ada", "voice-ada");
        await seed(matches);
        await update({ rawLabel: A, profileId: "p-ada" });

        await update({ rawLabel: A, profileId: null });

        expect((await spokenBy()).names).toEqual([A, B, C, A]);
        expect(await recordingsWith("Ada")).toEqual([]);

        await persistTranscriptionResult(transcript(matches));
        expect((await spokenBy()).names).toEqual([A, B, C, A]);
        // The saved speaker itself is untouched.
        expect(await profiles()).toEqual([["Ada", "voice-ada"]]);
    });

    it("remembers that a suggestion was turned down", async () => {
        await addProfile("p-ada", "Ada", "voice-ada");
        await seed({ [A]: ["voice-ada", "Ada", 1] });
        expect((await spokenBy()).names[0]).toBe("Ada");

        await update({ rawLabel: A, profileId: null, dismissSuggestion: true });

        expect((await speaker(A))?.suggestion).toBeNull();
        expect((await spokenBy()).names[0]).toBe(A);
        const raw = await getRecordingRawTranscriptReadResponse(USER, REC);
        expect(raw.body.transcript).toMatchObject({ mappedSpeakerCount: 0 });
    });

    it("reuses a saved speaker, and its voiceprint, when its name is typed", async () => {
        await addProfile("p-ada", "Ada", "voice-ada");
        await seed();

        const result = await update({ rawLabel: A, profileName: "Ada" });

        expect(result.profileId).toBe("p-ada");
        expect(enrollments[0].speaker_id).toBe("voice-ada");
        expect(await profiles()).toEqual([["Ada", "voice-ada"]]);

        await update({
            rawLabel: B,
            profileName: "Ada",
            enrollVoiceprint: false,
        });
        expect(await profiles()).toEqual([["Ada", "voice-ada"]]);
    });

    it("keeps a link that was made while a retranscription was saved", async () => {
        await addProfile("p-ada", "Ada", null);
        await seed();
        // Links the label after the existing rows were read and right before
        // they are written back.
        await clients.voiceprints.execute(`
            CREATE TRIGGER link_meanwhile BEFORE INSERT ON recording_speakers
            BEGIN UPDATE recording_speakers SET matched_profile_id = 'p-ada'
            WHERE raw_label = '${A}'; END
        `);
        try {
            await persistTranscriptionResult(transcript());
        } finally {
            await clients.voiceprints.execute("DROP TRIGGER link_meanwhile");
        }

        expect((await speaker(A))?.matchedProfileId).toBe("p-ada");
    });

    it("continues the same voiceprint when registering a second label fails", async () => {
        await seed();
        failEnrollmentFor = B;
        await expect(
            update({ rawLabels: [A, B], profileName: "Ada" }),
        ).rejects.toMatchObject({ code: "VOICEPRINT_UNAVAILABLE" });

        failEnrollmentFor = null;
        await update({ rawLabels: [A, B], profileName: "Ada" });

        // One person, one voiceprint: only the very first call had no id.
        expect(enrollments.map((item) => item.speaker_id)).toEqual([
            undefined,
            "voice-1",
            "voice-1",
        ]);
        expect(await profiles()).toEqual([["Ada", "voice-1"]]);
    });

    it.each([
        ["creating", () => ({ profileName: "Hopper" })],
        ["linking", () => ({ profileId: "p-ada" })],
    ])("saves once the voiceprint shard is unlocked again when %s a speaker", async (_, change) => {
        await addProfile("p-ada", "Ada", "voice-ada");
        await seed();
        const body = { rawLabel: A, enrollVoiceprint: false, ...change() };
        const lock = createClient({
            url: pathToFileURL(layout.voiceprints).href,
        });
        await lock.execute("BEGIN IMMEDIATE");
        try {
            await expect(update(body)).rejects.toThrow();
        } finally {
            await lock.execute("ROLLBACK");
            lock.close();
        }
        // The failed attempt left nothing half done.
        expect(await profiles()).toEqual([["Ada", "voice-ada"]]);
        expect((await speaker(A))?.matchedProfileId).toBeNull();

        const { profileId } = await update(body);

        // Read on a connection that took no part in the writes.
        const fresh = createClient({
            url: pathToFileURL(layout.voiceprints).href,
        });
        try {
            const stored = await fresh.execute({
                sql: `SELECT p.id, p.display_name AS name,
                    (SELECT count(*) FROM speaker_profiles WHERE display_name = p.display_name) AS copies
                    FROM recording_speakers s JOIN speaker_profiles p ON p.id = s.matched_profile_id
                    WHERE s.recording_id = ? AND s.raw_label = ?`,
                args: [REC, A],
            });
            expect(stored.rows).toHaveLength(1);
            expect(stored.rows[0]).toMatchObject({
                id: profileId,
                name: "profileName" in body ? "Hopper" : "Ada",
                copies: 1,
            });
            // No lock is left behind either.
            await fresh.execute("BEGIN IMMEDIATE");
            await fresh.execute("ROLLBACK");
        } finally {
            fresh.close();
        }
        expect(await profiles()).toContainEqual(["Ada", "voice-ada"]);
    });

    it("repairs a transcript that missed a saved link", async () => {
        await addProfile("p-ada", "Ada", null);
        await seed();
        const lock = createClient({
            url: pathToFileURL(layout.transcripts).href,
        });
        await lock.execute("BEGIN IMMEDIATE");
        try {
            await expect(
                update({ rawLabel: A, profileId: "p-ada" }),
            ).rejects.toThrow();
        } finally {
            await lock.execute("ROLLBACK");
            lock.close();
        }
        expect(await speaker(A)).toMatchObject({
            matchedProfileName: "Ada",
            transcriptName: null,
        });

        await update({ rawLabel: A, profileId: "p-ada" });
        expect((await spokenBy()).names[0]).toBe("Ada");
    });

    it("rejects requests that name no known label", async () => {
        await seed();

        await expect(update({ rawLabel: "  " })).rejects.toMatchObject({
            message: "rawLabel is required",
            status: 400,
        });
        await expect(
            update({ rawLabels: [A, "SPEAKER_99"], profileName: "Ada" }),
        ).rejects.toMatchObject({ status: 404 });
        await expect(
            update({ rawLabel: A, profileName: "x".repeat(101) }),
        ).rejects.toMatchObject({ status: 400 });
        await expect(
            update({ rawLabel: A, profileId: "missing" }),
        ).rejects.toMatchObject({
            message: "Speaker profile not found",
            status: 404,
        });
        expect(enrollments).toEqual([]);
        expect(await profiles()).toEqual([]);
    });
});

describe("when the voice service fails", () => {
    it.each([
        [
            "answers with an error",
            () => {
                voiceServiceStatus = 500;
            },
            502,
        ],
        [
            "no longer has the transcription",
            () => {
                voiceServiceStatus = 404;
            },
            404,
        ],
        [
            "cannot be reached",
            () => {
                fixture.voiceServiceUrl = "http://127.0.0.1:1";
            },
            502,
        ],
        [
            "is not configured",
            () => {
                fixture.voiceServiceUrl = null;
            },
            409,
        ],
    ])("changes nothing and allows a manual edit when it %s", async (_, breakIt, status) => {
        await seed();
        breakIt();

        const failure = await update({
            rawLabel: A,
            profileName: "Ada",
        }).catch((error: unknown) => error);

        expect(failure).toMatchObject({
            status,
            code: "VOICEPRINT_UNAVAILABLE",
        });
        expect((failure as Error).message).not.toContain("internal details");
        expect(await profiles()).toEqual([]);

        await update({
            rawLabel: A,
            profileName: "Ada",
            enrollVoiceprint: false,
        });
        expect(await profiles()).toEqual([["Ada", null]]);
        expect((await spokenBy()).names[0]).toBe("Ada");
    });
});

describe("names in the transcript text", () => {
    it("replaces whole labels once", () => {
        const text = "Speaker 1: a\nSpeaker 10: b\nSpeaker 2: c";

        expect(applySpeakerMap(text, { "Speaker 1": "Ada" })).toBe(
            "Ada: a\nSpeaker 10: b\nSpeaker 2: c",
        );
        // A name may itself look like a label, or like a replacement pattern.
        expect(
            applySpeakerMap(text, {
                "Speaker 1": "Speaker 2",
                "Speaker 2": "$& Grace",
                "Speaker 10": "",
            }),
        ).toBe("Speaker 2: a\nSpeaker 10: b\n$& Grace: c");
    });
});

describe("deleting the recording", () => {
    it("is not undone by a late speaker change", async () => {
        await seed({}, "");
        await deleteRecordingForUser(USER, REC);

        await expect(
            update({ rawLabel: A, profileName: "Ada" }),
        ).rejects.toMatchObject({ status: 404 });

        const { applySpeakerProfileToRecording } = await import(
            "@/server/modules/speakers/speaker-review"
        );
        await expect(
            applySpeakerProfileToRecording({
                recordingId: REC,
                rawLabels: [A],
                profile: null,
            }),
        ).rejects.toThrow("Speaker label not found");
        for (const [shard, table] of [
            ["voiceprints", "recording_speakers"],
            ["transcripts", "transcriptions"],
        ] as const) {
            const rows = await clients[shard].execute(`SELECT * FROM ${table}`);
            expect(rows.rows).toHaveLength(0);
        }
    });
});

describe("re-transcribing with vstream", () => {
    it("clears stale recording_speakers rows and speaker metadata from prior VoScript results", async () => {
        await seed();
        const beforeSpeakers = await clients.voiceprints.execute(
            "SELECT raw_label FROM recording_speakers WHERE recording_id = ?",
            [REC],
        );
        expect(beforeSpeakers.rows.length).toBeGreaterThan(0);

        await persistTranscriptionResult({
            userId: USER,
            recordingId: REC,
            providerName: "vstream",
            model: "vstream",
            generateTitle: false,
            result: {
                text: "vstream streaming transcript without speakers",
                detectedLanguage: "en",
            },
        });

        const afterSpeakers = await clients.voiceprints.execute(
            "SELECT raw_label FROM recording_speakers WHERE recording_id = ?",
            [REC],
        );
        expect(afterSpeakers.rows).toHaveLength(0);

        const txRows = await clients.transcripts.execute(
            "SELECT provider, speaker_map, provider_payload, text FROM transcriptions WHERE recording_id = ?",
            [REC],
        );
        expect(txRows.rows).toEqual([
            expect.objectContaining({
                provider: "vstream",
                speaker_map: null,
                provider_payload: null,
                text: "vstream streaming transcript without speakers",
            }),
        ]);
    });
});
