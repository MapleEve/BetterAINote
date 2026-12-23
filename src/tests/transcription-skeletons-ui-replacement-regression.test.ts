import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SpeakerListSkeleton } from "@/components/business/speaker-row";
import { TranscriptOutputSkeleton } from "@/features/recordings/components/transcription-skeletons";

describe("transcription skeleton loading semantics", () => {
    it("announces the loading transcript and fills it with placeholders", () => {
        const html = renderToStaticMarkup(
            React.createElement(TranscriptOutputSkeleton),
        );

        expect(html).toContain('aria-busy="true"');
        expect(html).toContain('aria-live="polite"');
        expect(html).toContain('aria-label="正在加载转写结果"');
        expect(html).toContain('aria-hidden="true"');
        expect(
            (html.match(/data-slot="skeleton"/g) ?? []).length,
        ).toBeGreaterThanOrEqual(15);
    });

    it("shows three placeholder speaker rows while the speakers load", () => {
        const html = renderToStaticMarkup(
            React.createElement(SpeakerListSkeleton, {
                label: "正在加载说话人复核",
            }),
        );

        expect(html).toContain('aria-label="正在加载说话人复核"');
        expect(html).toContain('aria-busy="true"');
        expect((html.match(/<li/g) ?? []).length).toBe(3);
        expect((html.match(/data-slot="skeleton"/g) ?? []).length).toBe(12);
    });
});
