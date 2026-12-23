import type * as React from "react";

import { cn } from "@/lib/utils";
import styles from "./spinner.module.css";

export function Spinner({
    className,
    size = "md",
    ...props
}: React.ComponentProps<"span"> & {
    /** `line` is the thin one inside a banner icon. */ size?:
        | "md"
        | "sm"
        | "xs"
        | "line";
}) {
    return (
        <span
            data-slot="spinner"
            className={cn(
                styles.spinner,
                size !== "md" && styles[size],
                className,
            )}
            {...props}
        />
    );
}
