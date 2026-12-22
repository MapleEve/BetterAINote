import type * as React from "react";

import { cn } from "@/lib/utils";
import styles from "./spinner.module.css";

export function Spinner({
    className,
    size = "md",
    ...props
}: React.ComponentProps<"span"> & { size?: "md" | "sm" | "xs" }) {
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
