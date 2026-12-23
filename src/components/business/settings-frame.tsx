import type * as React from "react";

import { cn } from "@/lib/utils";
import styles from "./settings-frame.module.css";

/** Header above, rail and pane below. A dialog or a window provides the shell. */
export function SettingsFrame({
    actions,
    badge,
    children,
    compactNavigation,
    navigation,
    subtitle,
    subtitleId,
    title,
    titleId,
    titleAs: Title = "div",
}: {
    /** Trailing controls of the header, such as the close button. */
    actions?: React.ReactNode;
    badge: React.ReactNode;
    children: React.ReactNode;
    /** Replaces the rail when there is no room for it. */
    compactNavigation: React.ReactNode;
    navigation: React.ReactNode;
    subtitle: React.ReactNode;
    subtitleId?: string;
    title: React.ReactNode;
    titleId?: string;
    /** `h1` when the frame is the whole page. */
    titleAs?: "div" | "h1";
}) {
    return (
        <>
            <header className={styles.header} data-slot="settings-header">
                <span aria-hidden="true" className={styles.badge}>
                    {badge}
                </span>
                <div className={styles.identity}>
                    <Title className={styles.title} id={titleId}>
                        {title}
                    </Title>
                    <div className={styles.subtitle} id={subtitleId}>
                        {subtitle}
                    </div>
                </div>
                {actions}
            </header>
            <div className={styles.body}>
                <div className={styles.compact}>{compactNavigation}</div>
                {navigation}
                {children}
            </div>
        </>
    );
}

/** The dialog's surface for a flow that owns the whole window. */
export function SettingsWindow({
    className,
    ...props
}: React.ComponentProps<"div">) {
    return (
        <div
            data-slot="settings-window"
            className={cn(styles.window, className)}
            {...props}
        />
    );
}
