import { Ban, Check, RefreshCw, TriangleAlert, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { PopoverFooter } from "@/components/ui/popover-footer";
import { Spinner } from "@/components/ui/spinner";
import styles from "./ai-rename-panel.module.css";

export type AiRenamePanelState =
    | "loading"
    | "preview"
    | "review"
    | "error"
    | "unavailable";

export type AiRenamePanelProps = {
    apply?: { busy: boolean; label: string; onRun: () => void } | null;
    cancel?: { label: string; onRun: () => void } | null;
    close?: { label: string; onRun: () => void } | null;
    /** Second line of the unavailable state, for example where to set it up. */
    hint?: string | null;
    /** The line above the suggestion. */
    label: string;
    message?: string | null;
    regenerate?: { busy: boolean; label: string; onRun: () => void } | null;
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
    cancel,
    close,
    hint,
    label,
    message,
    regenerate,
    review,
    state,
    subtitle,
    subtitleId,
    suggestion,
    title,
    titleId,
}: AiRenamePanelProps) {
    const locked = Boolean(apply?.busy || regenerate?.busy);
    const usable = state === "preview" || state === "review";
    const failed = state === "error" || state === "unavailable";
    const FailedIcon = state === "unavailable" ? Ban : TriangleAlert;

    return (
        <div className={styles.panel} data-state={state}>
            <header className={styles.head}>
                <div className={styles.headText}>
                    <span className={styles.title} id={titleId}>
                        {title}
                    </span>
                    {subtitle ? (
                        <span className={styles.subtitle} id={subtitleId}>
                            {subtitle}
                        </span>
                    ) : null}
                </div>
                {close ? (
                    <IconButton
                        aria-label={close.label}
                        disabled={apply?.busy}
                        onClick={close.onRun}
                        size="panel"
                        title={close.label}
                    >
                        <X aria-hidden="true" />
                    </IconButton>
                ) : null}
            </header>
            <div aria-live="polite" className={styles.body}>
                {state === "loading" ? (
                    <>
                        <Spinner
                            aria-hidden="true"
                            className={styles.spinner}
                        />
                        <p className={styles.message}>{message ?? title}</p>
                    </>
                ) : failed ? (
                    <div className={styles.failed} role="alert">
                        <span aria-hidden="true" className={styles.failedIcon}>
                            <FailedIcon />
                        </span>
                        <p className={styles.message}>{message ?? title}</p>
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
                        {message ? (
                            <p className={styles.hint}>{message}</p>
                        ) : null}
                    </>
                )}
            </div>
            {regenerate || cancel || apply ? (
                <PopoverFooter
                    leading={
                        regenerate && state !== "unavailable" ? (
                            <Button
                                aria-busy={regenerate.busy}
                                disabled={locked}
                                onClick={regenerate.onRun}
                                size="sm"
                                type="button"
                                variant="ghost"
                            >
                                <RefreshCw aria-hidden="true" />
                                {regenerate.label}
                            </Button>
                        ) : null
                    }
                >
                    {cancel ? (
                        <Button
                            disabled={apply?.busy}
                            onClick={cancel.onRun}
                            size="sm"
                            type="button"
                            variant="ghost"
                        >
                            {cancel.label}
                        </Button>
                    ) : null}
                    {apply ? (
                        <Button
                            aria-busy={apply.busy}
                            disabled={locked || !usable}
                            onClick={apply.onRun}
                            // One press must not both open the review and
                            // confirm it: drop the second click of a
                            // double-click and Enter key repeats.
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
                    ) : null}
                </PopoverFooter>
            ) : null}
        </div>
    );
}
