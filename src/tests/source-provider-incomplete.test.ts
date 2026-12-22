import { afterEach, describe, expect, it, vi } from "vitest";
import { DingTalkA1SourceClient } from "@/lib/data-sources/providers/dingtalk-a1";
import { FeishuMinutesSourceClient } from "@/lib/data-sources/providers/feishu-minutes";
import { IflyrecSourceClient } from "@/lib/data-sources/providers/iflyrec";
import { PlaudSourceClient } from "@/lib/data-sources/providers/plaud";
import type {
    ResolvedSourceConnection,
    SourceProvider,
    SourceProviderClient,
} from "@/lib/data-sources/types";

// Providers hide failed detail requests and return what they have. The sync
// needs to know, or it would take the gap for the final answer.
const START = 1_760_000_000_000;
const link = "https://files.example.test";

const CASES: Array<{
    provider: SourceProvider;
    authMode: ResolvedSourceConnection["authMode"];
    secrets: Record<string, string>;
    create: (connection: ResolvedSourceConnection) => SourceProviderClient;
    replies: Record<string, unknown>;
    details: string[];
}> = [
    {
        provider: "plaud",
        authMode: "bearer",
        secrets: { bearerToken: "fake" },
        create: (connection) => new PlaudSourceClient(connection),
        replies: {
            "/file/simple/web": {
                data_file_list: [
                    {
                        duration: 1000,
                        end_time: START + 1000,
                        file_md5: "x",
                        filename: "note",
                        filesize: 1,
                        id: "r1",
                        serial_number: "sn",
                        start_time: START,
                        version_ms: 1,
                    },
                ],
                status: 0,
            },
            "/ai/transsumm/": { data_result: [], status: 0 },
            "/file/detail/": {
                data: {
                    content_list: [
                        {
                            data_link: `${link}/transcript`,
                            data_type: "transaction",
                        },
                        {
                            data_link: `${link}/summary`,
                            data_type: "auto_sum_note",
                        },
                    ],
                },
                status: 0,
            },
            "/transcript": [
                {
                    content: "hi",
                    end_time: 1,
                    speaker: "A",
                    start_time: 0,
                },
            ],
            "/summary": "summary",
        },
        details: ["/ai/transsumm/", "/file/detail/", "/transcript", "/summary"],
    },
    {
        provider: "feishu-minutes",
        authMode: "oauth-device-flow",
        secrets: { userAccessToken: "fake" },
        create: (connection) => new FeishuMinutesSourceClient(connection),
        replies: {
            "/meetings/search": { code: 0, data: { items: [{ id: "r1" }] } },
            "/recording": {
                code: 0,
                data: { url: "https://example.feishu.cn/minutes/token1" },
            },
            "/media": { code: 0, data: {} },
            "/artifacts": { code: 0, data: { summary: "summary" } },
            "/transcript": "A: hi",
            "/minutes/": { code: 0, data: { title: "note" } },
            "/meetings/": { code: 0, data: { start_time: START } },
        },
        details: ["/artifacts", "/transcript", "/minutes/"],
    },
    {
        provider: "dingtalk-a1",
        authMode: "device-signin",
        secrets: { deviceCredential: "fake" },
        create: (connection) => new DingTalkA1SourceClient(connection),
        replies: {
            getConversationList: {
                data: { items: [{ startTime: START, uuid: "r1" }] },
            },
            queryPlayInfo: {},
            queryMeetingBrief: { fullTextSummary: "summary" },
            "uuid=r1": { data: {} },
        },
        details: ["queryMeetingBrief", "uuid=r1"],
    },
    {
        provider: "iflyrec",
        authMode: "session-header",
        secrets: { sessionId: "fake" },
        create: (connection) => new IflyrecSourceClient(connection),
        replies: {
            recentOperationFiles: {
                biz: {
                    hjList: [
                        {
                            createTime: START,
                            orderId: "r1",
                            originAudioId: "a1",
                        },
                    ],
                },
            },
            r1: { biz: null },
        },
        details: ["r1"],
    },
];

describe.each(CASES)("$provider detail requests", (source) => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    async function isIncomplete(failing: string | null) {
        vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
            const url = String(input);
            const key = Object.keys(source.replies).find((part) =>
                url.includes(part),
            );
            if (!key || key === failing) {
                return new Response("{}", { status: 404 });
            }
            const reply = source.replies[key];
            return new Response(
                typeof reply === "string" ? reply : JSON.stringify(reply),
            );
        });
        const recordings = await source
            .create({
                authMode: source.authMode,
                baseUrl: "https://source.example.test",
                config: { bizId: "tjzs" },
                enabled: true,
                lastSync: null,
                provider: source.provider,
                secrets: source.secrets,
                userId: "user-1",
            })
            .listRecordings();
        expect(recordings).toHaveLength(1);
        return recordings[0].artifacts?.incomplete;
    }

    it("reports a full answer as complete", async () => {
        expect(await isIncomplete(null)).toBe(false);
    });

    it.each(source.details)("reports a gap when %s fails", async (failing) => {
        expect(await isIncomplete(failing)).toBe(true);
    });
});
