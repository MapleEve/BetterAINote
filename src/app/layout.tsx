import type { Metadata } from "next";
import { cookies } from "next/headers";
import { ConfirmDialogProvider } from "@/components/ui/confirm-dialog";
import { Toaster } from "@/components/ui/sonner";
import { DisplayPreferencesProvider } from "@/features/settings/components/display-preferences-provider";
import { resolveUiLanguage, UI_LANGUAGE_COOKIE } from "@/lib/i18n";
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
    const language = resolveUiLanguage(
        (await cookies()).get(UI_LANGUAGE_COOKIE)?.value,
    );

    return (
        <html lang={language} suppressHydrationWarning>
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
