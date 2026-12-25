import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import DashboardLoading from "@/app/(app)/dashboard/loading";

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
        expect(html).toContain('data-slot="window-titlebar"');
        expect(html).toContain('aria-hidden="true"');
        expect(
            (html.match(/data-slot="skeleton"/g) ?? []).length,
        ).toBeGreaterThanOrEqual(10);
    });
});
