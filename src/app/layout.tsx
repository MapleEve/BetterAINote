import type { Metadata } from "next";
import { cookies } from "next/headers";
import { ConfirmDialogProvider } from "@/components/ui/confirm-dialog";
import { Toaster } from "@/components/ui/sonner";
import { DisplayPreferencesProvider } from "@/features/settings/components/display-preferences-provider";
import {
    DISPLAY_DENSITY_COOKIE,
    resolveDisplayDensity,
} from "@/lib/display-density";
import { resolveUiLanguage, UI_LANGUAGE_COOKIE } from "@/lib/i18n";
import { getDesktopSession } from "@/lib/platform/desktop-session";
import "./globals.css";

export const metadata: Metadata = {
    title: "BetterAINote",
    description:
        "Private self-hosted workspace for multi-platform voice record aggregation and unified management",
};

export default async function RootLayout({
    children,
}: Readonly<{
    children: React.ReactNode;
}>) {
    const cookieStore = await cookies();
    const language = resolveUiLanguage(
        cookieStore.get(UI_LANGUAGE_COOKIE)?.value,
    );
    const density = resolveDisplayDensity(
        cookieStore.get(DISPLAY_DENSITY_COOKIE)?.value,
    );
    // The macOS window has no title bar of its own: the page draws it.
    const drawsMacTitlebar =
        process.platform === "darwin" && getDesktopSession() !== null;

    return (
        <html
            lang={language}
            data-density={density}
            data-desktop={drawsMacTitlebar ? "mac" : undefined}
            suppressHydrationWarning
        >
            <body suppressHydrationWarning>
                <DisplayPreferencesProvider
                    attribute="data-theme"
                    defaultTheme="dark"
                    enableColorScheme={false}
                    enableSystem
                    initialLanguage={language}
                    disableTransitionOnChange
                >
                    <ConfirmDialogProvider>
                        {children}
                        <Toaster />
                    </ConfirmDialogProvider>
                </DisplayPreferencesProvider>
            </body>
        </html>
    );
}
