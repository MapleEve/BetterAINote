import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
    arePublicTranscriptionJobsEqual,
    normalizePublicTranscriptionJob,
    resolveTranscriptionState,
} from "@/lib/transcription/job-state";

const ROOT = path.join(process.cwd(), "src");

function readSource(relativePath: string) {
    return readFileSync(path.join(ROOT, relativePath), "utf8");
}

describe("dashboard transcription polling", () => {
    it("does not treat an existing transcript as complete while the job is still active", () => {
        const result = resolveTranscriptionState({
            transcript: {
                text: "old transcript",
                detectedLanguage: null,
                transcriptionType: null,
                speakerMap: null,
                segments: null,
            },
            job: {
                status: "submitted",
                remoteStatus: "transcribing",
            },
        });

        expect(result).toEqual({
            state: "active",
            transcript: {
                text: "old transcript",
                detectedLanguage: null,
                transcriptionType: null,
                speakerMap: null,
                segments: null,
            },
            job: {
                status: "submitted",
                remoteStatus: "transcribing",
            },
        });
    });

    it("treats a transcript as complete once the job is no longer active", () => {
        const result = resolveTranscriptionState({
            transcript: {
                text: "new transcript",
                detectedLanguage: "zh",
                transcriptionType: "private",
                speakerMap: null,
                segments: null,
            },
            job: {
                status: "succeeded",
                remoteStatus: null,
            },
        });

        expect(result).toMatchObject({
            state: "completed",
            transcript: {
                text: "new transcript",
                detectedLanguage: "zh",
            },
            job: {
                status: "succeeded",
                remoteStatus: null,
            },
        });
    });

    it("keeps an old transcript visible while failed remains the lifecycle state", () => {
        const result = resolveTranscriptionState({
            transcript: {
                text: "preserved transcript",
                detectedLanguage: "en",
                transcriptionType: "private",
                speakerMap: null,
                segments: null,
            },
            job: { status: "failed", remoteStatus: "failed" },
        });

        expect(result).toMatchObject({
            state: "failed",
            transcript: { text: "preserved transcript" },
            job: { status: "failed" },
        });
    });

    it("normalizes public job snapshots to status and whitelisted remote status only", () => {
        expect(
            normalizePublicTranscriptionJob({
                status: "submitted",
                remoteStatus: "transcribing",
                providerJobId: "must-not-escape",
                lastError: "must-not-escape",
            }),
        ).toEqual({ status: "submitted", remoteStatus: "transcribing" });
        expect(
            normalizePublicTranscriptionJob({
                status: "processing",
                remoteStatus: "provider-private-state",
            }),
        ).toEqual({ status: "processing", remoteStatus: null });
    });

    it("compares job snapshots without terminal-state update churn", () => {
        expect(
            arePublicTranscriptionJobsEqual(
                {
                    status: "failed",
                    remoteStatus: "failed",
                },
                {
                    status: "failed",
                    remoteStatus: "failed",
                },
            ),
        ).toBe(true);
        expect(
            arePublicTranscriptionJobsEqual(
                {
                    status: "failed",
                    remoteStatus: "failed",
                },
                {
                    status: "succeeded",
                    remoteStatus: "completed",
                },
            ),
        ).toBe(false);
    });

    it("keeps lazy transcript loading state updates idempotent", () => {
        const workstation = readSource("features/dashboard/workstation.tsx");

        expect(workstation).toContain("loadingTranscriptIdsRef");
        expect(workstation).toContain("const isTranscriptLoading");
        expect(workstation).toContain("if (previous.has(recordingId))");
        expect(workstation).toContain("if (!previous.has(recordingId))");
        expect(workstation).toContain("hasTranscriptContent");
        expect(workstation).toContain("segments?.some");
        expect(workstation).toContain("return previous;");
    });

    it("wires active jobs through the real polling route with idempotent terminal updates", () => {
        const workstation = readSource("features/dashboard/workstation.tsx");

        expect(workstation).toContain("activeTranscriptionRecordingIdsKey");
        expect(workstation).toContain("transcriptionPollsRef");
        expect(workstation).toContain("pollRecordingTranscription(");
        expect(workstation).toContain("arePublicTranscriptionJobsEqual(");
        expect(workstation).toContain("setRecordingRetxState(");
        expect(workstation).toContain(
            "if (areTranscriptionsEqual(current, merged))",
        );
    });

    it("does not report a status-request failure as a failed job", () => {
        const standalone = readSource("features/recordings/workstation.tsx");
        const standaloneCatch = standalone.slice(
            standalone.indexOf("void pollRecordingTranscription(recording.id"),
        );
        const standaloneCatchBlock = standaloneCatch.slice(
            standaloneCatch.indexOf("}).catch(() => {"),
            standaloneCatch.indexOf("return () => {"),
        );
        expect(standaloneCatchBlock).toContain("job: null");
        expect(standaloneCatchBlock).not.toContain('status: "failed"');
        expect(standaloneCatchBlock).toContain(
            'toast.error(t("transcription.statusUnavailable"))',
        );
        expect(standalone).toContain(
            "setTranscriptionPollEpoch((epoch) => epoch + 1)",
        );
        expect(standalone).toContain(
            "if (transcriptionJobActive || transcriptionSubmitting) {",
        );

        const dashboard = readSource("features/dashboard/workstation.tsx");
        const dashboardCatch = dashboard.slice(
            dashboard.indexOf("void pollRecordingTranscription(recordingId"),
        );
        const dashboardCatchBlock = dashboardCatch.slice(
            dashboardCatch.indexOf(".catch(() => {"),
            dashboardCatch.indexOf(".finally(() => {"),
        );
        expect(dashboardCatchBlock).toContain("next.delete(recordingId)");
        expect(dashboardCatchBlock).toContain(
            'setRecordingRetxState(recordingId, "idle")',
        );
        expect(dashboardCatchBlock).not.toContain('"failed"');
    });
});
