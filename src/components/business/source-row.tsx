import { PlusGlyph, RefreshGlyph } from "@/components/icons/glyphs";
import { CountBadge, type CountBadgeTone } from "@/components/ui/count-badge";
import { cn } from "@/lib/utils";
import { NavItem, type NavItemProps } from "./nav-item";
import { SourceMark } from "./source-mark";
import styles from "./source-row.module.css";

export type SourceRowState =
    | "connected-active"
    | "connected-idle"
    | "syncing"
    | "sync-error"
    | "no-results"
    | "needs-setup"
    | "expired"
    | "disabled";

export type SourceRowAction = {
    ariaLabel: string;
    kind: "connect" | "reauth" | "retry";
    label: string;
    onRun: () => void;
};

export type SourceRowProps = Omit<
    NavItemProps,
    "icon" | "label" | "tone" | "trailing"
> & {
    action?: SourceRowAction | null;
    count: number;
    label: string;
    provider: string;
    state: SourceRowState;
};

const STATUS_CLASS: Record<SourceRowState, string | null> = {
    "connected-active": styles.idle,
    "connected-idle": styles.idle,
    disabled: styles.off,
    expired: styles.expired,
    "needs-setup": null,
    "no-results": styles.empty,
    "sync-error": styles.error,
    syncing: styles.syncing,
};

const TONE: Record<SourceRowState, NavItemProps["tone"]> = {
    "connected-active": "strong",
    "connected-idle": "default",
    disabled: "quiet",
    expired: "default",
    "needs-setup": "quiet",
    "no-results": "quiet",
    "sync-error": "strong",
    syncing: "default",
};

function countTone(state: SourceRowState): CountBadgeTone {
    if (state === "connected-active") return "active";
    if (state === "sync-error") return "danger";
    if (state === "no-results") return "void";
    return "neutral";
}

/**
 * One provider in the sidebar. The row selects the source; the pill inside runs
 * the action its state calls for. It cannot be a nested native button, so it is
 * a span with the button role and its own keys.
 */
export function SourceRow({
    action,
    className,
    collapsed = false,
    count,
    label,
    provider,
    state,
    ...props
}: SourceRowProps) {
    const statusClass = STATUS_CLASS[state];
    const showCount = !action || action.kind === "retry";
    return (
        <NavItem
            data-provider={provider}
            data-state={state}
            className={cn(styles.row, collapsed && styles.collapsed, className)}
            collapsed={collapsed}
            icon={
                <SourceMark
                    faded={state === "needs-setup" || state === "disabled"}
                    label={label}
                    provider={provider}
                />
            }
            label={label}
            tone={TONE[state]}
            trailing={
                <>
                    {statusClass ? (
                        <span
                            aria-hidden="true"
                            className={cn(styles.status, statusClass)}
                            data-part="source-provider-status"
                        />
                    ) : null}
                    {showCount && !collapsed ? (
                        <CountBadge
                            className={cn(action && styles.retriable)}
                            data-part="source-provider-count"
                            tone={countTone(state)}
                        >
                            {count}
                        </CountBadge>
                    ) : null}
                    {action && !collapsed ? (
                        // biome-ignore lint/a11y/useSemanticElements: a native button cannot be nested in the row button.
                        <span
                            aria-label={action.ariaLabel}
                            className={cn(styles.action, styles[action.kind])}
                            data-action={
                                action.kind === "retry"
                                    ? "retry-sync"
                                    : action.kind
                            }
                            data-part="source-provider-action"
                            onClick={(event) => {
                                event.stopPropagation();
                                action.onRun();
                            }}
                            onKeyDown={(event) => {
                                if (event.key !== "Enter" && event.key !== " ")
                                    return;
                                event.preventDefault();
                                event.stopPropagation();
                                action.onRun();
                            }}
                            role="button"
                            tabIndex={0}
                        >
                            {action.kind === "connect" ? (
                                <PlusGlyph />
                            ) : (
                                <RefreshGlyph />
                            )}
                            {action.label}
                        </span>
                    ) : null}
                </>
            }
            {...props}
        />
    );
}
