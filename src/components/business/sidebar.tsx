import type * as React from "react";

import { cn } from "@/lib/utils";
import styles from "./sidebar.module.css";

/** Glass column that holds the brand, the navigation and the sync state. */
export function Sidebar({
    children,
    className,
    collapsed = false,
    footer,
    navLabel,
    subtitle,
    ...props
}: React.ComponentProps<"aside"> & {
    collapsed?: boolean;
    footer: React.ReactNode;
    navLabel: string;
    subtitle: string;
}) {
    return (
        <aside
            data-slot="sidebar"
            data-state={collapsed ? "collapsed" : "expanded"}
            className={cn(
                styles.sidebar,
                collapsed && styles.collapsed,
                className,
            )}
            {...props}
        >
            <div className={styles.brand}>
                {/* biome-ignore lint/performance/noImgElement: the brand mark is a fixed local asset. */}
                <img alt="" src="/assets/logo-mark-steel.svg" />
                <div className={cn(collapsed && "sr-only")}>
                    <div className={styles.name}>BetterAINote</div>
                    <div className={styles.subtitle}>{subtitle}</div>
                </div>
            </div>
            <nav aria-label={navLabel} className={styles.nav}>
                {children}
            </nav>
            {footer ? <div className={styles.footer}>{footer}</div> : null}
        </aside>
    );
}

export function SidebarSection({
    children,
    collapsed = false,
    error,
    label,
    ...props
}: React.ComponentProps<"div"> & {
    collapsed?: boolean;
    error?: string | null;
    label: string;
}) {
    return (
        <>
            <div className={cn(styles.label, collapsed && "sr-only")}>
                {label}
            </div>
            {/* biome-ignore lint/a11y/useSemanticElements: a fieldset would not match a set of filter buttons. */}
            <div
                aria-label={label}
                className="flex flex-col gap-0.5"
                role="group"
                {...props}
            >
                {error ? (
                    <div className={styles.error} role="alert">
                        {error}
                    </div>
                ) : null}
                {children}
            </div>
        </>
    );
}
