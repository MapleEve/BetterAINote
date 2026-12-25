import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { type ComponentProps, type ComponentType, createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import DashboardLoading from "@/app/(app)/dashboard/loading";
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
    it("announces the dashboard loading page and shows the shape of what is coming", () => {
        const html = render(DashboardLoading);
        expect(html).toMatch(
            /<section(?=[^>]*aria-busy="true")(?=[^>]*aria-label="[^"]+")[^>]*>/,
        );
        expect(html).toContain('data-slot="skeleton"');
        expect(html).toContain('data-slot="sidebar"');
        expect(html).toContain("window-titlebar");
    });

    it("keeps the app layout thin and delegates window chrome without legacy web navigation", () => {
        const layout = readSource("app/(app)/layout.tsx");

        expect(layout).toContain("WindowDragBar");
        expect(layout).toContain('pathname === "/dashboard"');
        expect(layout).not.toContain("AppRouteShell");
        expect(layout).not.toContain("/settings");
        expect(layout).not.toContain("/login");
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
