"use client";

import * as ToggleGroupPrimitive from "@radix-ui/react-toggle-group";
import type * as React from "react";

import { cn } from "@/lib/utils";
import styles from "./choice-card.module.css";

export type ChoiceCardGroupProps = Omit<
    React.ComponentProps<"div">,
    "defaultValue" | "dir" | "onChange"
> & {
    /** Side by side, or one below the other. */
    columns?: 1 | 2;
    disabled?: boolean;
    /** Called with an empty string when the chosen card is pressed again. */
    onValueChange: (value: string) => void;
    value: string;
};

/** A few alternatives that each need a sentence of explanation. */
export function ChoiceCardGroup({
    className,
    columns = 2,
    ...props
}: ChoiceCardGroupProps) {
    return (
        <ToggleGroupPrimitive.Root
            data-slot="choice-card-group"
            className={cn(
                styles.group,
                columns === 1 && styles.stacked,
                className,
            )}
            orientation={columns === 1 ? "vertical" : undefined}
            type="single"
            {...props}
        />
    );
}

export type ChoiceCardProps = Omit<
    React.ComponentProps<typeof ToggleGroupPrimitive.Item>,
    "asChild" | "children" | "title"
> & {
    /** Short label beside the title. */
    badge?: React.ReactNode;
    badgeTone?: "neutral" | "accent";
    description?: React.ReactNode;
    media?: React.ReactNode;
    title: React.ReactNode;
};

export function ChoiceCard({
    badge,
    badgeTone = "neutral",
    className,
    description,
    media,
    title,
    ...props
}: ChoiceCardProps) {
    return (
        <ToggleGroupPrimitive.Item
            data-slot="choice-card"
            className={cn(styles.card, className)}
            {...props}
        >
            {media}
            <span className={styles.text}>
                <span className={styles.title}>
                    {title}
                    {badge ? (
                        <span
                            className={cn(
                                styles.badge,
                                badgeTone === "accent" && styles.accent,
                            )}
                        >
                            {badge}
                        </span>
                    ) : null}
                </span>
                {description ? (
                    <span className={styles.description}>{description}</span>
                ) : null}
            </span>
        </ToggleGroupPrimitive.Item>
    );
}
