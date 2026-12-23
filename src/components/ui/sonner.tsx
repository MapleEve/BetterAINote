"use client";

import { Check, CircleAlert, Info, TriangleAlert } from "lucide-react";
import { useTheme } from "next-themes";
import { Toaster as Sonner, type ToasterProps } from "sonner";
import { cn } from "@/lib/utils";
import { Spinner } from "./spinner";
import styles from "./toast.module.css";

const ICONS = {
    error: <CircleAlert aria-hidden="true" />,
    info: <Info aria-hidden="true" />,
    loading: <Spinner aria-hidden="true" size="line" />,
    success: <Check aria-hidden="true" />,
    warning: <TriangleAlert aria-hidden="true" />,
};

/**
 * A short-lived pill centred at the bottom of the window. Conditions that last
 * belong in a SystemBanner or next to the control they are about.
 */
export function Toaster({ className, ...props }: ToasterProps) {
    const { theme = "system" } = useTheme();
    return (
        <Sonner
            className={cn(styles.stack, className)}
            theme={theme as ToasterProps["theme"]}
            position="bottom-center"
            offset={32}
            mobileOffset={{ bottom: 32, left: 16, right: 16 }}
            gap={8}
            duration={2600}
            icons={ICONS}
            toastOptions={{
                classNames: {
                    content: styles.content,
                    description: styles.description,
                    error: styles.error,
                    icon: styles.icon,
                    info: styles.info,
                    loading: styles.info,
                    title: styles.title,
                    toast: styles.toast,
                    warning: styles.warning,
                },
                unstyled: true,
            }}
            {...props}
        />
    );
}
