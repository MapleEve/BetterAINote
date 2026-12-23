import { CircleAlert } from "lucide-react";
import type { ReactNode } from "react";

import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { PopoverHeader } from "@/components/ui/popover-header";
import styles from "./tag-manager-frame.module.css";

export type TagManagerFrameProps = {
    /** Something is being saved: everything is locked meanwhile. */
    busy: boolean;
    children: ReactNode;
    error?: { message: string; onRetry?: () => void } | null;
    footer?: ReactNode;
    labels: { close: string; retry: string; saving: string };
    /** Shown above the error, for example what is about to be lost. */
    notice?: ReactNode;
    onClose: () => void;
    state?: string;
    title: string;
    titleId?: string;
    view: "manage" | "edit" | "delete";
};

/** What the steps of the tag manager have in common. */
export type TagManagerViewProps<Labels> = Omit<
    TagManagerFrameProps,
    "busy" | "children" | "footer" | "labels" | "notice" | "view"
> & {
    labels: Labels & TagManagerFrameProps["labels"];
};

export function TagManagerFrame({
    busy,
    children,
    error,
    footer,
    labels,
    notice,
    onClose,
    state,
    title,
    titleId,
    view,
}: TagManagerFrameProps) {
    return (
        <div
            aria-busy={busy || undefined}
            className={styles.panel}
            data-panel="recording-tag-manager"
            data-state={state}
            data-view={view}
        >
            <PopoverHeader
                closeDisabled={busy}
                closeLabel={labels.close}
                onClose={onClose}
                title={title}
                titleId={titleId}
                variant="compact"
            />
            <div className={styles.body}>
                {notice}
                {error ? (
                    <Banner
                        actions={
                            error.onRetry ? (
                                <Button
                                    disabled={busy}
                                    onClick={error.onRetry}
                                    size="sm"
                                    type="button"
                                    variant="ghost"
                                >
                                    {labels.retry}
                                </Button>
                            ) : null
                        }
                        icon={<CircleAlert />}
                        role="alert"
                        title={error.message}
                        tone="err"
                        variant="inline"
                    />
                ) : null}
                {children}
            </div>
            {footer}
            <span aria-live="polite" className="sr-only">
                {busy ? labels.saving : ""}
            </span>
        </div>
    );
}
