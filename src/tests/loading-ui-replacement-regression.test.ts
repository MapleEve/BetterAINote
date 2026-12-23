import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import DashboardLoading from "@/app/(app)/dashboard/loading";
import RecordingLoading from "@/app/(app)/recordings/[id]/loading";

function expectLoadingRegion(html: string, label: string) {
    expect(html).toContain("<section");
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain(`aria-label="${label}"`);
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain("<aside");
    expect(html).toContain("<main");
    expect(html).toContain("加载中");
}

describe("route loading surfaces", () => {
    it("announces the dashboard loading region and fills it with placeholders", () => {
        const html = renderToStaticMarkup(
            React.createElement(DashboardLoading),
        );

        expectLoadingRegion(html, "正在加载仪表盘");
        // The workbench draws its own title bar; the app shell gives other pages one.
        expect(html).toContain('data-slot="window-titlebar"');
        expect(html).toContain('aria-hidden="true"');
        expect(
            (html.match(/data-slot="skeleton"/g) ?? []).length,
        ).toBeGreaterThanOrEqual(10);
    });

    it("announces the recording loading region and fills it with placeholders", () => {
        const html = renderToStaticMarkup(
            React.createElement(RecordingLoading),
        );

        expectLoadingRegion(html, "正在加载录音详情");
        expect(html).not.toContain('data-slot="window-titlebar"');
        expect(html).toContain('aria-hidden="true"');
        expect(
            (html.match(/data-slot="skeleton"/g) ?? []).length,
        ).toBeGreaterThanOrEqual(4);
    });
});
