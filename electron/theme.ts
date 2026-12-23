/** Shared with the sandboxed preload script, so nothing from Node here. */
export const THEME_CHANNEL = "betterainote:theme";

export type ThemeSource = "light" | "dark" | "system";

export function parseThemeSource(value: unknown): ThemeSource | null {
    return value === "light" || value === "dark" || value === "system"
        ? value
        : null;
}
