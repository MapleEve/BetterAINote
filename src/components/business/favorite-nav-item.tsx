import type * as React from "react";

import { CountBadge } from "@/components/ui/count-badge";
import { NavItem, type NavItemProps } from "./nav-item";

export type FavoriteNavItemProps = Omit<NavItemProps, "tone" | "trailing"> & {
    count?: React.ReactNode;
};

/** A saved view of the library, for example all recordings. */
export function FavoriteNavItem({
    collapsed,
    count,
    selected,
    ...props
}: FavoriteNavItemProps) {
    return (
        <NavItem
            collapsed={collapsed}
            selected={selected}
            trailing={
                count === undefined || collapsed ? null : (
                    <CountBadge tone={selected ? "active" : "neutral"}>
                        {count}
                    </CountBadge>
                )
            }
            {...props}
        />
    );
}
