import type * as React from "react";

import { cn } from "@/lib/utils";
import styles from "./popover-footer.module.css";

/** Action row of a popover. `leading` stays on the left. */
export function PopoverFooter({
    children,
    className,
    leading,
    ...props
}: React.ComponentProps<"footer"> & { leading?: React.ReactNode }) {
    return (
        <footer
            data-slot="popover-footer"
            className={cn(styles.footer, className)}
            {...props}
        >
            {leading}
            <span className={styles.spacer} />
            {children}
        </footer>
    );
}
