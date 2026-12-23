import { type ComponentProps, createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LanguageProvider } from "@/components/language-provider";
import {
    RecordingPlayer,
    type RecordingPlayerProps,
} from "@/features/recordings/components/recording-player";
import type { RecordingTag } from "@/lib/recording-tags";
import type { Recording } from "@/types/recording";

const review: RecordingTag = {
    color: "blue",
    icon: "grid",
    id: "tag-review",
    name: "Review",
};

const recording: Recording = {
    audioUrl: "/api/recordings/rec-1/audio",
    duration: 120_000,
    filename: "Weekly sync",
    filesize: 1,
    hasAudio: true,
    id: "rec-1",
    providerDeviceId: "device",
    sourceProvider: "ticnote",
    sourceRecordingId: "source-1",
    startTime: "2026-05-01T10:00:00.000Z",
    tags: [review],
    upstreamDeleted: false,
};

function render(
    changes: Partial<Recording> = {},
    props: Partial<RecordingPlayerProps> = {},
) {
    return renderToStaticMarkup(
        createElement(
            LanguageProvider,
            { language: "zh-CN" } as ComponentProps<typeof LanguageProvider>,
            createElement(RecordingPlayer, {
                recording: { ...recording, ...changes },
                ...props,
            }),
        ),
    );
}

describe("recording player", () => {
    it("loads audio only when there is an address for it", () => {
        expect(render()).toContain('src="/api/recordings/rec-1/audio"');

        const withoutAudio = render({ audioUrl: null, hasAudio: false });
        expect(withoutAudio).not.toContain("<audio");
        expect(withoutAudio).toMatch(
            /<button(?=[^>]*aria-label="播放")(?=[^>]*disabled="")[^>]*>/,
        );
    });

    it("says whether the source has no audio or the file is missing", () => {
        expect(render()).not.toContain('role="status"');

        const missing = render({ audioUrl: null, hasAudio: false });
        expect(missing).toContain('role="status"');
        expect(missing).toContain("本地没有音频文件");
        expect(missing).not.toContain("来源仅同步转写与报告");

        const never = render({
            audioUrl: null,
            hasAudio: false,
            sourceProvider: "iflyrec",
        });
        expect(never).toContain('role="status"');
        expect(never).toContain("来源仅同步转写与报告");
    });

    it("shows the source, the status and the first tag with the tag manager trigger", () => {
        const html = render(
            { tags: [review, { ...review, id: "tag-2", name: "Later" }] },
            { status: { label: "已更新", tone: "ok" } },
        );

        expect(html).toContain("TicNote");
        expect(html).toContain("已更新");
        expect(html).toMatch(
            /<button(?=[^>]*data-control="recording-tag-manager")(?=[^>]*aria-expanded="false")[^>]*>[\s\S]*?Review[\s\S]*?<\/button>/,
        );
        expect(html).toMatch(/<button[^>]*>\+1<\/button>/);
        expect(html).not.toContain("Later");
    });

    it("says whether the tag manager is open and leaves showing it to the popover", () => {
        const tagManagerPanel = createElement("p", null, "tag manager");
        // It stays in place while closed, so that closing can fade out.
        expect(render({}, { tagManagerPanel })).toMatch(
            /<button(?=[^>]*data-control="recording-tag-manager")(?=[^>]*aria-expanded="false")[^>]*>/,
        );

        const open = render({}, { isTagManagerOpen: true, tagManagerPanel });
        expect(open).toContain("tag manager");
        expect(open).toMatch(
            /<button(?=[^>]*data-control="recording-tag-manager")(?=[^>]*aria-expanded="true")[^>]*>/,
        );
    });
});
