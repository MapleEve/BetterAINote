import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    dismissTranscriptionRun,
    isTranscriptionRunDismissed,
    parseDismissedTranscriptionRuns,
} from "@/features/dashboard/retranscription-dismissals";
import {
    noteEarlierTranscripts,
    replacedTranscript,
} from "@/features/dashboard/retranscription-runs";
import { formatTimeAgo } from "@/lib/format-date";
import { translate, type UiLanguage } from "@/lib/i18n";
import {
    getRetranscriptionBannerCopy,
    getTranscriptionFailureText,
} from "@/lib/transcription/job-display";
import {
    arePublicTranscriptionJobsEqual,
    normalizePublicTranscriptionJob,
    TRANSCRIPTION_FAILURE_REASONS,
} from "@/lib/transcription/job-state";
import {
    classifyTranscriptionFailure,
    serializePublicTranscriptionJob,
} from "@/lib/transcription/public-job";

const LANGUAGES: UiLanguage[] = ["zh-CN", "en"];

describe("transcription failure reasons", () => {
    it.each([
        [
            { lastError: "anything", submissionState: "uncertain" },
            "result-unknown",
        ],
        [
            { lastError: "No private transcription service URL configured" },
            "not-configured",
        ],
        [
            {
                lastError:
                    "Failed to download file from local storage: ENOENT: /private/a.wav",
            },
            "audio-unavailable",
        ],
        [
            { lastError: "SQLITE_BUSY", remoteStatus: "completed" },
            "save-failed",
        ],
        [
            { lastError: "Voice-transcribe submit failed (401): no" },
            "unauthorized",
        ],
        [{ lastError: "413 Payload too large" }, "rejected"],
        [
            { lastError: "Voice-transcribe submit failed (503): down" },
            "service-unreachable",
        ],
        [
            { lastError: "Voice-transcribe submit failed (500): oops" },
            "service-failed",
        ],
        [
            { lastError: "Unable to connect. Is the computer able to access" },
            "service-unreachable",
        ],
        // The service answered, so its own "timeout" is not a lost connection.
        [
            { lastError: "GPU timeout", providerJobId: "remote-1" },
            "service-failed",
        ],
        [
            { lastError: "401 Client Error: model", providerJobId: "remote-1" },
            "service-failed",
        ],
        [
            {
                lastError: "Voice-transcribe job polling failed (401): no",
                providerJobId: "remote-1",
            },
            "unauthorized",
        ],
        [
            {
                lastError: "Unable to connect. Is the computer able to access",
                providerJobId: "remote-1",
            },
            "service-unreachable",
        ],
        [
            {
                lastError:
                    "Private transcription job is missing its remote job id or base URL",
                providerJobId: "remote-1",
            },
            "not-configured",
        ],
        [{ lastError: null }, "unknown"],
    ])("classifies %o as %s", (job, reason) => {
        expect(classifyTranscriptionFailure(job)).toBe(reason);
    });

    it("never sends the stored error text", () => {
        const job = serializePublicTranscriptionJob({
            status: "failed",
            lastError: "upstream token=secret",
            providerJobId: "remote-1",
            requestedAt: new Date("2026-05-01T00:00:00.000Z"),
            completedAt: new Date("2026-05-01T00:01:00.000Z"),
        });
        expect(job).toEqual({
            status: "failed",
            remoteStatus: null,
            requestedAt: "2026-05-01T00:00:00.000Z",
            completedAt: "2026-05-01T00:01:00.000Z",
            failureReason: "service-failed",
        });
        expect(normalizePublicTranscriptionJob(job)).toEqual(job);
        expect(
            normalizePublicTranscriptionJob({
                ...job,
                failureReason: "upstream text",
            })?.failureReason,
        ).toBe("unknown");
    });

    it("treats another run of the same recording as a different job", () => {
        const run = { status: "succeeded", remoteStatus: null } as const;
        expect(
            arePublicTranscriptionJobsEqual(
                { ...run, requestedAt: "a" },
                { ...run, requestedAt: "b" },
            ),
        ).toBe(false);
    });

    it.each(
        LANGUAGES,
    )("has readable text for every reason in %s", (language) => {
        const t = (key: string, values?: Record<string, string | number>) =>
            translate(language, key, values);
        for (const reason of [
            ...TRANSCRIPTION_FAILURE_REASONS,
            "not-submitted",
        ]) {
            const text = getTranscriptionFailureText(t, reason, false);
            expect(text).not.toContain("transcriptionFailure");
            expect(text).not.toContain("recordingDetail");
            const kept = getTranscriptionFailureText(t, reason, true);
            // A half-saved result may have replaced the transcript already.
            if (reason === "save-failed") expect(kept).toBe(text);
            else expect(kept).toContain(text);
        }
        expect(
            t("recordingDetail.retx.runningDescription", { stage: "STAGE" }),
        ).toMatch(/^STAGE · (?!.*%)/);
    });
});

describe("dismissed transcription outcomes", () => {
    it("remembers one run per recording and shows the next one", () => {
        const first = { requestedAt: "2026-05-01T00:00:00.000Z" };
        const next = { requestedAt: "2026-05-02T00:00:00.000Z" };
        const stored = JSON.stringify(
            dismissTranscriptionRun({}, "rec-1", first),
        );
        const runs = parseDismissedTranscriptionRuns(stored);

        expect(isTranscriptionRunDismissed(runs, "rec-1", first)).toBe(true);
        expect(isTranscriptionRunDismissed(runs, "rec-1", next)).toBe(false);
        expect(isTranscriptionRunDismissed(runs, "rec-2", first)).toBe(false);
        expect(isTranscriptionRunDismissed(runs, "rec-1", undefined)).toBe(
            false,
        );
        expect(dismissTranscriptionRun(runs, "rec-1", undefined)).toBe(runs);
    });

    it.each([
        null,
        "",
        "{",
        "[]",
        "3",
        '{"rec-1":5}',
    ])("ignores unusable storage %s", (stored) => {
        expect(parseDismissedTranscriptionRuns(stored)).toEqual({});
    });
});

describe("formatTimeAgo", () => {
    const now = new Date("2026-05-10T12:00:00.000Z");
    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(now);
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it("states the real age in both languages", () => {
        const ago = (minutes: number) => new Date(+now - minutes * 60_000);
        const zh = (minutes: number) =>
            formatTimeAgo(ago(minutes), "zh-CN", "刚刚");
        const en = (minutes: number) =>
            formatTimeAgo(ago(minutes), "en", "just now");

        expect([zh(0.5), zh(5), zh(180), zh(2880)]).toEqual([
            "刚刚",
            "5 分钟前",
            "3 小时前",
            "2 天前",
        ]);
        expect([en(-3), en(1), en(180), en(1440)]).toEqual([
            "just now",
            "1 minute ago",
            "3 hours ago",
            "1 day ago",
        ]);
        expect(zh(60 * 24 * 8)).toMatch(/^2026\/05\/02 /);
        expect(formatTimeAgo("not a date", "en", "just now")).toBe("");
    });
});

describe("transcription banner", () => {
    const copy = (
        language: UiLanguage,
        state: "completed" | "failed" | "queued" | "running",
        hasTranscript: boolean,
    ) =>
        getRetranscriptionBannerCopy(
            (key, values) => translate(language, key, values),
            {
                failureReason: "service-failed",
                hasTranscript,
                job: { remoteStatus: "transcribing", status: "processing" },
                state,
            },
        );

    it("speaks of a new run only when there is an earlier transcript", () => {
        expect(copy("zh-CN", "running", true).title).toBe("正在重新转写");
        expect(copy("zh-CN", "running", true).description).toContain(
            "当前结果仍可阅读",
        );
        expect(copy("zh-CN", "failed", true).title).toBe("本次重新转写失败");
        expect(copy("zh-CN", "failed", true).description).toContain("原稿");

        expect(copy("zh-CN", "completed", true)).toEqual({
            description: "逐字稿已更新；说话人命名沿用，请核对。",
            title: "重新转写完成",
        });

        expect(copy("zh-CN", "running", false).title).toBe("正在转写");
        expect(copy("zh-CN", "failed", false).title).toBe("转写失败");
        expect(copy("zh-CN", "completed", false)).toEqual({
            description: "逐字稿已生成。",
            title: "转写完成",
        });
    });

    it.each([
        "zh-CN",
        "en",
    ] as const)("only names what a finished run changed (%s)", (language) => {
        for (const again of [true, false]) {
            expect(copy(language, "completed", again).description).not.toMatch(
                /摘要|summary/i,
            );
        }
    });

    it("remembers whether a run started with a transcript", () => {
        const isActive = (job: { status: string }) =>
            job.status !== "succeeded";
        const run = (status: string, requestedAt = "t1") =>
            new Map([["A", { requestedAt, status }]]);
        const started = noteEarlierTranscripts(
            {},
            run("processing"),
            isActive,
            () => false,
        );
        // The transcript can be there before the run is reported as finished.
        const later = noteEarlierTranscripts(
            started,
            run("processing"),
            isActive,
            () => true,
        );
        expect(later).toBe(started);
        expect(replacedTranscript(later, "A", { requestedAt: "t1" })).toBe(
            false,
        );
        // What was noted stands, whatever the recording has by now.
        expect(
            replacedTranscript(later, "A", { requestedAt: "t1" }, true),
        ).toBe(false);

        const again = noteEarlierTranscripts(
            later,
            run("pending", "t2"),
            isActive,
            () => true,
        );
        expect(replacedTranscript(again, "A", { requestedAt: "t2" })).toBe(
            true,
        );
        // Finished before this page saw it: not known, so nothing is claimed.
        const unseen = noteEarlierTranscripts(
            {},
            run("succeeded"),
            isActive,
            () => true,
        );
        expect(replacedTranscript(unseen, "A", { requestedAt: "t1" })).toBe(
            false,
        );
    });

    it.each([
        "completed",
        "failed",
        "queued",
        "running",
    ] as const)("assumes no earlier transcript in a first run that is %s", (state) => {
        const zh = copy("zh-CN", state, false);
        expect(`${zh.title}${zh.description}`).not.toMatch(
            /重新转写|当前结果|当前转写|原稿/,
        );
        const en = copy("en", state, false);
        expect(`${en.title}${en.description}`).not.toMatch(
            /re-?transcri|current result|current transcript|kept|existing/i,
        );
    });
});
