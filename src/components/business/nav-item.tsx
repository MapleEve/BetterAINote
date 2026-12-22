import type * as React from "react";

import { cn } from "@/lib/utils";
import styles from "./nav-item.module.css";

export type NavItemProps = Omit<React.ComponentProps<"button">, "children"> & {
    collapsed?: boolean;
    icon: React.ReactNode;
    label: React.ReactNode;
    selected: boolean;
    tone?: "default" | "quiet" | "strong";
    trailing?: React.ReactNode;
};

/** Row of the sidebar. Collapsed, only the icon and its overlay remain. */
export function NavItem({
    className,
    collapsed = false,
    icon,
    label,
    selected,
    tone = "default",
    trailing,
    type = "button",
    ...props
}: NavItemProps) {
    return (
        <button
            data-slot="nav-item"
            type={type}
            aria-pressed={selected}
            className={cn(
                styles.item,
                tone !== "default" && styles[tone],
                collapsed && styles.collapsed,
                className,
            )}
            {...props}
        >
            {icon}
            {collapsed ? (
                <span className="sr-only">{label}</span>
            ) : (
                <span className={styles.label}>{label}</span>
            )}
            {trailing}
        </button>
    );
}
