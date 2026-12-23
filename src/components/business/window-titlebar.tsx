import { Search } from "lucide-react";
import type * as React from "react";

import { Kbd } from "@/components/ui/kbd";
import { cn } from "@/lib/utils";
import styles from "./window-titlebar.module.css";

/**
 * Unified title bar: the window's own controls, search and the global actions
 * share one row. Everything except the controls moves the desktop window.
 */
export function WindowTitlebar({
    children,
    className,
    ...props
}: React.ComponentProps<"header">) {
    return (
        <header
            data-slot="window-titlebar"
            className={cn(styles.titlebar, className)}
            {...props}
        >
            <div className={styles.actions}>{children}</div>
        </header>
    );
}

/**
 * The same row for pages without global actions. It only exists while the
 * desktop window shows its traffic lights, and stays put when the page scrolls.
 */
export function WindowDragBar() {
    return (
        <div
            aria-hidden="true"
            data-slot="window-drag-bar"
            className={cn(styles.titlebar, styles.dragBar)}
        />
    );
}

export function TitlebarSearchButton({
    children,
    className,
    shortcut,
    ...props
}: React.ComponentProps<"button"> & { shortcut?: string }) {
    return (
        <button
            data-slot="titlebar-search"
            type="button"
            className={cn(styles.search, className)}
            {...props}
        >
            <Search aria-hidden="true" />
            <span className={styles.placeholder}>{children}</span>
            {shortcut ? <Kbd aria-hidden="true">{shortcut}</Kbd> : null}
        </button>
    );
}

export function TitlebarAvatarButton({
    className,
    name,
    ...props
}: Omit<React.ComponentProps<"button">, "children"> & { name: string }) {
    return (
        <button
            data-slot="titlebar-avatar"
            type="button"
            className={cn(styles.avatar, className)}
            {...props}
        >
            {Array.from(name.trim())[0]?.toUpperCase()}
        </button>
    );
}
