"use client";

import * as DialogPrimitive from "@radix-ui/react-dialog";
import type * as React from "react";

import { cn } from "@/lib/utils";
import styles from "./dialog.module.css";

function Dialog(props: React.ComponentProps<typeof DialogPrimitive.Root>) {
    return <DialogPrimitive.Root data-slot="dialog" {...props} />;
}

function DialogTrigger(
    props: React.ComponentProps<typeof DialogPrimitive.Trigger>,
) {
    return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />;
}

function DialogClose(
    props: React.ComponentProps<typeof DialogPrimitive.Close>,
) {
    return <DialogPrimitive.Close data-slot="dialog-close" {...props} />;
}

function DialogOverlay({
    className,
    ...props
}: React.ComponentProps<typeof DialogPrimitive.Overlay>) {
    return (
        <DialogPrimitive.Overlay
            data-slot="dialog-overlay"
            className={cn(styles.scrim, className)}
            {...props}
        />
    );
}

type DialogSize = "sm" | "lg";

/** The shell alone, for showing a dialog that is not open over the page. */
function DialogSurface({
    className,
    size = "sm",
    ...props
}: React.ComponentProps<"div"> & { size?: DialogSize }) {
    return (
        <div
            data-slot="dialog-surface"
            className={cn(styles.surface, styles[size], className)}
            {...props}
        />
    );
}

/** `sm` asks one question, `lg` is a workspace of its own such as settings. */
function DialogContent({
    children,
    className,
    size = "sm",
    ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
    size?: DialogSize;
}) {
    // Direct children of the portal: it keeps each one mounted until its
    // closing animation ends, which it cannot do through a fragment.
    return (
        <DialogPrimitive.Portal>
            <DialogOverlay />
            <DialogPrimitive.Content
                data-slot="dialog-content"
                data-size={size}
                className={cn(
                    styles.surface,
                    styles.dialog,
                    styles[size],
                    className,
                )}
                {...props}
            >
                {children}
            </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
    );
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
    return (
        <div
            data-slot="dialog-header"
            className={cn(styles.header, className)}
            {...props}
        />
    );
}

function DialogBody({ className, ...props }: React.ComponentProps<"div">) {
    return (
        <div
            data-slot="dialog-body"
            className={cn(styles.body, className)}
            {...props}
        />
    );
}

function DialogFooter({ className, ...props }: React.ComponentProps<"div">) {
    return (
        <div
            data-slot="dialog-footer"
            className={cn(styles.footer, className)}
            {...props}
        />
    );
}

function DialogTitle({
    className,
    ...props
}: React.ComponentProps<typeof DialogPrimitive.Title>) {
    return (
        <DialogPrimitive.Title
            data-slot="dialog-title"
            className={cn(styles.title, className)}
            {...props}
        />
    );
}

/** Reads like the rest of the body it sits in. */
function DialogDescription(
    props: React.ComponentProps<typeof DialogPrimitive.Description>,
) {
    return (
        <DialogPrimitive.Description
            data-slot="dialog-description"
            {...props}
        />
    );
}

export {
    Dialog,
    DialogBody,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogOverlay,
    DialogSurface,
    DialogTitle,
    DialogTrigger,
};
