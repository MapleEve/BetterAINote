"use client";

import * as PopoverPrimitive from "@radix-ui/react-popover";
import type * as React from "react";

import { cn } from "@/lib/utils";
import styles from "./popover.module.css";

function Popover({
    ...props
}: React.ComponentProps<typeof PopoverPrimitive.Root>) {
    return <PopoverPrimitive.Root data-slot="popover" {...props} />;
}

function PopoverTrigger({
    ...props
}: React.ComponentProps<typeof PopoverPrimitive.Trigger>) {
    return <PopoverPrimitive.Trigger data-slot="popover-trigger" {...props} />;
}

function PopoverAnchor({
    ...props
}: React.ComponentProps<typeof PopoverPrimitive.Anchor>) {
    return <PopoverPrimitive.Anchor data-slot="popover-anchor" {...props} />;
}

function PopoverPortal({
    ...props
}: React.ComponentProps<typeof PopoverPrimitive.Portal>) {
    return <PopoverPrimitive.Portal data-slot="popover-portal" {...props} />;
}

function PopoverContent({
    className,
    align = "center",
    padding = "md",
    sideOffset = 4,
    ...props
}: React.ComponentProps<typeof PopoverPrimitive.Content> & {
    padding?: "md" | "sm" | "none";
}) {
    return (
        <PopoverPortal>
            <PopoverPrimitive.Content
                data-slot="popover-content"
                align={align}
                sideOffset={sideOffset}
                className={cn(
                    styles.content,
                    padding !== "md" && styles[padding],
                    className,
                )}
                {...props}
            />
        </PopoverPortal>
    );
}

export {
    Popover,
    PopoverAnchor,
    PopoverContent,
    PopoverPortal,
    PopoverTrigger,
};
