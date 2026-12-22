"use client";

import { Loader2, LogOut, Settings } from "lucide-react";
import { type RefObject, useRef, useState } from "react";
import { toast } from "sonner";
import { useLanguage } from "@/components/language-provider";
import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { signOut } from "@/lib/auth-client";
import { openBrowserPage } from "@/lib/platform/browser-shell";

export interface AccountMenuUser {
    email?: string | null;
    isAnonymous?: boolean | null;
    name?: string | null;
}

function getUserDisplayName(user: AccountMenuUser | undefined) {
    return user?.name?.trim() || user?.email?.split("@")[0] || "BetterAINote";
}

export function AccountMenu({
    onOpen,
    onOpenSettings,
    settingsOpen,
    triggerRef,
    user,
}: {
    onOpen: () => void;
    onOpenSettings: () => void;
    settingsOpen: boolean;
    triggerRef: RefObject<HTMLButtonElement | null>;
    user?: AccountMenuUser;
}) {
    const { t } = useLanguage();
    const [open, setOpen] = useState(false);
    const [isSigningOut, setIsSigningOut] = useState(false);
    const openingSettingsRef = useRef(false);
    const isAnonymous = Boolean(user?.isAnonymous);
    const displayName = getUserDisplayName(user);

    async function handleSignOut() {
        setIsSigningOut(true);
        try {
            const { error } = await signOut();
            if (error) throw error;
            // A full page load drops everything cached for this user.
            openBrowserPage("/login");
        } catch {
            setIsSigningOut(false);
            toast.error(t("accountMenu.signOutFailed"));
        }
    }

    return (
        <DropdownMenu
            modal={false}
            open={open}
            onOpenChange={(nextOpen) => {
                if (isSigningOut) return;
                setOpen(nextOpen);
                if (nextOpen) onOpen();
            }}
        >
            <DropdownMenuTrigger asChild>
                <Button
                    ref={triggerRef}
                    type="button"
                    variant="default"
                    size="icon"
                    className="size-[30px] rounded-full bg-linear-to-b from-(--steel-500) to-(--steel-700) text-xs font-semibold text-white shadow-(--shadow-xs) hover:scale-[1.04]"
                    aria-label={t("accountMenu.open")}
                    data-control="dashboard-account-menu"
                    data-part="dashboard-user-avatar"
                    data-settings-open={settingsOpen}
                >
                    {Array.from(displayName)[0]}
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
                align="end"
                sideOffset={6}
                className="w-56 rounded-xl border-border p-1.5"
                data-menu="dashboard-account"
                onCloseAutoFocus={(event) => {
                    if (!openingSettingsRef.current) return;
                    openingSettingsRef.current = false;
                    // The settings dialog takes the focus and returns it. It
                    // opens once the menu is gone; a menu that is still
                    // closing would swallow the dialog's Escape.
                    event.preventDefault();
                    onOpenSettings();
                }}
            >
                <DropdownMenuLabel className="grid gap-0.5">
                    <span className="truncate">
                        {isAnonymous
                            ? t("accountMenu.localWorkspace")
                            : displayName}
                    </span>
                    <span className="truncate text-xs font-normal text-muted-foreground">
                        {isAnonymous ? t("accountMenu.localOnly") : user?.email}
                    </span>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                    <DropdownMenuItem
                        density="compact"
                        className="text-[13px] font-medium focus:bg-muted focus:text-foreground"
                        data-control="dashboard-settings"
                        disabled={isSigningOut}
                        onSelect={() => {
                            openingSettingsRef.current = true;
                        }}
                    >
                        <Settings aria-hidden="true" />
                        {t("accountMenu.settings")}
                    </DropdownMenuItem>
                    {/* A local workspace has no way back in after signing out. */}
                    {isAnonymous ? null : (
                        <DropdownMenuItem
                            density="compact"
                            className="text-[13px] font-medium focus:bg-muted focus:text-foreground"
                            aria-busy={isSigningOut}
                            data-control="dashboard-sign-out"
                            disabled={isSigningOut}
                            onSelect={(event) => {
                                event.preventDefault();
                                void handleSignOut();
                            }}
                        >
                            {isSigningOut ? (
                                <Loader2
                                    aria-hidden="true"
                                    className="animate-spin"
                                />
                            ) : (
                                <LogOut aria-hidden="true" />
                            )}
                            {t(
                                isSigningOut
                                    ? "accountMenu.signingOut"
                                    : "accountMenu.signOut",
                            )}
                        </DropdownMenuItem>
                    )}
                </DropdownMenuGroup>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
