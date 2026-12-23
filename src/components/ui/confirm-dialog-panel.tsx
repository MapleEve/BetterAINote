import { CircleAlert } from "lucide-react";
import type { ReactNode, Ref } from "react";

import { Banner } from "./banner";
import { Button } from "./button";
import styles from "./confirm-dialog.module.css";

export type ConfirmDialogPanelProps = {
    busy?: boolean;
    cancelLabel: string;
    cancelRef?: Ref<HTMLButtonElement>;
    confirmLabel: string;
    confirmVariant?: "primary" | "danger";
    description: ReactNode;
    details?: string[];
    failure?: string | null;
    onCancel: () => void;
    onConfirm: () => void;
    title: ReactNode;
    warning?: string;
};

export function ConfirmDialogPanel({
    busy = false,
    cancelLabel,
    cancelRef,
    confirmLabel,
    confirmVariant = "danger",
    description,
    details,
    failure,
    onCancel,
    onConfirm,
    title,
    warning,
}: ConfirmDialogPanelProps) {
    return (
        <div className={styles.dialog} data-slot="confirm-dialog-panel">
            <header className={styles.head}>{title}</header>
            <div className={styles.body}>
                {description}
                {details?.length ? (
                    <ul className={styles.details}>
                        {details.map((item) => (
                            <li key={item}>{item}</li>
                        ))}
                    </ul>
                ) : null}
                {warning ? <p>{warning}</p> : null}
                {failure ? (
                    <Banner
                        className={styles.failure}
                        icon={<CircleAlert />}
                        role="alert"
                        title={failure}
                        tone="err"
                        variant="inline"
                    />
                ) : null}
            </div>
            <footer className={styles.foot}>
                <Button
                    disabled={busy}
                    onClick={onCancel}
                    ref={cancelRef}
                    size="sm"
                    type="button"
                    variant="ghost"
                >
                    {cancelLabel}
                </Button>
                <Button
                    // Stays focusable so keyboard focus is not lost.
                    aria-disabled={busy || undefined}
                    onClick={onConfirm}
                    size="sm"
                    status={busy ? "loading" : "idle"}
                    type="button"
                    variant={confirmVariant}
                >
                    {confirmLabel}
                </Button>
            </footer>
        </div>
    );
}
