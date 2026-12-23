"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { Menu, PanelLeft, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ComponentType, type ReactNode, useEffect, useState } from "react";
import { WindowDragBar } from "@/components/business/window-titlebar";
import { useLanguage } from "@/components/language-provider";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { cn } from "@/lib/utils";

type NavigationItem = {
    href: string;
    labelKey: string;
};

const navigationItems: NavigationItem[] = [
    { href: "/dashboard", labelKey: "appShell.library" },
    { href: "/onboarding", labelKey: "appShell.onboarding" },
    { href: "/settings", labelKey: "appShell.settings" },
];

function isActivePath(pathname: string, href: string) {
    return href === "/dashboard"
        ? pathname === href
        : pathname === href || pathname.startsWith(`${href}/`);
}

function RouteNavigation({
    collapsed = false,
    onNavigate,
}: {
    collapsed?: boolean;
    onNavigate?: () => void;
}) {
    const pathname = usePathname();
    const { t } = useLanguage();

    return (
        <nav
            aria-label={t("appShell.navigation")}
            className="flex min-w-0 flex-1 flex-col gap-1"
        >
            <p
                className={cn(
                    "px-2 pb-1 pt-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground",
                    collapsed && "sr-only",
                )}
            >
                {t("appShell.workspace")}
            </p>
            {navigationItems.map((item) => {
                const active = isActivePath(pathname, item.href);

                return (
                    <Button
                        aria-current={active ? "page" : undefined}
                        asChild
                        className={cn(
                            "w-full justify-start overflow-hidden text-left",
                            collapsed && "justify-center px-0",
                        )}
                        data-control="app-route-navigation"
                        data-state={active ? "active" : "idle"}
                        key={item.href}
                        title={collapsed ? t(item.labelKey) : undefined}
                        variant={active ? "neutral" : "ghost"}
                    >
                        <Link href={item.href} onClick={onNavigate}>
                            <span
                                className={cn(
                                    "truncate",
                                    collapsed && "sr-only",
                                )}
                            >
                                {t(item.labelKey)}
                            </span>
                            {collapsed ? (
                                <span aria-hidden="true">
                                    {t(item.labelKey)[0]}
                                </span>
                            ) : null}
                        </Link>
                    </Button>
                );
            })}
        </nav>
    );
}

function RouteBrand({ collapsed = false }: { collapsed?: boolean }) {
    const { t } = useLanguage();
    return (
        <Link
            aria-label={t("appShell.homeLink")}
            className={cn(
                "flex min-w-0 items-center gap-2 px-2 py-1 font-semibold text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                collapsed && "justify-center px-0",
            )}
            href="/dashboard"
        >
            <span
                aria-hidden="true"
                className="flex size-8 shrink-0 items-center justify-center rounded-md bg-primary text-sm font-bold text-primary-foreground"
            >
                B
            </span>
            <span className={cn("truncate text-sm", collapsed && "sr-only")}>
                BetterAINote
            </span>
        </Link>
    );
}

function MobileNavigation({
    ThemeAction,
    open,
    onOpenChange,
}: {
    ThemeAction: ComponentType;
    onOpenChange: (open: boolean) => void;
    open: boolean;
}) {
    const { t } = useLanguage();
    return (
        <Dialog.Root onOpenChange={onOpenChange} open={open}>
            <Dialog.Trigger asChild>
                <IconButton
                    aria-label={t("appShell.openNavigation")}
                    data-control="app-mobile-navigation-trigger"
                    data-state={open ? "open" : "closed"}
                    title={t("appShell.openNavigation")}
                >
                    <Menu aria-hidden="true" />
                </IconButton>
            </Dialog.Trigger>
            <Dialog.Portal>
                <Dialog.Overlay className="fixed inset-0 z-40 bg-foreground/20 data-[state=closed]:animate-out data-[state=open]:animate-in" />
                <Dialog.Content
                    aria-describedby={undefined}
                    className="fixed inset-y-0 left-0 z-50 flex w-[min(18rem,calc(100vw-2.5rem))] flex-col border-r border-border bg-background p-3 shadow-xl outline-none data-[state=closed]:animate-out data-[state=open]:animate-in"
                    data-control="app-mobile-navigation-sheet"
                    data-state={open ? "open" : "closed"}
                >
                    <Dialog.Title className="sr-only">
                        {t("appShell.navigation")}
                    </Dialog.Title>
                    <div className="flex items-center justify-between gap-3 pb-3">
                        <RouteBrand />
                        <Dialog.Close asChild>
                            <IconButton
                                aria-label={t("appShell.closeNavigation")}
                                title={t("appShell.closeNavigation")}
                            >
                                <X aria-hidden="true" />
                            </IconButton>
                        </Dialog.Close>
                    </div>
                    <RouteNavigation onNavigate={() => onOpenChange(false)} />
                    <div className="mt-auto border-t border-border pt-3">
                        <ThemeAction />
                    </div>
                </Dialog.Content>
            </Dialog.Portal>
        </Dialog.Root>
    );
}

function isFeatureOwnedRoute(pathname: string) {
    return (
        pathname === "/dashboard" ||
        pathname === "/onboarding" ||
        pathname.startsWith("/recordings/")
    );
}

export function AppRouteShell({
    children,
    ThemeAction,
}: {
    children: ReactNode;
    ThemeAction: ComponentType;
}) {
    const pathname = usePathname();
    const { t } = useLanguage();
    const activeItem = navigationItems.find((item) =>
        isActivePath(pathname, item.href),
    );
    const [collapsed, setCollapsed] = useState(false);
    const [hydrated, setHydrated] = useState(false);
    const [mobileNavigationOpen, setMobileNavigationOpen] = useState(false);

    useEffect(() => {
        const persisted = window.localStorage.getItem(
            "app-shell-sidebar-collapsed",
        );

        setCollapsed(persisted === "true");
        setHydrated(true);
    }, []);

    const toggleSidebar = () => {
        setCollapsed((current) => {
            const next = !current;

            window.localStorage.setItem(
                "app-shell-sidebar-collapsed",
                String(next),
            );
            return next;
        });
    };

    // The workbench brings its own title bar.
    if (pathname === "/dashboard") {
        return children;
    }

    if (isFeatureOwnedRoute(pathname)) {
        return (
            <>
                <WindowDragBar />
                {children}
            </>
        );
    }

    return (
        <>
            <WindowDragBar />
            <div
                className={cn(
                    "min-h-[calc(100svh-var(--window-inset))] bg-background text-foreground lg:grid",
                    collapsed
                        ? "lg:grid-cols-[4rem_minmax(0,1fr)]"
                        : "lg:grid-cols-[16rem_minmax(0,1fr)]",
                )}
                data-control="app-route-shell"
                data-hydrated={hydrated ? "true" : "false"}
                data-state={collapsed ? "collapsed" : "expanded"}
            >
                <aside
                    className={cn(
                        "hidden min-h-[calc(100svh-var(--window-inset))] flex-col border-r border-border bg-card px-3 pb-3 pt-4 text-card-foreground lg:flex",
                        collapsed && "items-center px-2",
                    )}
                >
                    <RouteBrand collapsed={collapsed} />
                    <RouteNavigation collapsed={collapsed} />
                </aside>
                <div className="min-w-0">
                    <header className="flex min-h-14 items-center gap-2 border-b border-border bg-background px-3 py-2 lg:px-4">
                        <div className="lg:hidden">
                            <MobileNavigation
                                ThemeAction={ThemeAction}
                                onOpenChange={setMobileNavigationOpen}
                                open={mobileNavigationOpen}
                            />
                        </div>
                        <IconButton
                            aria-label={
                                collapsed
                                    ? t("appShell.expandSidebar")
                                    : t("appShell.collapseSidebar")
                            }
                            className="hidden lg:inline-flex"
                            data-control="app-sidebar-collapse"
                            data-state={collapsed ? "collapsed" : "expanded"}
                            onClick={toggleSidebar}
                            title={
                                collapsed
                                    ? t("appShell.expandSidebar")
                                    : t("appShell.collapseSidebar")
                            }
                        >
                            <PanelLeft aria-hidden="true" />
                        </IconButton>
                        <p
                            className="min-w-0 flex-1 truncate text-sm font-semibold"
                            data-control="app-route-title"
                        >
                            {activeItem
                                ? t(activeItem.labelKey)
                                : "BetterAINote"}
                        </p>
                        <ThemeAction />
                    </header>
                    <main className="min-w-0" id="app-route-content">
                        {children}
                    </main>
                </div>
            </div>
        </>
    );
}
