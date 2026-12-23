import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { type ComponentProps, type ComponentType, createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import DashboardLoading from "@/app/(app)/dashboard/loading";
import RecordingError from "@/app/(app)/recordings/[id]/error";
import RecordingLoading from "@/app/(app)/recordings/[id]/loading";
import RecordingNotFound from "@/app/(app)/recordings/[id]/not-found";
import { LanguageProvider } from "@/components/language-provider";

const sourceRoot = resolve(import.meta.dirname, "..");

function readSource(path: string) {
    return readFileSync(resolve(sourceRoot, path), "utf8");
}

function render(page: ComponentType) {
    return renderToStaticMarkup(
        createElement(
            LanguageProvider,
            { language: "zh-CN" } as ComponentProps<typeof LanguageProvider>,
            createElement(page),
        ),
    );
}

describe("route chrome app shell", () => {
    it("announces loading pages and shows the shape of what is coming", () => {
        for (const page of [DashboardLoading, RecordingLoading]) {
            const html = render(page);
            expect(html).toMatch(
                /<section(?=[^>]*aria-busy="true")(?=[^>]*aria-label="[^"]+")[^>]*>/,
            );
            expect(html).toContain('data-slot="skeleton"');
            expect(html).toContain('data-slot="sidebar"');
        }
        // Only the workbench has a title bar of its own.
        expect(render(DashboardLoading)).toContain("window-titlebar");
        expect(render(RecordingLoading)).not.toContain("window-titlebar");
    });

    it("always offers a way back from a recording that cannot be shown", () => {
        const failed = render(() =>
            createElement(RecordingError, { reset: vi.fn() }),
        );
        expect(failed).toContain("重试");
        for (const html of [failed, render(RecordingNotFound)]) {
            expect(html).toContain('data-slot="empty-state"');
            expect(html).toContain('href="/dashboard"');
            expect(html).not.toContain("aria-busy");
        }
    });

    it("keeps global styles limited to base and token responsibilities", () => {
        const layout = readSource("app/layout.tsx");
        const globals = readSource("app/globals.css");

        expect(layout).toContain("<ConfirmDialogProvider>");
        expect(layout).toContain("<DisplayPreferencesProvider");
        expect(layout).not.toMatch(/data-sot|\bsot\b/i);
        expect(globals).toContain("@theme inline");
        expect(globals).toContain("@custom-variant dark");
        expect(globals).not.toMatch(/data-sot|\bsot\b/i);
    });
});
