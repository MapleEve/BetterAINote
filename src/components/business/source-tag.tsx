import type * as React from "react";

import { cn } from "@/lib/utils";
import { SourceMark } from "./source-mark";
import { findSourceProviderMark } from "./source-providers";
import styles from "./source-tag.module.css";

export function SourceTag({
    className,
    label,
    provider,
    ...props
}: Omit<React.ComponentProps<"span">, "children"> & {
    label?: string;
    provider: string;
}) {
    const text = label ?? findSourceProviderMark(provider)?.label ?? provider;
    return (
        <span
            data-slot="source-tag"
            data-provider={provider}
            className={cn(styles.tag, className)}
            {...props}
        >
            <SourceMark label={text} provider={provider} size="tag" />
            {text}
        </span>
    );
}
