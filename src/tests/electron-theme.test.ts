import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { syncDesktopTheme } from "@/lib/platform/desktop-theme";
import { readAppState, updateAppState } from "../../electron/app-state";
import { parseThemeSource } from "../../electron/theme";

describe("desktop theme", () => {
    it.each(["light", "dark", "system"])("accepts %s", (value) => {
        expect(parseThemeSource(value)).toBe(value);
    });

    it.each([
        undefined,
        null,
        "",
        "Dark",
        1,
        {},
        ["dark"],
    ])("refuses %j", (value) => {
        expect(parseThemeSource(value)).toBeNull();
    });

    describe("saved state", () => {
        let directory: string;
        let file: string;
        beforeEach(() => {
            directory = mkdtempSync(path.join(tmpdir(), "betterainote-state-"));
            file = path.join(directory, "state.json");
        });
        afterEach(() => rmSync(directory, { recursive: true, force: true }));

        it("starts with the system theme when nothing usable is saved", () => {
            const first = { onboarded: false, theme: "system" };
            expect(readAppState(file)).toEqual(first);
            writeFileSync(file, "not json");
            expect(readAppState(file)).toEqual(first);
            writeFileSync(file, '{"onboarded":"yes","theme":"blue"}');
            expect(readAppState(file)).toEqual(first);
        });

        it("reads state written before the theme was saved", () => {
            writeFileSync(file, '{"onboarded":true}');
            expect(readAppState(file)).toEqual({
                onboarded: true,
                theme: "system",
            });
        });

        it("changes one value and keeps the other", () => {
            updateAppState(file, { onboarded: true });
            updateAppState(file, { theme: "dark" });
            expect(readAppState(file)).toEqual({
                onboarded: true,
                theme: "dark",
            });
        });
    });

    describe("from the page", () => {
        afterEach(() => vi.unstubAllGlobals());

        it("passes the theme on in the desktop window", () => {
            const setTheme = vi.fn();
            vi.stubGlobal("window", { betterainoteDesktop: { setTheme } });
            syncDesktopTheme("light");
            syncDesktopTheme(undefined);
            expect(setTheme.mock.calls).toEqual([["light"]]);
        });

        it("does nothing in a browser", () => {
            vi.stubGlobal("window", {});
            expect(() => syncDesktopTheme("light")).not.toThrow();
        });
    });
});
