import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { LanguageProvider } from "@/components/language-provider";
import { RecordingList } from "@/features/dashboard/components/recording-list";
import { PlayerTagChip } from "@/features/recordings/components/player-primitives";
import type { RecordingTag } from "@/lib/recording-tags";

const weekly: RecordingTag = {
    color: "purple",
    icon: "grid",
    id: "tag-weekly",
    name: "Weekly",
};

function renderChip(props: Parameters<typeof PlayerTagChip>[0]) {
    return renderToStaticMarkup(
        React.createElement(
            LanguageProvider,
            { language: "en" } as Parameters<typeof LanguageProvider>[0],
            React.createElement(PlayerTagChip, props),
        ),
    );
}

describe("player tag chip", () => {
    it("tints a purple tag with the violet tag token instead of a chart color", () => {
        const html = renderChip({ tag: weekly });

        expect(html).toContain('data-tag-color="purple"');
        expect(html).toContain("[--tag-c:var(--tag-violet)]");
        expect(html).not.toContain("text-chart-5");
        expect(html).not.toContain("data-recording-tag-overflow");
    });

    it("renders the SOT +N counter for extra tags and routes clicks to the trigger", () => {
        const onClick = vi.fn();
        const html = renderChip({
            count: 3,
            onClick,
            state: "open",
            tag: weekly,
            trigger: true,
        });

        expect(html).toMatch(
            /<button(?=[^>]*data-control="recording-tag-manager")(?=[^>]*aria-expanded="true")[^>]*>/,
        );
        expect(html).toMatch(
            /<button[^>]*data-part="recording-tag-overflow"[^>]*>\+2<\/button>/,
        );
    });

    it("offers an add-tag trigger when the recording has no tags", () => {
        const html = renderChip({ tag: null, trigger: true });
        expect(html).toContain('data-part="recording-tag-add"');
        expect(renderChip({ tag: null })).toBe("");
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
                                    cover: false,
                                    icon: null,
                                    label: "TicNote",
                                    letter: "T",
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
