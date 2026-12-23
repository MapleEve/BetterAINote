import type { ReactNode } from "react";
import styles from "./speaker-panel-header.module.css";

/** Says who speaks in the recording, with the actions on all of them. */
export function SpeakerPanelHeader({
    actions,
    hint,
    title,
}: {
    actions?: ReactNode;
    hint?: string;
    title: string;
}) {
    return (
        <header className="flex min-h-8 flex-wrap items-center gap-2.5">
            <h3 className={styles.title}>
                {title}
                {hint ? (
                    <span className={styles.hint}>
                        {" · "}
                        {hint}
                    </span>
                ) : null}
            </h3>
            {actions ? (
                <div className="flex flex-wrap items-center gap-1.5">
                    {actions}
                </div>
            ) : null}
        </header>
    );
}
