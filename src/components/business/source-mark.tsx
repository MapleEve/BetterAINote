import type * as React from "react";

import { cn } from "@/lib/utils";
import styles from "./source-mark.module.css";
import { findSourceProviderMark } from "./source-providers";

export type SourceMarkProps = Omit<React.ComponentProps<"span">, "children"> & {
    /** Not usable yet: drawn in grey. */
    faded?: boolean;
    /** Used for the letter of a provider without a logo. */
    label?: string;
    provider: string;
    size?: "card" | "row" | "nav" | "tag" | "chip" | "mini";
};

export function SourceMark({
    className,
    faded = false,
    label,
    provider,
    size = "nav",
    ...props
}: SourceMarkProps) {
    const mark = findSourceProviderMark(provider);
    return (
        <span
            aria-hidden="true"
            data-slot="source-mark"
            data-variant={mark?.icon ? "image" : "letter"}
            className={cn(
                styles.mark,
                styles[size],
                mark?.cover && styles.cover,
                mark?.ink && styles.ink,
                !mark?.icon && styles.letter,
                faded && styles.faded,
                className,
            )}
            {...props}
        >
            {mark?.icon ? (
                // biome-ignore lint/performance/noImgElement: provider marks are fixed local assets.
                <img alt="" src={mark.icon} />
            ) : (
                (mark?.letter ??
                Array.from((label ?? provider).trim())[0]?.toUpperCase() ??
                "·")
            )}
        </span>
    );
}
