import { Check, Copy, X } from "lucide-react";

import { Button, type ButtonProps } from "@/components/ui/button";
import styles from "./copy-button.module.css";

export type CopyFeedback = "ok" | "err" | null;

/** Copies something and says for a moment whether it worked. */
export function CopyButton({
    busy = false,
    children,
    failedLabel,
    feedback,
    successLabel,
    ...props
}: Omit<ButtonProps, "size" | "status" | "variant"> & {
    busy?: boolean;
    failedLabel: string;
    feedback: CopyFeedback;
    successLabel: string;
}) {
    return (
        <Button
            aria-busy={busy}
            aria-live={feedback ? "polite" : undefined}
            data-copy-state={feedback ?? undefined}
            size="sm"
            status={
                feedback === "ok"
                    ? "success"
                    : feedback === "err"
                      ? "error"
                      : "idle"
            }
            type="button"
            variant="ghost"
            {...props}
        >
            {feedback === "ok" ? (
                <Check aria-hidden="true" className={styles.icon} />
            ) : feedback === "err" ? (
                <X aria-hidden="true" className={styles.icon} />
            ) : (
                <Copy aria-hidden="true" className={styles.icon} />
            )}
            <span>
                {feedback === "ok"
                    ? successLabel
                    : feedback === "err"
                      ? failedLabel
                      : children}
            </span>
        </Button>
    );
}
