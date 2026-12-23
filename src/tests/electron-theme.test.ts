import {
    mkdirSync,
    mkdtempSync,
    readdirSync,
    rmSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { syncDesktopTheme } from "@/lib/platform/desktop-theme";
import { openAppState } from "../../electron/app-state";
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
            expect(openAppState(file).get()).toEqual(first);
            writeFileSync(file, "not json");
            expect(openAppState(file).get()).toEqual(first);
            writeFileSync(file, '{"onboarded":"yes","theme":"blue"}');
            expect(openAppState(file).get()).toEqual(first);
        });

        it("reads state written before the theme was saved", () => {
            writeFileSync(file, '{"onboarded":true}');
            expect(openAppState(file).get()).toEqual({
                onboarded: true,
                theme: "system",
            });
        });

        it("changes one value and keeps the other", () => {
            const state = openAppState(file);
            state.update({ onboarded: true });
            state.update({ theme: "dark" });
            expect(openAppState(file).get()).toEqual({
                onboarded: true,
                theme: "dark",
            });
        });

        it("keeps running and leaves the file alone when it cannot be read", () => {
            // Reading a directory fails with something other than "missing".
            mkdirSync(file);
            const state = openAppState(file);
            state.update({ theme: "dark" });
            expect(state.get().theme).toBe("dark");
            expect(readdirSync(directory)).toEqual(["state.json"]);
        });

        it("does not throw when saving fails", () => {
            const log = vi.spyOn(console, "error").mockImplementation(() => {});
            const state = openAppState(path.join(directory, "gone", "s.json"));
            expect(() => state.update({ theme: "light" })).not.toThrow();
            expect(state.get().theme).toBe("light");
            expect(log).toHaveBeenCalledOnce();
            log.mockRestore();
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
