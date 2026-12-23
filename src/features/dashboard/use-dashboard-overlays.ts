"use client";

import { useEffect, useState } from "react";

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
