import type * as React from "react";
import { cn } from "@/lib/utils";
import styles from "./skeleton.module.css";

/** Loading placeholder. Its size is layout, so the caller sets it. */
export function Skeleton({
    className,
    shape = "block",
    ...props
}: React.ComponentProps<"span"> & { shape?: "block" | "round" }) {
    return (
        <span
            aria-hidden="true"
            data-slot="skeleton"
            data-shape={shape}
            className={cn(
                styles.skeleton,
                shape === "round" && styles.round,
                className,
            )}
            {...props}
        />
    );
}
