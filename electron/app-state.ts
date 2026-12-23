import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { parseThemeSource, type ThemeSource } from "./theme";

export interface AppState {
    onboarded: boolean;
    /** The app's own theme, known here before any page has loaded. */
    theme: ThemeSource;
}

function read(file: string) {
    let text: string;
    try {
        text = readFileSync(file, "utf8");
    } catch (error) {
        const missing = (error as NodeJS.ErrnoException).code === "ENOENT";
        return { saved: null, writable: missing };
    }
    try {
        return { saved: JSON.parse(text), writable: true };
    } catch {
        return { saved: null, writable: true };
    }
}

/**
 * Small facts the window needs before the server runs. Losing one is a
 * nuisance, never a reason to stop the app, so saving does not throw.
 */
export function openAppState(file: string) {
    const { saved, writable } = read(file);
    let state: AppState = {
        onboarded: saved?.onboarded === true,
        theme: parseThemeSource(saved?.theme) ?? "system",
    };

    return {
        get: () => state,
        update(change: Partial<AppState>) {
            state = { ...state, ...change };
            // An existing file that could not be read is not replaced.
            if (!writable) return;
            const next = `${file}.tmp`;
            try {
                writeFileSync(next, `${JSON.stringify(state)}\n`);
                renameSync(next, file);
            } catch (error) {
                console.error("[main] could not save the app state:", error);
            }
        },
    };
}

export type AppStateFile = ReturnType<typeof openAppState>;
