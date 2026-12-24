"use client";

import type { ComponentProps, Ref } from "react";
import {
    TitlebarAvatarButton,
    WindowTitlebar,
} from "@/components/business/window-titlebar";
import { RefreshGlyph } from "@/components/icons/glyphs";
import { useLanguage } from "@/components/language-provider";
import { IconButton } from "@/components/ui/icon-button";
import { ActivityCenter } from "@/features/dashboard/components/activity-center";
import { LibrarySearch } from "@/features/dashboard/components/library-search";
import { SettingsDialog } from "@/features/settings/components/settings-dialog";

type ActivityProps = ComponentProps<typeof ActivityCenter>;

type DashboardTitlebarProps = {
    search: ComponentProps<typeof LibrarySearch>;
    sync: {
        busy: boolean;
        onSync: () => void;
        status: ActivityProps["status"];
        actionState: ActivityProps["syncActionState"];
    };
    activity: Omit<
        ActivityProps,
        "language" | "t" | "syncBusy" | "onSync" | "status" | "syncActionState"
    >;
    settings: {
        open: boolean;
        onOpenChange: (open: boolean) => void;
        onOpen: () => void;
        triggerRef: Ref<HTMLButtonElement>;
        userName: string;
    };
};

/** The window title bar: search, sync, notices and settings. */
export function DashboardTitlebar({
    search,
    sync,
    activity,
    settings,
}: DashboardTitlebarProps) {
    const { language, t } = useLanguage();
    return (
        <WindowTitlebar data-panel="dashboard-titlebar">
            <LibrarySearch {...search} />
            <IconButton
                aria-busy={sync.busy}
                aria-label={t("recordingDetail.shell.sync")}
                data-control="dashboard-titlebar-sync"
                disabled={sync.busy}
                onClick={sync.onSync}
                size="titlebar"
                title={t("recordingDetail.shell.sync")}
            >
                <RefreshGlyph />
            </IconButton>
            <ActivityCenter
                {...activity}
                language={language}
                onSync={sync.onSync}
                status={sync.status}
                syncActionState={sync.actionState}
                syncBusy={sync.busy}
                t={t}
            />
            <SettingsDialog
                onOpenChange={settings.onOpenChange}
                open={settings.open}
                trigger={
                    <TitlebarAvatarButton
                        aria-label={t("recordingDetail.shell.openSettings")}
                        data-control="dashboard-settings"
                        name={settings.userName}
                        onClick={settings.onOpen}
                        ref={settings.triggerRef}
                    />
                }
            />
        </WindowTitlebar>
    );
}
