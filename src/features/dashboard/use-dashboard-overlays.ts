"use client";

import { useEffect, useState } from "react";
import type { CanonicalSettingsSection } from "@/types/settings";

const SETTINGS_DATA_SOURCE_PROVIDER_STORAGE_KEY =
    "settings-data-source-provider";

/**
 * Which popover or dialog of the page is open. Opening the settings dialog
 * closes everything behind it, also what other owners keep.
 */
export function useDashboardOverlays({
    closeActivity,
    setDrawerOpen,
    setTagFilterOpen,
}: {
    closeActivity: () => void;
    setDrawerOpen: (open: boolean) => void;
    setTagFilterOpen: (open: boolean) => void;
}) {
    const [searchOpen, setSearchOpen] = useState(false);
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [moreOpen, setMoreOpen] = useState(false);
    const [tagOpen, setTagOpen] = useState(false);

    useEffect(() => {
        if (settingsOpen) {
            setSearchOpen(false);
            closeActivity();
            setDrawerOpen(false);
            setMoreOpen(false);
            setTagOpen(false);
            setTagFilterOpen(false);
        }
    }, [closeActivity, setDrawerOpen, settingsOpen, setTagFilterOpen]);

    return {
        searchOpen,
        setSearchOpen,
        settingsOpen,
        setSettingsOpen,
        moreOpen,
        setMoreOpen,
        tagOpen,
        setTagOpen,
    };
}

/**
 * Who makes way for whom. Kept apart from the state above, because the rename
 * preview needs to know whether the settings are open.
 */
export function overlayActions({
    overlays: {
        setSearchOpen,
        setSettingsOpen,
        setMoreOpen,
        tagOpen,
        setTagOpen,
    },
    activity: { setActivityOpen, toggleActivity },
    ai,
    setDrawerOpen,
    setTagFilterOpen,
}: {
    overlays: ReturnType<typeof useDashboardOverlays>;
    activity: {
        setActivityOpen: (open: boolean) => void;
        toggleActivity: () => void;
    };
    ai: { hide: () => void; dismiss: () => void };
    setDrawerOpen: (open: boolean) => void;
    setTagFilterOpen: (open: boolean) => void;
}) {
    /** What closes when the detail pane changes or one of its menus opens. */
    function closePopovers() {
        setSearchOpen(false);
        setActivityOpen(false);
        setMoreOpen(false);
        setTagOpen(false);
        ai.hide();
    }

    function openSettings(section: CanonicalSettingsSection) {
        setSearchOpen(false);
        setActivityOpen(false);
        setDrawerOpen(false);
        setMoreOpen(false);
        setTagOpen(false);
        setTagFilterOpen(false);
        ai.dismiss();
        window.history.replaceState(null, "", `/dashboard#${section}`);
        setSettingsOpen(true);
    }

    return {
        closePopovers,
        openSettings,
        /** The data sources settings, with this source already picked. */
        openSourceSettings(provider: string) {
            window.localStorage.setItem(
                SETTINGS_DATA_SOURCE_PROVIDER_STORAGE_KEY,
                provider,
            );
            openSettings("data-sources");
        },
        changeSearchOpen(open: boolean) {
            if (open) {
                setActivityOpen(false);
                setMoreOpen(false);
                setTagOpen(false);
                ai.hide();
                setDrawerOpen(false);
            }
            setSearchOpen(open);
        },
        toggleNotices() {
            setSearchOpen(false);
            setMoreOpen(false);
            setTagOpen(false);
            ai.hide();
            toggleActivity();
        },
        openDrawer() {
            setSearchOpen(false);
            setActivityOpen(false);
            setDrawerOpen(true);
        },
        changeMoreOpen(open: boolean) {
            if (open) closePopovers();
            setMoreOpen(open);
        },
        openNotices() {
            closePopovers();
            setActivityOpen(true);
        },
        /** The title editor opens where the preview and the tags hang. */
        makeWayForRename() {
            ai.hide();
            setTagOpen(false);
        },
        makeWayForDelete() {
            setMoreOpen(false);
            setTagOpen(false);
            ai.hide();
        },
        toggleTagManager() {
            const nextOpen = !tagOpen;
            closePopovers();
            setTagOpen(nextOpen);
        },
    };
}
