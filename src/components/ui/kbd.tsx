import type * as React from "react";

import { cn } from "@/lib/utils";
import styles from "./kbd.module.css";

export function Kbd({
    className,
    size = "sm",
    ...props
}: React.ComponentProps<"kbd"> & { size?: "sm" | "md" }) {
    return (
        <kbd
            data-slot="kbd"
            className={cn(styles.kbd, size === "md" && styles.md, className)}
            {...props}
        />
    );
}
