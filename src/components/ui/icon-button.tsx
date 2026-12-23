import type * as React from "react";

import { cn } from "@/lib/utils";
import styles from "./icon-button.module.css";

/**
 * `md` is the standard control, `titlebar` sits in the window title bar,
 * `close` closes panels, popovers and banners, `dialog` closes a dialog,
 * `dismiss` clears one row or field, `inline` lives inside a chip.
 */
export type IconButtonSize =
    | "md"
    | "titlebar"
    | "close"
    | "dialog"
    | "dismiss"
    | "inline";

export type IconButtonProps = React.ComponentProps<"button"> & {
    /** Short count shown on the corner, for example unread notifications. */
    badge?: React.ReactNode;
    raised?: boolean;
    size?: IconButtonSize;
};

export function IconButton({
    badge,
    children,
    className,
    raised = false,
    size = "md",
    type = "button",
    ...props
}: IconButtonProps) {
    return (
        <button
            data-slot="icon-button"
            data-size={size}
            type={type}
            className={cn(
                styles.button,
                size !== "md" && styles[size],
                raised && styles.raised,
                className,
            )}
            {...props}
        >
            {children}
            {badge ? (
                <span aria-hidden="true" className={styles.badge}>
                    {badge}
                </span>
            ) : null}
        </button>
    );
}
