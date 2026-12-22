"use client";

import { Check } from "lucide-react";
import { useTheme } from "next-themes";
import type * as React from "react";
import { Toaster as Sonner, type ToasterProps } from "sonner";
import { cn } from "@/lib/utils";

// SOT toast: a short-lived pill centred at the bottom (32px offset, 8px gap,
// 2.6s). Persistent conditions belong in a SystemBanner or inline alert.
export function Toaster({ ...props }: ToasterProps) {
    const { theme = "system" } = useTheme();
    const { style, className, toastOptions, ...restProps } = props;

    return (
        <Sonner
            className={cn("toaster group z-[var(--z-toast)]", className)}
            style={
                {
                    ...style,
                    "--normal-bg": "var(--popover)",
                    "--normal-text": "var(--popover-foreground)",
                    "--normal-border": "var(--border)",
                    "--border-radius": "9999px",
                } as React.CSSProperties
            }
            theme={theme as ToasterProps["theme"]}
            position="bottom-center"
            offset={32}
            // Sonner shifts its full-width mobile list by the left offset, which
            // would push a centred pill off-centre; the pill keeps its own margin.
            mobileOffset={{ bottom: 32, left: 0, right: 0 }}
            gap={8}
            duration={2600}
            icons={{ success: <Check className="size-3" strokeWidth={2.4} /> }}
            toastOptions={{
                ...toastOptions,
                classNames: {
                    ...toastOptions?.classNames,
                    toast: cn(
                        "right-0! left-0! mx-auto! h-9! w-fit! max-w-full max-sm:max-w-[calc(100%-32px)] gap-2! py-0! pr-3.5! pl-2.5! text-[12.5px]! font-semibold shadow-lg!",
                        toastOptions?.classNames?.toast,
                    ),
                    success: cn(
                        "[&_[data-icon]]:bg-signal-success/15 [&_[data-icon]]:text-signal-success",
                        toastOptions?.classNames?.success,
                    ),
                    content: cn("min-w-0", toastOptions?.classNames?.content),
                    title: cn(
                        "truncate font-semibold!",
                        toastOptions?.classNames?.title,
                    ),
                    icon: cn(
                        "m-0! size-[22px]! justify-center! rounded-full",
                        toastOptions?.classNames?.icon,
                    ),
                },
            }}
            {...restProps}
        />
    );
}
