import type * as React from "react";
import { cn } from "@/lib/utils";
import styles from "./skeleton.module.css";

export type SkeletonSize = "xs" | "sm" | "md" | "lg" | "row";

/** Loading placeholder. Width is layout; height uses a named size. */
export function Skeleton({
    className,
    shape = "block",
    size,
    ...props
}: React.ComponentProps<"span"> & {
    shape?: "block" | "round";
    size?: SkeletonSize;
}) {
    return (
        <span
            aria-hidden="true"
            data-slot="skeleton"
            data-shape={shape}
            data-size={size}
            className={cn(
                styles.skeleton,
                shape === "round" && styles.round,
                size && styles[size],
                className,
            )}
            {...props}
        />
    );
}
