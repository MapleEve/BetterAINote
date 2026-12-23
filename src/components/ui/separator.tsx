import type * as React from "react";

import { cn } from "@/lib/utils";
import styles from "./separator.module.css";

export function Separator({
    className,
    decorative = true,
    orientation = "horizontal",
    ...props
}: React.ComponentProps<"div"> & {
    decorative?: boolean;
    orientation?: "horizontal" | "vertical";
}) {
    return (
        <div
            data-slot="separator"
            role={decorative ? "none" : "separator"}
            aria-hidden={decorative ? true : undefined}
            data-orientation={orientation}
            className={cn(styles.separator, className)}
            {...props}
        />
    );
}
