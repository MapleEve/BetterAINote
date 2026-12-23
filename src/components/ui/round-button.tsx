import type * as React from "react";

import { cn } from "@/lib/utils";
import styles from "./round-button.module.css";

export type RoundButtonProps = React.ComponentProps<"button"> & {
    size?: "md" | "sm" | "play";
};

export function RoundButton({
    className,
    size = "md",
    type = "button",
    ...props
}: RoundButtonProps) {
    return (
        <button
            data-slot="round-button"
            data-size={size}
            type={type}
            className={cn(
                styles.button,
                size !== "md" && styles[size],
                className,
            )}
            {...props}
        />
    );
}
