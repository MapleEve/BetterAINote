import type * as React from "react";
import { cn } from "@/lib/utils";

/** Catches clicks beside a sheet. Keyboard users close it with Escape. */
export function Scrim({
    className,
    ...props
}: Omit<React.ComponentProps<"button">, "children" | "type">) {
    return (
        <button
            className={cn("fixed inset-0", className)}
            data-slot="scrim"
            tabIndex={-1}
            type="button"
            {...props}
        />
    );
}
