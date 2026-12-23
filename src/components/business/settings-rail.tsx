import type * as React from "react";

import { cn } from "@/lib/utils";
import styles from "./settings-rail.module.css";

export function SettingsRail({
    className,
    ...props
}: React.ComponentProps<"nav">) {
    return (
        <nav
            data-slot="settings-rail"
            className={cn(styles.rail, className)}
            {...props}
        />
    );
}

export function SettingsRailGroup({
    children,
    label,
}: {
    children: React.ReactNode;
    label: React.ReactNode;
}) {
    return (
        <fieldset className={styles.group} data-slot="settings-rail-group">
            <legend className={styles.label}>{label}</legend>
            {children}
        </fieldset>
    );
}

export type SettingsRailItemProps = Omit<
    React.ComponentProps<"button">,
    "children"
> & {
    icon: React.ReactNode;
    label: React.ReactNode;
    /** Opens a page of settings, or one step of a flow. */
    kind?: "page" | "step";
    selected: boolean;
};

export function SettingsRailItem({
    className,
    icon,
    kind = "page",
    label,
    selected,
    ...props
}: SettingsRailItemProps) {
    return (
        <button
            data-slot="settings-rail-item"
            type="button"
            aria-current={selected ? kind : undefined}
            className={cn(styles.item, className)}
            {...props}
        >
            {icon}
            <span className={styles.text}>{label}</span>
        </button>
    );
}
