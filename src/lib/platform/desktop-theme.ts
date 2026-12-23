"use client";

import { hasBrowserWindow } from "@/lib/platform/runtime";

type DesktopWindow = Window & {
    betterainoteDesktop?: { setTheme?: (theme: string) => void };
};

/** Lets the desktop window's own parts follow the app theme. No-op on the web. */
export function syncDesktopTheme(theme: string | undefined) {
    if (!theme || !hasBrowserWindow()) return;
    (window as DesktopWindow).betterainoteDesktop?.setTheme?.(theme);
}
