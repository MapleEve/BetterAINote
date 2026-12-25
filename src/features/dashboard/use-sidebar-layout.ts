"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { MOBILE_DETAIL_MEDIA_QUERY } from "@/features/dashboard/use-detail-sheet";
import {
    readBrowserStorage,
    writeBrowserStorage,
} from "@/lib/platform/browser-shell";

const SIDEBAR_COLLAPSED_STORAGE_KEY = "dashboard-sidebar-collapsed";
const DRAWER_FOCUSABLE_SELECTOR =
    'button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
// Below this the sidebar folds to its icons so that list and detail keep a
// readable width; page zoom counts as a narrower window.
const NARROW_WORKSPACE_MEDIA_QUERY = "(width < 1024px)";

/** The sidebar: folded or not, and the drawer it becomes on a narrow page. */
export function useSidebarLayout() {
    const [collapsed, setCollapsed] = useState(false);
    const [narrowViewport, setNarrowViewport] = useState(false);
    const [drawerOpen, setDrawerOpen] = useState(false);
    const sourceDrawerRef = useRef<HTMLElement | null>(null);
    const drawerTriggerRef = useRef<HTMLButtonElement | null>(null);

    const closeDrawer = useCallback((restoreFocus = false) => {
        setDrawerOpen(false);
        if (restoreFocus) {
            window.requestAnimationFrame(() => {
                drawerTriggerRef.current?.focus({ preventScroll: true });
            });
        }
    }, []);

    useEffect(() => {
        setCollapsed(
            readBrowserStorage(SIDEBAR_COLLAPSED_STORAGE_KEY) === "true",
        );
    }, []);

    useEffect(() => {
        if (!drawerOpen) return;

        const handleKeyDown = (event: KeyboardEvent) => {
            if (drawerOpen && event.key === "Tab") {
                const drawer = sourceDrawerRef.current;
                const focusable = Array.from(
                    drawer?.querySelectorAll<HTMLElement>(
                        DRAWER_FOCUSABLE_SELECTOR,
                    ) ?? [],
                ).filter(
                    (element) =>
                        !element.hasAttribute("disabled") &&
                        element.offsetParent !== null,
                );
                const first = focusable[0] ?? drawer;
                const last = focusable.at(-1) ?? drawer;
                const active = document.activeElement;

                if (!drawer || !first || !last) return;
                if (!drawer.contains(active)) {
                    event.preventDefault();
                    first.focus({ preventScroll: true });
                    return;
                }
                if (event.shiftKey && active === first) {
                    event.preventDefault();
                    last.focus({ preventScroll: true });
                    return;
                }
                if (!event.shiftKey && active === last) {
                    event.preventDefault();
                    first.focus({ preventScroll: true });
                    return;
                }
            }

            if (event.key !== "Escape") return;
            event.preventDefault();
            closeDrawer(true);
        };

        const handlePointerDown = (event: PointerEvent) => {
            const target = event.target;
            if (!target || typeof target !== "object") return;
            // Let the drawer Scrim handle its own click so it can close and
            // restore focus instead of hiding before pointerup/click fires.
            if (
                typeof (target as Element).closest === "function" &&
                (target as Element).closest(
                    '[data-panel="dashboard-drawer-scrim"]',
                )
            ) {
                return;
            }
            if (
                sourceDrawerRef.current &&
                !sourceDrawerRef.current.contains(target as Node) &&
                !drawerTriggerRef.current?.contains(target as Node)
            ) {
                setDrawerOpen(false);
            }
        };

        document.addEventListener("keydown", handleKeyDown);
        document.addEventListener("pointerdown", handlePointerDown);
        return () => {
            document.removeEventListener("keydown", handleKeyDown);
            document.removeEventListener("pointerdown", handlePointerDown);
        };
    }, [closeDrawer, drawerOpen]);

    useEffect(() => {
        if (!drawerOpen) return;
        window.setTimeout(() => {
            const drawer = sourceDrawerRef.current;
            const firstFocusable = drawer?.querySelector<HTMLElement>(
                DRAWER_FOCUSABLE_SELECTOR,
            );
            (firstFocusable ?? drawer)?.focus({ preventScroll: true });
        }, 0);
    }, [drawerOpen]);

    useEffect(() => {
        const media = window.matchMedia(NARROW_WORKSPACE_MEDIA_QUERY);
        const update = () => setNarrowViewport(media.matches);
        update();
        media.addEventListener("change", update);
        return () => media.removeEventListener("change", update);
    }, []);

    useEffect(() => {
        const media = window.matchMedia(MOBILE_DETAIL_MEDIA_QUERY);
        const handleChange = () => {
            if (!media.matches) setDrawerOpen(false);
        };
        media.addEventListener("change", handleChange);
        return () => media.removeEventListener("change", handleChange);
    }, []);

    const toggleCollapsed = () => {
        const nextCollapsed = !collapsed;
        setCollapsed(nextCollapsed);
        writeBrowserStorage(
            SIDEBAR_COLLAPSED_STORAGE_KEY,
            String(nextCollapsed),
        );
    };

    return {
        /** What the user chose. */
        collapsed,
        /** What the sidebar shows: a narrow page folds it, a drawer never is. */
        sidebarCollapsed: (collapsed || narrowViewport) && !drawerOpen,
        drawerOpen,
        setDrawerOpen,
        closeDrawer,
        sourceDrawerRef,
        drawerTriggerRef,
        toggleCollapsed,
    };
}
