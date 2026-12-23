import type { DisplaySettings } from "@/services/display-settings";

type DisplayDensity = DisplaySettings["displayDensity"];

/** Lets the server render the right density before the settings are loaded. */
export const DISPLAY_DENSITY_COOKIE = "betterainote-display-density";

export function resolveDisplayDensity(
    value: string | null | undefined,
): DisplayDensity {
    return value === "compact" ? "compact" : "comfy";
}
