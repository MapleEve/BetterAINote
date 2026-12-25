import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SpeakerListSkeleton } from "@/components/business/speaker-row";

describe("transcription skeleton loading semantics", () => {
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
