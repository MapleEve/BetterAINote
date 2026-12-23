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
import type { useActivityFocus } from "@/features/dashboard/use-activity-focus";
import type { useActivityNotices } from "@/features/dashboard/use-activity-notices";
import type { useDashboardSync } from "@/features/dashboard/use-dashboard-sync";
import { SettingsDialog } from "@/features/settings/components/settings-dialog";

type ActivityProps = ComponentProps<typeof ActivityCenter>;

type DashboardTitlebarProps = {
    search: ComponentProps<typeof LibrarySearch>;
    sync: ReturnType<typeof useDashboardSync>;
    activity: {
        focus: ReturnType<typeof useActivityFocus>;
        notices: ReturnType<typeof useActivityNotices>;
        onItemAction: ActivityProps["onItemAction"];
        onOpenItem: ActivityProps["onOpenItem"];
        onToggle: ActivityProps["onToggle"];
    };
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
    activity: { focus, notices, onItemAction, onOpenItem, onToggle },
    settings,
}: DashboardTitlebarProps) {
    const { language, t } = useLanguage();
    const onSync = () => void sync.runManualSync();
    return (
        <WindowTitlebar data-panel="dashboard-titlebar">
            <LibrarySearch {...search} />
            <IconButton
                aria-busy={sync.busy}
                aria-label={t("recordingDetail.shell.sync")}
                data-control="dashboard-titlebar-sync"
                disabled={sync.busy}
                onClick={onSync}
                size="titlebar"
                title={t("recordingDetail.shell.sync")}
            >
                <RefreshGlyph />
            </IconButton>
            <ActivityCenter
                anchorRef={focus.activityOverlayRef}
                hasProblem={notices.hasProblem}
                itemActionStates={notices.itemActionStates}
                items={notices.items}
                language={language}
                onClose={(restoreFocus) =>
                    focus.closeActivityOverlay({ restoreFocus })
                }
                onDismissItem={notices.dismiss}
                onItemAction={onItemAction}
                onOpenItem={onOpenItem}
                onSync={onSync}
                onToggle={onToggle}
                open={focus.activityOpen}
                panelRef={focus.activityPanelRef}
                panelState={notices.panelState}
                pendingCount={notices.pendingCount}
                status={{
                    line: sync.pillTitle,
                    state: sync.buttonState,
                    sub:
                        sync.buttonState === "error"
                            ? sync.errorText
                            : sync.pillDetail,
                }}
                syncActionState={sync.actionState}
                syncBusy={sync.busy}
                t={t}
                triggerRef={focus.activityTriggerRef}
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
