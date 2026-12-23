"use client";

import * as DialogPrimitive from "@radix-ui/react-dialog";
import type * as React from "react";

import { cn } from "@/lib/utils";
import styles from "./dialog.module.css";

type DialogPortalWrapperProps = React.ComponentProps<"div"> & {
    [key: `data-${string}`]: string | undefined;
};
type DialogOverlayProps = React.ComponentProps<
    typeof DialogPrimitive.Overlay
> & {
    [key: `data-${string}`]: string | undefined;
};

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

function DialogOverlay({ className, ...props }: DialogOverlayProps) {
    return (
        <DialogPrimitive.Overlay
            data-slot="dialog-overlay"
            className={cn(styles.scrim, className)}
            {...props}
        />
    );
}

/** `sm` asks one question, `lg` is a workspace of its own such as settings. */
function DialogContent({
    children,
    className,
    overlayProps,
    portalWrapperProps,
    size = "sm",
    ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
    overlayProps?: DialogOverlayProps;
    portalWrapperProps?: DialogPortalWrapperProps;
    size?: "sm" | "lg";
}) {
    const overlay = <DialogOverlay {...overlayProps} />;
    const content = (
        <DialogPrimitive.Content
            data-slot="dialog-content"
            data-size={size}
            className={cn(styles.dialog, styles[size], className)}
            {...props}
        >
            {children}
        </DialogPrimitive.Content>
    );

    // Direct children of the portal: it keeps each one mounted until its
    // closing animation ends, which it cannot do through a fragment.
    return portalWrapperProps ? (
        <DialogPrimitive.Portal>
            <div {...portalWrapperProps}>
                {overlay}
                {content}
            </div>
        </DialogPrimitive.Portal>
    ) : (
        <DialogPrimitive.Portal>
            {overlay}
            {content}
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

function DialogDescription({
    className,
    ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
    return (
        <DialogPrimitive.Description
            data-slot="dialog-description"
            className={cn(styles.description, className)}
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
    DialogTitle,
    DialogTrigger,
};
