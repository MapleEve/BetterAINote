import type * as React from "react";

import { cn } from "@/lib/utils";
import styles from "./step-progress.module.css";

/** One bar per step; the bars also lead to their step. */
export function StepProgress({
    className,
    current,
    disabled,
    onStepChange,
    steps,
    ...props
}: Omit<React.ComponentProps<"nav">, "children"> & {
    /** Index of the open step. */
    current: number;
    disabled?: boolean;
    onStepChange: (index: number) => void;
    steps: readonly string[];
}) {
    return (
        <nav data-slot="step-progress" className={className} {...props}>
            <ol className={styles.steps}>
                {steps.map((step, index) => (
                    <li key={step}>
                        <button
                            aria-current={
                                index === current ? "step" : undefined
                            }
                            aria-label={step}
                            className={cn(
                                styles.step,
                                index <= current && styles.reached,
                            )}
                            data-slot="step-progress-item"
                            disabled={disabled}
                            onClick={() => onStepChange(index)}
                            title={step}
                            type="button"
                        />
                    </li>
                ))}
            </ol>
        </nav>
    );
}
