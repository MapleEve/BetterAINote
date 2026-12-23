import { useId } from "react";
import { RefreshGlyph } from "@/components/icons/glyphs";
import { IconButton } from "@/components/ui/icon-button";
import { cn } from "@/lib/utils";
import styles from "./sync-pill.module.css";

/** `paused` means updates only happen when asked for. */
export type SyncPillState = "ok" | "syncing" | "error" | "paused";

export type SyncPillProps = {
    actionLabel?: string;
    busy?: boolean;
    collapsed?: boolean;
    detail?: string;
    onSync?: () => void;
    state: SyncPillState;
    title: string;
};

/** Footer of the sidebar: how fresh the library is and a way to update it now. */
export function SyncPill({
    actionLabel,
    busy = false,
    collapsed = false,
    detail,
    onSync,
    state,
    title,
}: SyncPillProps) {
    const id = useId();
    return (
        <div
            data-slot="sync-pill"
            data-panel="dashboard-sync"
            data-state={state}
            className={cn(
                styles.pill,
                styles[state],
                collapsed && styles.collapsed,
            )}
            title={
                collapsed
                    ? [title, detail].filter(Boolean).join(" · ")
                    : undefined
            }
        >
            <span aria-hidden="true" className={styles.dot} />
            <div className={cn(styles.text, collapsed && "sr-only")} id={id}>
                <div className={styles.title}>{title}</div>
                {detail ? (
                    <div className={styles.detail} title={detail}>
                        {detail}
                    </div>
                ) : null}
            </div>
            {onSync && !collapsed ? (
                <IconButton
                    aria-busy={busy}
                    aria-describedby={id}
                    aria-label={actionLabel}
                    data-control="dashboard-sync"
                    disabled={busy}
                    onClick={onSync}
                >
                    <RefreshGlyph />
                </IconButton>
            ) : null}
        </div>
    );
}
