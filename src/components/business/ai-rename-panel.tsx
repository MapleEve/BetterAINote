import { Ban, Check, RefreshCw, TriangleAlert } from "lucide-react";

import { Button } from "@/components/ui/button";
import { PopoverFooter } from "@/components/ui/popover-footer";
import { PopoverHeader } from "@/components/ui/popover-header";
import { Spinner } from "@/components/ui/spinner";
import styles from "./ai-rename-panel.module.css";

export type AiRenamePanelState =
    | "loading"
    | "preview"
    | "review"
    | "error"
    | "unavailable";

type PanelAction = { busy: boolean; label: string; onRun: () => void };

export type AiRenamePanelProps = {
    apply: PanelAction;
    cancelLabel: string;
    closeLabel: string;
    /** Second line of the unavailable state, for example where to set it up. */
    hint?: string | null;
    /** The line above the suggestion. */
    label: string;
    message: string;
    onClose: () => void;
    regenerate: PanelAction;
    /** Both titles, shown while the change is being confirmed. */
    review: { newLabel: string; oldLabel: string; oldTitle?: string | null };
    state: AiRenamePanelState;
    subtitle?: string;
    subtitleId?: string;
    suggestion?: string | null;
    title: string;
    titleId?: string;
};

export function AiRenamePanel({
    apply,
    cancelLabel,
    closeLabel,
    hint,
    label,
    message,
    onClose,
    regenerate,
    review,
    state,
    subtitle,
    subtitleId,
    suggestion,
    title,
    titleId,
}: AiRenamePanelProps) {
    const locked = apply.busy || regenerate.busy;
    const usable = state === "preview" || state === "review";
    const failed = state === "error" || state === "unavailable";
    const FailedIcon = state === "unavailable" ? Ban : TriangleAlert;

    return (
        <div className={styles.panel} data-state={state}>
            <PopoverHeader
                closeDisabled={apply.busy}
                closeLabel={closeLabel}
                onClose={onClose}
                subtitle={subtitle}
                subtitleId={subtitleId}
                title={title}
                titleId={titleId}
                variant="quiet"
            />
            <div aria-live="polite" className={styles.body}>
                {state === "loading" ? (
                    <>
                        <Spinner
                            aria-hidden="true"
                            className={styles.spinner}
                            tone="accent"
                        />
                        <p className={styles.message}>{message}</p>
                    </>
                ) : failed ? (
                    <div className={styles.failed} role="alert">
                        <span aria-hidden="true" className={styles.failedIcon}>
                            <FailedIcon />
                        </span>
                        <p className={styles.message}>{message}</p>
                        {hint ? <p className={styles.hint}>{hint}</p> : null}
                    </div>
                ) : (
                    <>
                        <span className={styles.label}>{label}</span>
                        {state === "review" ? (
                            <dl className={styles.review}>
                                <div>
                                    <dt>{review.oldLabel}</dt>
                                    <dd className={styles.old}>
                                        {review.oldTitle?.trim() || "—"}
                                    </dd>
                                </div>
                                <div>
                                    <dt className={styles.new}>
                                        {review.newLabel}
                                    </dt>
                                    <dd>{suggestion?.trim() || "—"}</dd>
                                </div>
                            </dl>
                        ) : suggestion ? (
                            <div className={styles.suggestion}>
                                {suggestion}
                            </div>
                        ) : null}
                        <p className={styles.hint}>{message}</p>
                    </>
                )}
            </div>
            <PopoverFooter
                leading={
                    state === "unavailable" ? null : (
                        <Button
                            aria-busy={regenerate.busy}
                            disabled={locked}
                            iconSize="sm"
                            onClick={regenerate.onRun}
                            size="sm"
                            type="button"
                            variant="ghost"
                        >
                            <RefreshCw aria-hidden="true" />
                            {regenerate.label}
                        </Button>
                    )
                }
            >
                <Button
                    disabled={apply.busy}
                    onClick={onClose}
                    size="sm"
                    type="button"
                    variant="ghost"
                >
                    {cancelLabel}
                </Button>
                <Button
                    aria-busy={apply.busy}
                    disabled={locked || !usable}
                    iconSize="sm"
                    onClick={apply.onRun}
                    // One press must not both open the review and confirm it:
                    // drop the second click of a double-click and Enter key
                    // repeats.
                    onClickCapture={(event) => {
                        if (event.detail > 1) event.stopPropagation();
                    }}
                    onKeyDown={(event) => {
                        if (event.repeat) event.preventDefault();
                    }}
                    size="sm"
                    type="button"
                    variant="glass"
                >
                    <Check aria-hidden="true" />
                    {apply.label}
                </Button>
            </PopoverFooter>
        </div>
    );
}
