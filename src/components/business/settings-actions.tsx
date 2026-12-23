import type * as React from "react";

import { Button, type ButtonProps } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import styles from "./settings-actions.module.css";

export type SaveState = "idle" | "saving" | "saved" | "error";

/** Says how the last save of a block went; an idle block says nothing. */
export function SaveStatus({
    children,
    className,
    state,
    ...props
}: React.ComponentProps<"span"> & { state: SaveState }) {
    if (state === "idle") return null;
    const failed = state === "error";
    return (
        <span
            aria-atomic="true"
            aria-live={failed ? "assertive" : "polite"}
            className={cn(styles.status, styles[state], className)}
            data-slot="save-status"
            data-state={state}
            role={failed ? "alert" : "status"}
            {...props}
        >
            {children}
        </span>
    );
}

/** Small button of the settings; shows a spinner after its label while busy. */
export function SettingsButton({
    busy = false,
    children,
    ...props
}: Omit<ButtonProps, "size" | "status"> & { busy?: boolean }) {
    return (
        <Button
            aria-busy={busy}
            size="sm"
            type="button"
            variant="ghost"
            {...props}
        >
            {children}
            {busy ? <Spinner aria-hidden="true" size="xs" /> : null}
        </Button>
    );
}

/** Right-aligned row that closes a form block or a setup step. */
export function SettingsActions({
    className,
    ...props
}: React.ComponentProps<"div">) {
    return (
        // biome-ignore lint/a11y/useSemanticElements: A fieldset would re-scope the controls it disables.
        <div
            role="group"
            data-slot="settings-actions"
            className={cn(styles.actions, className)}
            {...props}
        />
    );
}
