import type * as React from "react";

import styles from "./settings-frame.module.css";

/** Header above, rail and pane below. A dialog or a window provides the shell. */
export function SettingsFrame({
    actions,
    badge,
    children,
    compactNavigation,
    navigation,
    subtitle,
    title,
}: {
    /** Trailing controls of the header, such as the close button. */
    actions?: React.ReactNode;
    badge: React.ReactNode;
    children: React.ReactNode;
    /** Replaces the rail when there is no room for it. */
    compactNavigation: React.ReactNode;
    navigation: React.ReactNode;
    subtitle: React.ReactNode;
    title: React.ReactNode;
}) {
    return (
        <>
            <header className={styles.header} data-slot="settings-header">
                <span aria-hidden="true" className={styles.badge}>
                    {badge}
                </span>
                <div className={styles.identity}>
                    <div className={styles.title}>{title}</div>
                    <div className={styles.subtitle}>{subtitle}</div>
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
