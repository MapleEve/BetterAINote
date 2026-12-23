import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { LanguageProvider } from "@/components/language-provider";
import { ConfirmDialogProvider } from "@/components/ui/confirm-dialog";
import { Workstation } from "@/features/dashboard/workstation";
import type { Recording } from "@/types/recording";

vi.mock("@/lib/platform/browser-router", () => ({
    refreshBrowserRoute: vi.fn(),
    useBrowserRouteController: () => ({ refresh: vi.fn() }),
}));

const recording: Recording = {
    audioUrl: null,
    duration: 60_000,
    filename: "Weekly sync",
    filesize: 1,
    hasAudio: false,
    id: "rec-1",
    providerDeviceId: "device",
    sourceProvider: "ticnote",
    sourceRecordingId: "source-1",
    startTime: "2026-05-01T10:00:00.000Z",
    tags: [],
    upstreamDeleted: false,
};

function renderDetail(recordings: Recording[]) {
    const markup = renderToStaticMarkup(
        React.createElement(
            LanguageProvider,
            { language: "zh-CN" } as React.ComponentProps<
                typeof LanguageProvider
            >,
            React.createElement(
                ConfirmDialogProvider,
                null,
                React.createElement(Workstation, {
                    recordings,
                    transcriptionJobs: new Map(),
                    transcriptions: new Map(),
                }),
            ),
        ),
    );
    return markup.slice(markup.indexOf('data-panel="dashboard-detail"'));
}

describe("dashboard detail empty state", () => {
    it("asks to pick a recording instead of showing an empty player and transcript", () => {
        const empty = renderDetail([]);
        expect(empty).toContain("请选择一条录音");
        for (const panel of [
            'data-panel="dashboard-detail-header"',
            'data-slot="player-controls"',
            'data-panel="dashboard-transcript-shell"',
        ]) {
            expect(empty).not.toContain(panel);
            expect(renderDetail([recording])).toContain(panel);
        }
        expect(renderDetail([recording])).not.toContain("请选择一条录音");
    });
});
