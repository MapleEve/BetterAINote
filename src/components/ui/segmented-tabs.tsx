"use client";

import * as ToggleGroupPrimitive from "@radix-ui/react-toggle-group";
import type {
    ComponentPropsWithoutRef,
    CSSProperties,
    KeyboardEvent,
} from "react";

import { cn } from "@/lib/utils";
import styles from "./segmented-tabs.module.css";

export type SegmentedTabItem<T extends string = string> = {
    value: T;
    label: string;
    disabled?: boolean;
    tabKey?: string;
};

type DataAttributes = {
    [key: `data-${string}`]: string | number | boolean | undefined;
};

type SegmentedTabsRootProps = Omit<
    ComponentPropsWithoutRef<"div">,
    "children" | "defaultValue" | "dir" | "onChange"
> &
    DataAttributes & {
        dir?: "ltr" | "rtl";
        loop?: boolean;
        orientation?: "horizontal" | "vertical";
    };

type SegmentedTabsItemProps = Omit<
    ComponentPropsWithoutRef<"button">,
    "children" | "disabled" | "value"
> &
    DataAttributes;

type SegmentedTabsItemContext = {
    active: boolean;
    disabled: boolean;
    index: number;
};

export type SegmentedTabsSize = "md" | "sm";

type SegmentedTabsKeyboardActivationOptions<T extends string> = {
    dir?: "ltr" | "rtl";
    items: readonly SegmentedTabItem<T>[];
    key: string;
    loop?: boolean;
    orientation?: "horizontal" | "vertical";
    value: T;
};

export function getSegmentedTabsKeyboardActivationValue<T extends string>({
    dir = "ltr",
    items,
    key,
    loop = true,
    orientation,
    value,
}: SegmentedTabsKeyboardActivationOptions<T>): T | null {
    const enabledItems = items.filter((item) => !item.disabled);
    const currentIndex = enabledItems.findIndex((item) => item.value === value);

    if (currentIndex === -1) return null;

    const directionAwareKey =
        dir === "rtl"
            ? key === "ArrowLeft"
                ? "ArrowRight"
                : key === "ArrowRight"
                  ? "ArrowLeft"
                  : key
            : key;
    const isHorizontalArrow =
        directionAwareKey === "ArrowLeft" || directionAwareKey === "ArrowRight";
    const isVerticalArrow =
        directionAwareKey === "ArrowUp" || directionAwareKey === "ArrowDown";

    if (
        (orientation === "horizontal" && isVerticalArrow) ||
        (orientation === "vertical" && isHorizontalArrow)
    ) {
        return null;
    }

    let nextIndex: number | null = null;
    if (directionAwareKey === "Home" || directionAwareKey === "PageUp") {
        nextIndex = 0;
    } else if (
        directionAwareKey === "End" ||
        directionAwareKey === "PageDown"
    ) {
        nextIndex = enabledItems.length - 1;
    } else if (
        directionAwareKey === "ArrowLeft" ||
        directionAwareKey === "ArrowUp"
    ) {
        nextIndex = currentIndex - 1;
    } else if (
        directionAwareKey === "ArrowRight" ||
        directionAwareKey === "ArrowDown"
    ) {
        nextIndex = currentIndex + 1;
    } else {
        return null;
    }

    if (nextIndex < 0 || nextIndex >= enabledItems.length) {
        if (!loop) return null;
        nextIndex = (nextIndex + enabledItems.length) % enabledItems.length;
    }

    return enabledItems[nextIndex]?.value ?? null;
}

export function SegmentedTabs<T extends string>({
    items,
    value,
    onValueChange,
    className,
    getItemProps,
    size = "sm",
    dir,
    loop,
    onKeyDownCapture,
    orientation,
    style,
    ...props
}: SegmentedTabsRootProps & {
    items: readonly SegmentedTabItem<T>[];
    value: T;
    onValueChange: (value: T) => void;
    getItemProps?: (
        item: SegmentedTabItem<T>,
        context: SegmentedTabsItemContext,
    ) => SegmentedTabsItemProps;
    size?: SegmentedTabsSize;
}) {
    const activeIndex = Math.max(
        0,
        items.findIndex((item) => item.value === value),
    );
    const handleKeyDownCapture = (event: KeyboardEvent<HTMLDivElement>) => {
        onKeyDownCapture?.(event);
        if (event.defaultPrevented) return;

        const nextValue = getSegmentedTabsKeyboardActivationValue({
            dir,
            items,
            key: event.key,
            loop,
            orientation,
            value,
        });

        if (!nextValue) return;

        event.preventDefault();
        const nextItemIndex = items.findIndex(
            (item) => item.value === nextValue,
        );
        const nextTab =
            event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')[
                nextItemIndex
            ];

        onValueChange(nextValue);
        nextTab?.focus();
    };

    return (
        <ToggleGroupPrimitive.Root
            data-slot="segmented-tabs"
            {...props}
            className={cn(
                styles.tabs,
                size === "sm" && styles.sm,
                className,
            )}
            type="single"
            value={value}
            onValueChange={(nextValue) => {
                if (nextValue) onValueChange(nextValue as T);
            }}
            role="tablist"
            dir={dir}
            loop={loop}
            orientation={orientation}
            onKeyDownCapture={handleKeyDownCapture}
            data-tabs={items.length}
            data-active={activeIndex}
            style={
                {
                    ...style,
                    "--idx": activeIndex,
                    "--n": items.length,
                } as CSSProperties
            }
        >
            <span aria-hidden="true" className={styles.indicator} />
            {items.map((item, index) => {
                const active = item.value === value;
                const { className: itemClassName, ...itemProps } =
                    getItemProps?.(item, {
                        active,
                        disabled: Boolean(item.disabled),
                        index,
                    }) ?? {};

                return (
                    <ToggleGroupPrimitive.Item
                        key={item.value}
                        value={item.value}
                        {...itemProps}
                        data-slot="segmented-tab"
                        data-tab-key={item.tabKey ?? item.value}
                        role="tab"
                        className={cn(styles.tab, itemClassName)}
                        disabled={item.disabled}
                        aria-disabled={item.disabled || undefined}
                        aria-selected={active}
                    >
                        {item.label}
                    </ToggleGroupPrimitive.Item>
                );
            })}
        </ToggleGroupPrimitive.Root>
    );
}
