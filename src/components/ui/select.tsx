"use client";

import * as SelectPrimitive from "@radix-ui/react-select";
import { CheckIcon, ChevronDownIcon, ChevronUpIcon } from "lucide-react";
import * as React from "react";

import { cn } from "@/lib/utils";
import styles from "./select.module.css";

const EMPTY_OPTION_VALUE = "__select_empty_option_value__";

type SelectDataAttributes = {
    [key: `data-${string}`]: string | number | boolean | undefined;
};

export interface SelectOption {
    disabled?: boolean;
    label: React.ReactNode;
    value: string;
}

type SelectRootProps = React.ComponentProps<typeof SelectPrimitive.Root>;

export type SelectProps = Omit<SelectRootProps, "children" | "onValueChange"> &
    React.AriaAttributes &
    SelectDataAttributes & {
        children?: React.ReactNode;
        className?: string;
        contentClassName?: string;
        id?: string;
        onChange?: React.ChangeEventHandler<HTMLSelectElement>;
        onValueChange?: (value: string) => void;
        options?: SelectOption[];
        placeholder?: React.ReactNode;
        viewportClassName?: string;
        wrapperClassName?: string;
    };

function toRadixValue(value: string): string;
function toRadixValue(value: undefined): undefined;
function toRadixValue(value: string | undefined): string | undefined;
function toRadixValue(value: string | undefined) {
    return value === "" ? EMPTY_OPTION_VALUE : value;
}

function fromRadixValue(value: string) {
    return value === EMPTY_OPTION_VALUE ? "" : value;
}

function createSelectChangeEvent(value: string) {
    return {
        currentTarget: { value },
        target: { value },
    } as React.ChangeEvent<HTMLSelectElement>;
}

function Select({
    autoComplete,
    children,
    className,
    contentClassName,
    defaultOpen,
    defaultValue,
    dir,
    disabled,
    form,
    name,
    onChange,
    onOpenChange,
    onValueChange,
    open,
    options,
    placeholder,
    required,
    value,
    viewportClassName,
    wrapperClassName,
    ...triggerProps
}: SelectProps) {
    const isOptionsSelect = Array.isArray(options);
    const fallbackDefaultValue =
        isOptionsSelect && value === undefined && defaultValue === undefined
            ? options.find((option) => !option.disabled)?.value
            : defaultValue;
    const rootValue = isOptionsSelect ? toRadixValue(value) : value;
    const rootDefaultValue = isOptionsSelect
        ? toRadixValue(fallbackDefaultValue)
        : defaultValue;
    const handleValueChange = React.useCallback(
        (nextValue: string) => {
            const externalValue = fromRadixValue(nextValue);
            onValueChange?.(externalValue);
            onChange?.(createSelectChangeEvent(externalValue));
        },
        [onChange, onValueChange],
    );

    const rootProps: SelectRootProps = {
        autoComplete,
        defaultOpen,
        defaultValue: rootDefaultValue,
        dir,
        disabled,
        form,
        name,
        onOpenChange,
        onValueChange: handleValueChange,
        open,
        required,
        value: rootValue,
    };

    if (!isOptionsSelect) {
        return (
            <SelectPrimitive.Root data-slot="select" {...rootProps}>
                {children}
            </SelectPrimitive.Root>
        );
    }

    return (
        <SelectPrimitive.Root data-slot="select" {...rootProps}>
            <SelectTrigger
                {...triggerProps}
                className={cn(wrapperClassName, className)}
            >
                <SelectValue placeholder={placeholder} />
            </SelectTrigger>
            <SelectContent
                className={contentClassName}
                viewportClassName={viewportClassName}
            >
                <SelectGroup>
                    {options.map((option) => (
                        <SelectItem
                            disabled={option.disabled}
                            key={toRadixValue(option.value)}
                            value={toRadixValue(option.value)}
                        >
                            {option.label}
                        </SelectItem>
                    ))}
                </SelectGroup>
            </SelectContent>
        </SelectPrimitive.Root>
    );
}

function SelectGroup({
    ...props
}: React.ComponentProps<typeof SelectPrimitive.Group>) {
    return <SelectPrimitive.Group data-slot="select-group" {...props} />;
}

function SelectValue({
    ...props
}: React.ComponentProps<typeof SelectPrimitive.Value>) {
    return <SelectPrimitive.Value data-slot="select-value" {...props} />;
}

function SelectTrigger({
    className,
    children,
    ...props
}: React.ComponentProps<typeof SelectPrimitive.Trigger>) {
    return (
        <SelectPrimitive.Trigger
            data-slot="select-trigger"
            className={cn(styles.trigger, className)}
            {...props}
        >
            {children}
            <SelectPrimitive.Icon asChild>
                <ChevronDownIcon aria-hidden="true" className={styles.caret} />
            </SelectPrimitive.Icon>
        </SelectPrimitive.Trigger>
    );
}

function SelectContent({
    className,
    children,
    position = "popper",
    sideOffset = 4,
    viewportClassName,
    ...props
}: React.ComponentProps<typeof SelectPrimitive.Content> & {
    viewportClassName?: string;
}) {
    return (
        <SelectPrimitive.Portal>
            <SelectPrimitive.Content
                data-slot="select-content"
                className={cn(styles.content, className)}
                position={position}
                sideOffset={sideOffset}
                {...props}
            >
                <SelectScrollUpButton />
                <SelectViewport
                    className={cn(
                        position === "popper" &&
                            "w-full min-w-[var(--radix-select-trigger-width)]",
                        viewportClassName,
                    )}
                >
                    {children}
                </SelectViewport>
                <SelectScrollDownButton />
            </SelectPrimitive.Content>
        </SelectPrimitive.Portal>
    );
}

function SelectViewport({
    className,
    ...props
}: React.ComponentProps<typeof SelectPrimitive.Viewport>) {
    return (
        <SelectPrimitive.Viewport
            data-slot="select-viewport"
            className={cn(styles.viewport, className)}
            {...props}
        />
    );
}

function SelectLabel({
    className,
    ...props
}: React.ComponentProps<typeof SelectPrimitive.Label>) {
    return (
        <SelectPrimitive.Label
            data-slot="select-label"
            className={cn(styles.label, className)}
            {...props}
        />
    );
}

function SelectItem({
    className,
    children,
    ...props
}: React.ComponentProps<typeof SelectPrimitive.Item>) {
    return (
        <SelectPrimitive.Item
            data-slot="select-item"
            className={cn(styles.item, className)}
            {...props}
        >
            <span className={styles.check}>
                <SelectPrimitive.ItemIndicator>
                    <CheckIcon />
                </SelectPrimitive.ItemIndicator>
            </span>
            <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
        </SelectPrimitive.Item>
    );
}

function SelectSeparator({
    className,
    ...props
}: React.ComponentProps<typeof SelectPrimitive.Separator>) {
    return (
        <SelectPrimitive.Separator
            data-slot="select-separator"
            className={cn(styles.separator, className)}
            {...props}
        />
    );
}

function SelectScrollUpButton({
    className,
    ...props
}: React.ComponentProps<typeof SelectPrimitive.ScrollUpButton>) {
    return (
        <SelectPrimitive.ScrollUpButton
            data-slot="select-scroll-up-button"
            className={cn(styles.scroll, className)}
            {...props}
        >
            <ChevronUpIcon />
        </SelectPrimitive.ScrollUpButton>
    );
}

function SelectScrollDownButton({
    className,
    ...props
}: React.ComponentProps<typeof SelectPrimitive.ScrollDownButton>) {
    return (
        <SelectPrimitive.ScrollDownButton
            data-slot="select-scroll-down-button"
            className={cn(styles.scroll, className)}
            {...props}
        >
            <ChevronDownIcon />
        </SelectPrimitive.ScrollDownButton>
    );
}

export {
    Select,
    SelectContent,
    SelectGroup,
    SelectItem,
    SelectLabel,
    SelectScrollDownButton,
    SelectScrollUpButton,
    SelectSeparator,
    SelectTrigger,
    SelectValue,
    SelectViewport,
};
