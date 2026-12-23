import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { LanguageProvider } from "@/components/language-provider";
import { RecordingList } from "@/features/dashboard/components/recording-list";
import { RecordingPlayer } from "@/features/recordings/components/recording-player";
import type { RecordingTag } from "@/lib/recording-tags";
import type { Recording } from "@/types/recording";

const weekly: RecordingTag = {
    color: "purple",
    icon: "grid",
    id: "tag-weekly",
    name: "Weekly",
};

const recording: Recording = {
    audioUrl: "/api/recordings/rec-a/audio",
    duration: 60_000,
    filename: "Fixture review",
    filesize: 1,
    hasAudio: true,
    id: "rec-a",
    providerDeviceId: "device",
    sourceProvider: "ticnote",
    sourceRecordingId: "source-a",
    startTime: "2026-08-14T08:00:00.000Z",
    tags: [],
    upstreamDeleted: false,
};

function renderPlayer(tags: RecordingTag[], isTagManagerOpen = false) {
    return renderToStaticMarkup(
        React.createElement(
            LanguageProvider,
            { language: "en" } as Parameters<typeof LanguageProvider>[0],
            React.createElement(RecordingPlayer, {
                isTagManagerOpen,
                onToggleTagManager: vi.fn(),
                recording,
                tags,
            }),
        ),
    );
}

describe("player tag chip", () => {
    it("shows a single tag with its color and no counter", () => {
        const html = renderPlayer([weekly]);

        expect(html).toContain('data-tag-color="purple"');
        expect(html).toContain("Weekly");
        expect(html).not.toContain("recording-tag-overflow");
    });

    it("renders the +N counter for extra tags beside the open manager trigger", () => {
        const html = renderPlayer(
            [
                weekly,
                { ...weekly, id: "tag-b", name: "B" },
                { ...weekly, id: "tag-c", name: "C" },
            ],
            true,
        );

        expect(html).toMatch(
            /<button(?=[^>]*data-control="recording-tag-manager")(?=[^>]*aria-expanded="true")[^>]*>/,
        );
        expect(html).toMatch(
            /<button[^>]*data-part="recording-tag-overflow"[^>]*>\+2<\/button>/,
        );
    });

    it("offers an add-tag trigger when the recording has no tags", () => {
        expect(renderPlayer([])).toMatch(
            /<button(?=[^>]*data-control="recording-tag-manager")[^>]*>[\s\S]*?Tags[\s\S]*?<\/button>/,
        );
    });
});

describe("recording list row tags", () => {
    function renderRow(tagOverflow?: number) {
        return renderToStaticMarkup(
            React.createElement(RecordingList, {
                dateTimeFormat: "absolute",
                groups: [
                    {
                        entries: [
                            {
                                durationLabel: "01:00",
                                filename: "Fixture review",
                                id: "rec-a",
                                source: {
                                    label: "TicNote",
                                    provider: "ticnote",
                                },
                                startTime: "2026-08-14T08:00:00.000Z",
                                status: { label: "Updated", tone: "ok" },
                                tag: weekly,
                                tagOverflow,
                            },
                        ],
                        id: "today",
                        label: "Today",
                    },
                ],
                language: "en",
                onSelect: () => {},
                selectedId: "rec-a",
            }),
        );
    }

    it("shows the first tag with a +N counter for the remaining tags", () => {
        const html = renderRow(2);
        expect(html).toContain("Weekly");
        expect(html).toMatch(
            /data-part="recording-tag-overflow"[^>]*>\+2<\/span>/,
        );
    });

    it("omits the counter for a single tag", () => {
        expect(renderRow(0)).not.toContain("recording-tag-overflow");
        expect(renderRow()).not.toContain("recording-tag-overflow");
    });
});
