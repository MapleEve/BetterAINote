import { X } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";
import { IconButton } from "./icon-button";
import styles from "./popover-header.module.css";

export type PopoverHeaderProps = {
    closeDisabled?: boolean;
    closeLabel: string;
    onClose: () => void;
    subtitle?: ReactNode;
    subtitleId?: string;
    title: ReactNode;
    titleId?: string;
    /**
     * `plain` names the panel, `compact` is a single tight line, `quiet` steps
     * back behind the content.
     */
    variant?: "plain" | "compact" | "quiet";
};

/** Title row of a popover with its close button. */
export function PopoverHeader({
    closeDisabled,
    closeLabel,
    onClose,
    subtitle,
    subtitleId,
    title,
    titleId,
    variant = "plain",
}: PopoverHeaderProps) {
    return (
        <header
            className={cn(styles.header, styles[variant])}
            data-slot="popover-header"
        >
            <div className={styles.text}>
                <span className={styles.title} id={titleId}>
                    {title}
                </span>
                {subtitle ? (
                    <span className={styles.subtitle} id={subtitleId}>
                        {subtitle}
                    </span>
                ) : null}
            </div>
            <IconButton
                aria-label={closeLabel}
                data-control="popover-close"
                disabled={closeDisabled}
                onClick={onClose}
                size="close"
            >
                <X aria-hidden="true" />
            </IconButton>
        </header>
    );
}
