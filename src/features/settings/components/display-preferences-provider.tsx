"use client";

import { useTheme } from "next-themes";
import type * as React from "react";
import { useCallback, useEffect, useRef } from "react";
import { LanguageProvider } from "@/components/language-provider";
import { ThemeProvider } from "@/components/theme-provider";
import { DISPLAY_DENSITY_COOKIE } from "@/lib/display-density";
import {
    DEFAULT_UI_LANGUAGE,
    UI_LANGUAGE_COOKIE,
    UI_LANGUAGE_STORAGE_KEY,
    type UiLanguage,
} from "@/lib/i18n";
import {
    writeBrowserCookie,
    writeBrowserDocumentLanguage,
    writeBrowserStorage,
} from "@/lib/platform/browser-shell";
import { syncDesktopTheme } from "@/lib/platform/desktop-theme";
import type { DisplaySettings } from "@/services/display-settings";
import { useDisplaySettingsStore } from "../display-settings-store";

export const DISPLAY_PREFERENCES_FALLBACK_THEME = "system";
export const DISPLAY_PREFERENCES_THEME_STORAGE_KEY =
    "betterainote-display-theme";

export function synchronizeDisplayTheme(
    hasLoaded: boolean,
    theme: DisplaySettings["theme"],
    setTheme: (theme: string) => void,
) {
    if (!hasLoaded) {
        return;
    }

    setTheme(theme);
}

function DisplayThemeSync() {
    const { setTheme, theme: appliedTheme } = useTheme();
    const {
        settings: { theme },
        hasLoaded,
    } = useDisplaySettingsStore();

    // next-themes replaces setTheme whenever another tab changes the theme.
    // Re-running on that would write this tab's older value back over it.
    const setThemeRef = useRef(setTheme);
    setThemeRef.current = setTheme;

    useEffect(() => {
        synchronizeDisplayTheme(hasLoaded, theme, setThemeRef.current);
    }, [hasLoaded, theme]);

    useEffect(() => syncDesktopTheme(appliedTheme), [appliedTheme]);

    return null;
}

function DisplayDensitySync() {
    const {
        settings: { displayDensity },
        hasLoaded,
    } = useDisplaySettingsStore();

    useEffect(() => {
        if (!hasLoaded) {
            return;
        }

        writeBrowserCookie(DISPLAY_DENSITY_COOKIE, displayDensity);
        document.documentElement.dataset.density = displayDensity;
    }, [displayDensity, hasLoaded]);

    return null;
}

function DisplayLanguageSync({
    children,
    initialLanguage,
}: {
    children: React.ReactNode;
    initialLanguage: UiLanguage;
}) {
    const {
        settings: { uiLanguage },
        hasLoaded,
        updateDisplaySettings,
    } = useDisplaySettingsStore();

    useEffect(() => {
        if (!hasLoaded) {
            return;
        }

        writeBrowserStorage(UI_LANGUAGE_STORAGE_KEY, uiLanguage);
        writeBrowserCookie(UI_LANGUAGE_COOKIE, uiLanguage);
        writeBrowserDocumentLanguage(uiLanguage);
    }, [hasLoaded, uiLanguage]);

    const handleLanguageChange = useCallback(
        (nextLanguage: UiLanguage) => {
            void updateDisplaySettings({ uiLanguage: nextLanguage }).catch(
                () => {},
            );
        },
        [updateDisplaySettings],
    );

    return (
        <LanguageProvider
            language={hasLoaded ? uiLanguage : initialLanguage}
            onLanguageChange={handleLanguageChange}
        >
            {children}
        </LanguageProvider>
    );
}

export function DisplayPreferencesProvider({
    children,
    initialLanguage = DEFAULT_UI_LANGUAGE,
    ...themeProps
}: React.ComponentProps<typeof ThemeProvider> & {
    initialLanguage?: UiLanguage;
}) {
    return (
        <ThemeProvider
            {...themeProps}
            defaultTheme={DISPLAY_PREFERENCES_FALLBACK_THEME}
            storageKey={DISPLAY_PREFERENCES_THEME_STORAGE_KEY}
        >
            <DisplayThemeSync />
            <DisplayDensitySync />
            <DisplayLanguageSync initialLanguage={initialLanguage}>
                {children}
            </DisplayLanguageSync>
        </ThemeProvider>
    );
}
