import {
    Bell,
    CircleAlert,
    CircleCheck,
    Loader,
    Server,
    Settings,
    TriangleAlert,
    X,
} from "lucide-react";
import type * as React from "react";

import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { cn } from "@/lib/utils";
import styles from "./activity-item.module.css";

const ICONS = {
    bell: Bell,
    error: TriangleAlert,
    loading: Loader,
    server: Server,
    settings: Settings,
    success: CircleCheck,
    warn: CircleAlert,
};

export type ActivityItemProps = Omit<
    React.ComponentProps<"li">,
    "children" | "title"
> & {
    action?: {
        label: string;
        onRun: () => void;
        state: "idle" | "busy" | "done" | "error";
    } | null;
    body: React.ReactNode;
    dismissLabel: string;
    icon: keyof typeof ICONS;
    onDismiss: () => void;
    /** Makes the whole row open the recording it is about. */
    onOpen?: () => void;
    time?: string | null;
    title: string;
    tone: "error" | "info" | "loading" | "success" | "warn";
};

/** One notice about a sync, a transcription job or a setting. */
export function ActivityItem({
    action,
    body,
    className,
    dismissLabel,
    icon,
    onDismiss,
    onOpen,
    time,
    title,
    tone,
    ...props
}: ActivityItemProps) {
    const Icon = ICONS[icon];
    const locked = action?.state === "busy" || action?.state === "done";
    return (
        <li
            data-slot="activity-item"
            data-clickable={onOpen ? "true" : "false"}
            data-tone={tone}
            className={cn(styles.item, styles[tone], className)}
            {...(onOpen
                ? {
                      onClick: (event: React.MouseEvent) => {
                          // Clicks on the row's buttons are handled by them.
                          const target = event.target as {
                              closest?: (selector: string) => unknown;
                          };
                          if (!target.closest?.("button")) onOpen();
                      },
                      onKeyDown: (event: React.KeyboardEvent) => {
                          // Keys pressed on a button belong to that button.
                          if (event.target !== event.currentTarget) return;
                          if (event.key !== "Enter" && event.key !== " ")
                              return;
                          event.preventDefault();
                          onOpen();
                      },
                      role: "button",
                      tabIndex: 0,
                  }
                : {})}
            {...props}
        >
            <span aria-hidden="true" className={styles.icon}>
                <Icon />
            </span>
            <div className={styles.text}>
                <div className={styles.title}>{title}</div>
                <div className={styles.body}>{body}</div>
                {time ? (
                    <div className={styles.time} data-part="activity-item-time">
                        {time}
                    </div>
                ) : null}
            </div>
            <div className={styles.actions}>
                {action ? (
                    <Button
                        aria-busy={action.state === "busy"}
                        data-control="dashboard-activity-action"
                        data-state={action.state}
                        disabled={locked}
                        onClick={action.onRun}
                        size="sm"
                        type="button"
                        variant="ghost"
                    >
                        {action.label}
                    </Button>
                ) : null}
                <IconButton
                    aria-label={dismissLabel}
                    data-control="dashboard-activity-dismiss"
                    onClick={onDismiss}
                    size="dismiss"
                >
                    <X aria-hidden="true" />
                </IconButton>
            </div>
        </li>
    );
}
