import { readFileSync, writeFileSync } from "node:fs";
import { parseThemeSource, type ThemeSource } from "./theme";

export interface AppState {
    onboarded: boolean;
    /** The app's own theme, known here before any page has loaded. */
    theme: ThemeSource;
}

export function readAppState(file: string): AppState {
    let saved: { onboarded?: unknown; theme?: unknown } | null = null;
    try {
        saved = JSON.parse(readFileSync(file, "utf8"));
    } catch {
        // Missing or unreadable: start like the first time.
    }
    return {
        onboarded: saved?.onboarded === true,
        theme: parseThemeSource(saved?.theme) ?? "system",
    };
}

export function updateAppState(file: string, change: Partial<AppState>) {
    writeFileSync(
        file,
        `${JSON.stringify({ ...readAppState(file), ...change })}\n`,
    );
}
