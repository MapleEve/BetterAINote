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

function PopoverClose({
    ...props
}: React.ComponentProps<typeof PopoverPrimitive.Close>) {
    return <PopoverPrimitive.Close data-slot="popover-close" {...props} />;
}

type PopoverSurfaceOptions = {
    padding?: "md" | "sm" | "none";
    /** `card` is the softer, rounder sheet used for the title preview. */
    surface?: "menu" | "card";
};

function surfaceClassName(
    { padding = "md", surface = "menu" }: PopoverSurfaceOptions,
    className?: string,
) {
    return cn(
        styles.surface,
        padding !== "md" && styles[padding],
        surface === "card" && styles.card,
        className,
    );
}

function PopoverContent({
    className,
    align = "center",
    padding,
    sideOffset = 4,
    surface,
    ...props
}: React.ComponentProps<typeof PopoverPrimitive.Content> &
    PopoverSurfaceOptions) {
    return (
        <PopoverPortal>
            <PopoverPrimitive.Content
                data-slot="popover-content"
                align={align}
                sideOffset={sideOffset}
                className={cn(
                    surfaceClassName({ padding, surface }, className),
                    styles.content,
                )}
                {...props}
            />
        </PopoverPortal>
    );
}

/** The same sheet in the normal flow, without any floating behaviour. */
function PopoverSurface({
    className,
    padding,
    surface,
    ...props
}: React.ComponentProps<"div"> & PopoverSurfaceOptions) {
    return (
        <div
            data-slot="popover-surface"
            className={surfaceClassName({ padding, surface }, className)}
            {...props}
        />
    );
}

function PopoverArrow({
    className,
    ...props
}: React.ComponentProps<typeof PopoverPrimitive.Arrow>) {
    return (
        <PopoverPrimitive.Arrow
            data-slot="popover-arrow"
            className={cn("fill-popover stroke-border", className)}
            {...props}
        />
    );
}

export {
    Popover,
    PopoverAnchor,
    PopoverArrow,
    PopoverClose,
    PopoverContent,
    PopoverPortal,
    PopoverSurface,
    PopoverTrigger,
};
