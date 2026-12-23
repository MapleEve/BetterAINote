"use client";

import * as SliderPrimitive from "@radix-ui/react-slider";
import * as React from "react";

import { cn } from "@/lib/utils";
import styles from "./slider.module.css";

type SliderDataAttributes = {
    [key: `data-${string}`]: string | number | boolean | undefined;
};

type SliderRootProps = React.ComponentProps<typeof SliderPrimitive.Root> &
    SliderDataAttributes;
type SliderRangeProps = React.ComponentProps<typeof SliderPrimitive.Range> &
    SliderDataAttributes;
type SliderThumbProps = React.ComponentProps<typeof SliderPrimitive.Thumb> &
    SliderDataAttributes;
type SliderProps = SliderRootProps & {
    rangeProps?: SliderRangeProps;
    rootProps?: SliderRootProps;
    thumbProps?: SliderThumbProps;
};

function Slider({
    className,
    defaultValue,
    disabled,
    max = 100,
    min = 0,
    onValueChange,
    onValueCommit,
    orientation = "horizontal",
    rangeProps,
    rootProps,
    step = 1,
    thumbProps,
    value,
    ...props
}: SliderProps) {
    const {
        "aria-hidden": _legacyInputAriaHidden,
        style: _legacyInputStyle,
        tabIndex: sliderTabIndex,
        ...sliderRootProps
    } = props;
    const {
        className: rootClassName,
        style: rootStyle,
        ...rootPrimitiveProps
    } = rootProps ?? {};
    const { className: rangeClassName, ...rangePrimitiveProps } =
        rangeProps ?? {};
    const {
        className: thumbClassName,
        tabIndex: thumbTabIndex,
        ...thumbPrimitiveProps
    } = thumbProps ?? {};
    const sliderValues = React.useMemo(
        () =>
            Array.isArray(value)
                ? value
                : Array.isArray(defaultValue)
                  ? defaultValue
                  : [min],
        [defaultValue, min, value],
    );
    const thumbId = React.useId();
    const thumbKeys = React.useMemo(() => {
        let nextKey = 0;

        return Array.from({ length: sliderValues.length }, () => {
            const key = `${thumbId}-${nextKey}`;
            nextKey += 1;

            return key;
        });
    }, [sliderValues.length, thumbId]);
    const thumbAriaLabel =
        thumbPrimitiveProps["aria-label"] ??
        rootPrimitiveProps["aria-label"] ??
        sliderRootProps["aria-label"];
    const thumbAriaDisabled =
        thumbPrimitiveProps["aria-disabled"] ??
        rootPrimitiveProps["aria-disabled"] ??
        sliderRootProps["aria-disabled"] ??
        (disabled ? true : undefined);
    const thumbFocusProps =
        thumbTabIndex === undefined && sliderTabIndex === undefined
            ? {}
            : { tabIndex: thumbTabIndex ?? sliderTabIndex };

    return (
        <SliderPrimitive.Root
            {...sliderRootProps}
            {...rootPrimitiveProps}
            data-slot="slider"
            defaultValue={value === undefined ? sliderValues : defaultValue}
            disabled={disabled}
            max={max}
            min={min}
            onValueChange={onValueChange}
            onValueCommit={onValueCommit}
            orientation={orientation}
            step={step}
            style={rootStyle}
            value={value}
            className={cn(styles.track, className, rootClassName)}
        >
            <SliderPrimitive.Track
                data-slot="slider-track"
                className={styles.rail}
            >
                <SliderPrimitive.Range
                    {...rangePrimitiveProps}
                    data-slot="slider-range"
                    className={cn(styles.fill, rangeClassName)}
                />
            </SliderPrimitive.Track>
            {thumbKeys.map((thumbKey) => (
                <SliderPrimitive.Thumb
                    {...thumbPrimitiveProps}
                    {...thumbFocusProps}
                    aria-disabled={thumbAriaDisabled}
                    aria-label={thumbAriaLabel}
                    data-slot="slider-thumb"
                    key={thumbKey}
                    className={cn(styles.thumb, thumbClassName)}
                />
            ))}
        </SliderPrimitive.Root>
    );
}

export { Slider };
