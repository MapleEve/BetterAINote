import { beforeEach, describe, expect, it, type Mock, vi } from "vitest";

vi.mock("@/db", () => ({
    db: {
        select: vi.fn(),
    },
}));

vi.mock("@/lib/auth", () => ({
    auth: {
        api: {
            getSession: vi.fn(),
        },
    },
}));

import { GET as GETSourceReport } from "@/app/api/recordings/[id]/source-report/route";
import { db } from "@/db";
import { auth } from "@/lib/auth";

function makeRequest(url: string) {
    return new Request(url, { method: "GET" });
}

function makeParams(id: string) {
    return { params: Promise.resolve({ id }) };
}

const WORKER_SOURCE_ACTIONS = {
    openSource: {
        available: false,
        url: null,
        reason: "source-open-unavailable",
    },
    repullSource: {
        available: true,
        reason: null,
    },
};

const IDLE_REPULL = {
    state: "idle",
    startedAt: null,
    finishedAt: null,
    reason: null,
};

describe("source-report route", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        (auth.api.getSession as unknown as Mock).mockResolvedValue({
            user: { id: "user-1" },
        });
    });

    it("returns 404 when the recording does not belong to the user", async () => {
        (db.select as Mock).mockReturnValueOnce({
            from: vi.fn().mockReturnValue({
                where: vi.fn().mockReturnValue({
                    limit: vi.fn().mockResolvedValue([]),
                }),
            }),
        });

        const response = await GETSourceReport(
            makeRequest("http://localhost/api/recordings/rec-1/source-report"),
            makeParams("rec-1"),
        );

        expect(response.status).toBe(404);
        expect(response.headers.get("Cache-Control")).toBe("private, no-store");
        await expect(response.json()).resolves.toEqual({
            error: "Recording not found",
        });
    });

    it("returns TicNote official transcript, summary, and detail through the read-only source-report chain", async () => {
        (db.select as Mock)
            .mockReturnValueOnce({
                from: vi.fn().mockReturnValue({
                    where: vi.fn().mockReturnValue({
                        limit: vi.fn().mockResolvedValue([
                            {
                                id: "rec-1",
                                sourceProvider: "ticnote",
                                filename: "Customer Call",
                            },
                        ]),
                    }),
                }),
            })
            .mockReturnValueOnce({
                from: vi.fn().mockReturnValue({
                    where: vi.fn().mockResolvedValue([
                        {
                            artifactType: "official-transcript",
                            textContent:
                                "SPEAKER_00: Hello\n\nSPEAKER_01: Hi there",
                            payload: {
                                segments: [
                                    {
                                        speaker: "SPEAKER_00",
                                        startMs: 0,
                                        endMs: 1200,
                                        text: "Hello",
                                    },
                                    {
                                        speaker: "SPEAKER_01",
                                        startMs: 1200,
                                        endMs: 2400,
                                        text: "Hi there",
                                    },
                                ],
                            },
                        },
                        {
                            artifactType: "official-summary",
                            markdownContent: "# Summary\n- Follow up",
                        },
                        {
                            artifactType: "official-detail",
                            payload: {
                                ["ti" + "tle"]: "Customer Call",
                                provider: "ticnote",
                                language: "zh",
                            },
                        },
                    ]),
                }),
            });

        const response = await GETSourceReport(
            makeRequest("http://localhost/api/recordings/rec-1/source-report"),
            makeParams("rec-1"),
        );

        expect(response.status).toBe(200);
        expect(response.headers.get("Cache-Control")).toBe("private, no-store");

        await expect(response.json()).resolves.toEqual({
            sourceProvider: "ticnote",
            filename: "Customer Call",
            source: {
                provider: "ticnote",
                name: "Customer Call",
            },
            availableSections: ["transcript", "summary", "detail"],
            transcriptReady: true,
            summaryReady: true,
            transcript: {
                text: "SPEAKER_00: Hello\n\nSPEAKER_01: Hi there",
                segmentCount: 2,
                segments: [
                    {
                        speaker: "SPEAKER_00",
                        startMs: 0,
                        endMs: 1200,
                        text: "Hello",
                    },
                    {
                        speaker: "SPEAKER_01",
                        startMs: 1200,
                        endMs: 2400,
                        text: "Hi there",
                    },
                ],
            },
            summaryMarkdown: "# Summary\n- Follow up",
            detail: {
                provider: "ticnote",
                status: "synced",
                sections: ["transcript", "summary", "detail"],
                language: "zh",
            },
            sourceActions: WORKER_SOURCE_ACTIONS,
            sourceUpdatedAt: null,
            repull: IDLE_REPULL,
        });
    });

    it("builds source transcript text from segments when stored text has missing speaker labels", async () => {
        (db.select as Mock)
            .mockReturnValueOnce({
                from: vi.fn().mockReturnValue({
                    where: vi.fn().mockReturnValue({
                        limit: vi.fn().mockResolvedValue([
                            {
                                id: "rec-missing-speaker",
                                sourceProvider: "plaud",
                                filename: "Planning Call",
                            },
                        ]),
                    }),
                }),
            })
            .mockReturnValueOnce({
                from: vi.fn().mockReturnValue({
                    where: vi.fn().mockResolvedValue([
                        {
                            artifactType: "official-transcript",
                            textContent: "undefined: stale transcript text",
                            payload: {
                                segments: [
                                    {
                                        startMs: 0,
                                        endMs: 1200,
                                        text: "Clean transcript text",
                                    },
                                ],
                            },
                        },
                    ]),
                }),
            });

        const response = await GETSourceReport(
            makeRequest(
                "http://localhost/api/recordings/rec-missing-speaker/source-report",
            ),
            makeParams("rec-missing-speaker"),
        );

        expect(response.status).toBe(200);

        await expect(response.json()).resolves.toMatchObject({
            transcript: {
                text: "Speaker 1: Clean transcript text",
                segmentCount: 1,
                segments: [
                    {
                        speaker: "Speaker 1",
                        startMs: 0,
                        endMs: 1200,
                        text: "Clean transcript text",
                    },
                ],
            },
        });
    });

    it("returns DingTalk A1 official transcript, summary, and detail through the read-only source-report chain", async () => {
        (db.select as Mock)
            .mockReturnValueOnce({
                from: vi.fn().mockReturnValue({
                    where: vi.fn().mockReturnValue({
                        limit: vi.fn().mockResolvedValue([
                            {
                                id: "rec-dt-1",
                                sourceProvider: "dingtalk-a1",
                                filename: "Weekly Sync",
                            },
                        ]),
                    }),
                }),
            })
            .mockReturnValueOnce({
                from: vi.fn().mockReturnValue({
                    where: vi.fn().mockResolvedValue([
                        {
                            artifactType: "official-transcript",
                            textContent:
                                "Maple: 大家好\n\nSPEAKER_01: 继续同步一下",
                            payload: {
                                segments: [
                                    {
                                        speaker: "Maple",
                                        startMs: 0,
                                        endMs: 1800,
                                        text: "大家好",
                                    },
                                    {
                                        speaker: "SPEAKER_01",
                                        startMs: 1800,
                                        endMs: 4200,
                                        text: "继续同步一下",
                                    },
                                ],
                            },
                        },
                        {
                            artifactType: "official-summary",
                            markdownContent: "# 会议简报\n- 跟进事项",
                        },
                        {
                            artifactType: "official-detail",
                            payload: {
                                detail: { uuid: "dt-1" },
                                playInfo: {
                                    pcAudioUrl:
                                        "https://vod-shanji.dingtalk.com/audio-1.mp3",
                                },
                                meetingBrief: {
                                    fullTextSummary: "# 会议简报\n- 跟进事项",
                                },
                            },
                        },
                    ]),
                }),
            });

        const response = await GETSourceReport(
            makeRequest(
                "http://localhost/api/recordings/rec-dt-1/source-report",
            ),
            makeParams("rec-dt-1"),
        );

        expect(response.status).toBe(200);
        expect(response.headers.get("Cache-Control")).toBe("private, no-store");

        await expect(response.json()).resolves.toEqual({
            sourceProvider: "dingtalk-a1",
            filename: "Weekly Sync",
            source: {
                provider: "dingtalk-a1",
                name: "Weekly Sync",
            },
            availableSections: ["transcript", "summary", "detail"],
            transcriptReady: true,
            summaryReady: true,
            transcript: {
                text: "Maple: 大家好\n\nSPEAKER_01: 继续同步一下",
                segmentCount: 2,
                segments: [
                    {
                        speaker: "Maple",
                        startMs: 0,
                        endMs: 1800,
                        text: "大家好",
                    },
                    {
                        speaker: "SPEAKER_01",
                        startMs: 1800,
                        endMs: 4200,
                        text: "继续同步一下",
                    },
                ],
            },
            summaryMarkdown: "# 会议简报\n- 跟进事项",
            detail: {
                provider: "dingtalk-a1",
                status: "synced",
                sections: ["transcript", "summary", "detail"],
            },
            sourceActions: WORKER_SOURCE_ACTIONS,
            sourceUpdatedAt: null,
            repull: IDLE_REPULL,
        });
    });

    it("returns Feishu Minutes official transcript, summary, and detail through the read-only source-report chain", async () => {
        (db.select as Mock)
            .mockReturnValueOnce({
                from: vi.fn().mockReturnValue({
                    where: vi.fn().mockReturnValue({
                        limit: vi.fn().mockResolvedValue([
                            {
                                id: "rec-fs-1",
                                sourceProvider: "feishu-minutes",
                                filename: "Weekly Review Notes",
                            },
                        ]),
                    }),
                }),
            })
            .mockReturnValueOnce({
                from: vi.fn().mockReturnValue({
                    where: vi.fn().mockResolvedValue([
                        {
                            artifactType: "official-transcript",
                            textContent:
                                "SPEAKER_1 00:00 Hello\nSPEAKER_2 00:03 Follow up",
                            payload: null,
                        },
                        {
                            artifactType: "official-summary",
                            markdownContent: "# Summary\n- Action item",
                        },
                        {
                            artifactType: "official-detail",
                            payload: {
                                minuteToken: "min-1",
                                meeting: {
                                    id: "meeting-1",
                                    ["to" + "pic"]: "Weekly Review",
                                },
                                recording: { duration: 62 },
                            },
                        },
                    ]),
                }),
            });

        const response = await GETSourceReport(
            makeRequest(
                "http://localhost/api/recordings/rec-fs-1/source-report",
            ),
            makeParams("rec-fs-1"),
        );

        expect(response.status).toBe(200);
        expect(response.headers.get("Cache-Control")).toBe("private, no-store");

        await expect(response.json()).resolves.toEqual({
            sourceProvider: "feishu-minutes",
            filename: "Weekly Review Notes",
            source: {
                provider: "feishu-minutes",
                name: "Weekly Review Notes",
            },
            availableSections: ["transcript", "summary", "detail"],
            transcriptReady: true,
            summaryReady: true,
            transcript: {
                text: "SPEAKER_1 00:00 Hello\nSPEAKER_2 00:03 Follow up",
                segmentCount: 0,
                segments: [],
            },
            summaryMarkdown: "# Summary\n- Action item",
            detail: {
                provider: "feishu-minutes",
                status: "synced",
                sections: ["transcript", "summary", "detail"],
            },
            sourceActions: WORKER_SOURCE_ACTIONS,
            sourceUpdatedAt: null,
            repull: IDLE_REPULL,
        });
    });

    it("normalizes Plaud JSON summary artifacts into readable markdown", async () => {
        (db.select as Mock)
            .mockReturnValueOnce({
                from: vi.fn().mockReturnValue({
                    where: vi.fn().mockReturnValue({
                        limit: vi.fn().mockResolvedValue([
                            {
                                id: "rec-plaud-summary",
                                sourceProvider: "plaud",
                                filename: "Planning Notes",
                            },
                        ]),
                    }),
                }),
            })
            .mockReturnValueOnce({
                from: vi.fn().mockReturnValue({
                    where: vi.fn().mockResolvedValue([
                        {
                            artifactType: "official-summary",
                            markdownContent: JSON.stringify({
                                ai_content: "## Summary\n- Follow up",
                                category: "meeting",
                            }),
                        },
                    ]),
                }),
            });

        const response = await GETSourceReport(
            makeRequest(
                "http://localhost/api/recordings/rec-plaud-summary/source-report",
            ),
            makeParams("rec-plaud-summary"),
        );

        expect(response.status).toBe(200);

        const body = await response.json();
        expect(body.summaryMarkdown).toBe("## Summary\n- Follow up");
        expect(JSON.stringify(body)).not.toContain("ai_content");
        expect(JSON.stringify(body)).not.toContain('"category"');
    });

    it("returns only sanitized safe source-page links for open-source actions", async () => {
        (db.select as Mock)
            .mockReturnValueOnce({
                from: vi.fn().mockReturnValue({
                    where: vi.fn().mockReturnValue({
                        limit: vi.fn().mockResolvedValue([
                            {
                                id: "rec-safe-open",
                                sourceProvider: "feishu-minutes",
                                filename: "Safe Source Link",
                                sourceMetadata: {
                                    recording: {
                                        minute_url:
                                            "https://meetings.feishu.cn/minutes/min-safe?token=secret#fragment",
                                        mediaUrl:
                                            "https://files.example.test/audio.mp4?signature=secret",
                                    },
                                },
                            },
                        ]),
                    }),
                }),
            })
            .mockReturnValueOnce({
                from: vi.fn().mockReturnValue({
                    where: vi.fn().mockResolvedValue([
                        {
                            artifactType: "official-detail",
                            provider: "feishu-minutes",
                            payload: {
                                mediaUrl:
                                    "https://files.example.test/detail-audio.mp4?signature=secret",
                                signedUrl:
                                    "https://files.example.test/private?signature=secret",
                            },
                        },
                    ]),
                }),
            });

        const response = await GETSourceReport(
            makeRequest(
                "http://localhost/api/recordings/rec-safe-open/source-report",
            ),
            makeParams("rec-safe-open"),
        );

        expect(response.status).toBe(200);

        const body = await response.json();
        const serialized = JSON.stringify(body);

        expect(body.sourceActions).toEqual({
            openSource: {
                available: true,
                url: "https://meetings.feishu.cn/minutes/min-safe",
                reason: null,
            },
            repullSource: {
                available: true,
                reason: null,
            },
        });
        expect(serialized).not.toContain("token=secret");
        expect(serialized).not.toContain("fragment");
        expect(serialized).not.toContain("signature=secret");
        expect(serialized).not.toContain("files.example.test");
    });

    it("does not expose sensitive provider detail fields or values", async () => {
        const sensitivePayload = {
            provider: "ticnote",
            language: "zh",
            ["rec" + "ording" + "Id"]: "upstream-secret-rec",
            ["org" + "Id"]: "secret-org",
            ["ti" + "tle"]: "Private Meeting Name",
            ["to" + "pic"]: "Private Roadmap",
            ["sig" + "ned" + "Url"]:
                "https://files.example.test/private?signature=secret",
            ["media" + "Url"]: "https://media.example.test/audio",
            headers: {
                Authorization: "Bearer secret-token",
                Cookie: "session=secret-cookie",
            },
            nested: {
                user: "secret-user",
                providerDetail: { raw: "raw-provider-detail" },
            },
        };

        (db.select as Mock)
            .mockReturnValueOnce({
                from: vi.fn().mockReturnValue({
                    where: vi.fn().mockReturnValue({
                        limit: vi.fn().mockResolvedValue([
                            {
                                id: "rec-sensitive",
                                sourceProvider: "ticnote",
                                filename: "Private Meeting Name",
                                startTime: new Date("2026-04-22T06:00:00.000Z"),
                            },
                        ]),
                    }),
                }),
            })
            .mockReturnValueOnce({
                from: vi.fn().mockReturnValue({
                    where: vi.fn().mockResolvedValue([
                        {
                            artifactType: "official-detail",
                            provider: "ticnote",
                            payload: sensitivePayload,
                            createdAt: new Date("2026-04-23T10:00:00.000Z"),
                            updatedAt: new Date("2026-04-23T10:05:00.000Z"),
                        },
                        {
                            artifactType: "official-summary",
                            provider: "ticnote",
                            markdownContent: "Summary",
                            createdAt: new Date("2026-04-23T10:00:00.000Z"),
                            updatedAt: new Date("2026-04-24T08:00:00.000Z"),
                        },
                    ]),
                }),
            });

        const response = await GETSourceReport(
            makeRequest(
                "http://localhost/api/recordings/rec-sensitive/source-report",
            ),
            makeParams("rec-sensitive"),
        );

        expect(response.status).toBe(200);

        const body = await response.json();
        const serialized = JSON.stringify(body);

        expect(body.detail).toEqual({
            provider: "ticnote",
            status: "synced",
            sections: ["summary", "detail"],
            language: "zh",
            recordedAt: "2026-04-22T06:00:00.000Z",
            updatedAt: "2026-04-24T08:00:00.000Z",
        });
        expect(body.sourceUpdatedAt).toBe("2026-04-24T08:00:00.000Z");
        expect(body.sourceActions).toEqual(WORKER_SOURCE_ACTIONS);
        expect(serialized).not.toContain("upstream-secret-rec");
        expect(serialized).not.toContain("secret-org");
        expect(serialized).not.toContain("Private Roadmap");
        expect(serialized).not.toContain(
            "https://files.example.test/private?signature=secret",
        );
        expect(serialized).not.toContain("https://media.example.test/audio");
        expect(serialized).not.toContain("secret-token");
        expect(serialized).not.toContain("secret-cookie");
        expect(serialized).not.toContain("secret-user");
        expect(serialized).not.toContain("raw-provider-detail");
    });
});
