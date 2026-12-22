"use client";

import { AlertCircle, RotateCw } from "lucide-react";
import {
    type ComponentProps,
    type ReactNode,
    type Ref,
    useCallback,
    useEffect,
    useRef,
    useState,
} from "react";
import { useLanguage } from "@/components/language-provider";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
    Field,
    FieldContent,
    FieldControl,
    FieldDescription,
    FieldError,
    FieldGroup,
    FieldLabel,
    FieldTitle,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";

export type SettingsSaveState = "idle" | "saving" | "saved" | "error";

const SAVED_STATUS_MS = 2400;
const NUMBER_COMMIT_DELAY_MS = 1000;

/** Tracks one settings block; only the latest save decides what is shown. */
export function useSettingsSave() {
    const [saveState, setSaveState] = useState<SettingsSaveState>("idle");
    const [saveError, setSaveError] = useState<string | null>(null);
    const latestSaveRef = useRef(0);

    useEffect(() => {
        if (saveState !== "saved") return;
        const timeout = window.setTimeout(
            () => setSaveState("idle"),
            SAVED_STATUS_MS,
        );
        return () => window.clearTimeout(timeout);
    }, [saveState]);

    const trackSave = useCallback((save: Promise<unknown>) => {
        latestSaveRef.current += 1;
        const saveId = latestSaveRef.current;
        const settle = (state: SettingsSaveState, error?: unknown) => {
            if (latestSaveRef.current !== saveId) return;
            setSaveError(error instanceof Error ? error.message : null);
            setSaveState(state);
        };

        setSaveState("saving");
        void Promise.resolve(save).then(
            () => settle("saved"),
            (error) => settle("error", error),
        );
    }, []);

    /** Reports a block that failed validation and was never sent. */
    const rejectSave = useCallback((message: string) => {
        latestSaveRef.current += 1;
        setSaveError(message);
        setSaveState("error");
    }, []);

    /** Drops a reported failure once the block is edited again. */
    const clearSaveError = useCallback(() => {
        setSaveState((current) => (current === "error" ? "idle" : current));
    }, []);

    return { clearSaveError, rejectSave, saveError, saveState, trackSave };
}

function SettingsSaveStatus({
    errorLabel,
    state,
}: {
    errorLabel?: string;
    state: SettingsSaveState;
}) {
    const { language } = useLanguage();
    const isZh = language === "zh-CN";

    if (state === "idle") return null;

    const label = {
        error:
            errorLabel ??
            (isZh
                ? "保存失败，已恢复原值"
                : "Save failed. The previous value was restored."),
        saved: isZh ? "已保存" : "Saved",
        saving: isZh ? "保存中" : "Saving",
    }[state];

    return (
        <span
            aria-live={state === "error" ? "assertive" : "polite"}
            className={cn(
                "inline-flex min-w-0 items-center gap-1 text-[11.5px] leading-normal font-medium text-muted-foreground",
                state === "saved" && "text-[var(--signal-success)]",
                state === "error" && "text-destructive",
            )}
            data-part="settings-save-status"
            data-state={state}
            role={state === "error" ? "alert" : "status"}
        >
            <span
                aria-hidden="true"
                className={cn(
                    "size-2 flex-none rounded-full",
                    state === "saving" &&
                        "bg-[var(--signal-info)] motion-safe:animate-pulse",
                    state === "saved" && "bg-[var(--signal-success)]",
                    state === "error" && "bg-destructive",
                )}
            />
            {label}
        </span>
    );
}

export function SettingsPanel({
    busy,
    children,
    description,
    scrollRef,
    title,
}: {
    busy: boolean;
    children: ReactNode;
    description?: string;
    scrollRef?: Ref<HTMLDivElement>;
    title: string;
}) {
    return (
        <section
            ref={scrollRef}
            aria-label={title}
            aria-busy={busy}
            className="min-h-0 overflow-y-auto px-4 py-4 [overscroll-behavior:contain] sm:px-[26px] sm:py-[22px]"
        >
            <h3 className="pb-[18px] text-lg! leading-[25px]! font-semibold text-foreground">
                {title}
            </h3>
            {description ? (
                <FieldDescription className="-mt-2! max-w-2xl pb-[18px] text-xs! leading-[18px]!">
                    {description}
                </FieldDescription>
            ) : null}
            {children}
        </section>
    );
}

export function SettingsLoadError({
    busy,
    message,
    onRetry,
    scrollRef,
    title,
}: {
    busy: boolean;
    message: string;
    onRetry: () => void;
    scrollRef?: Ref<HTMLDivElement>;
    title: string;
}) {
    const { language } = useLanguage();
    const isZh = language === "zh-CN";

    return (
        <section
            ref={scrollRef}
            aria-label={title}
            aria-busy={busy}
            className="min-h-0 overflow-y-auto px-4 py-4 [overscroll-behavior:contain] sm:px-[26px] sm:py-[22px]"
        >
            <Alert variant="destructiveSoft" density="comfortable">
                <AlertCircle aria-hidden="true" />
                <AlertTitle>{isZh ? "加载失败" : "Load failed"}</AlertTitle>
                <AlertDescription>
                    <span>{message}</span>
                    <Button
                        type="button"
                        variant="default"
                        size="sm"
                        className="mt-3"
                        onClick={onRetry}
                    >
                        <RotateCw data-icon="inline-start" aria-hidden="true" />
                        {isZh ? "重试" : "Retry"}
                    </Button>
                </AlertDescription>
            </Alert>
        </section>
    );
}

export function SettingsGroup({
    busy,
    children,
    description,
    footer,
    headingId,
    saveState = "idle",
    title,
    trailing,
}: {
    busy?: boolean;
    children: ReactNode;
    description: string;
    /** Usually `SettingsActions`, for blocks saved with a button. */
    footer?: ReactNode;
    headingId: string;
    /** Omit when the block reports its save state in `SettingsActions`. */
    saveState?: SettingsSaveState;
    title: string;
    trailing?: ReactNode;
}) {
    return (
        <section
            aria-busy={busy}
            aria-labelledby={headingId}
            className="mb-[22px]"
        >
            <header className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                    <h4
                        id={headingId}
                        className="font-semibold text-foreground"
                    >
                        {title}
                    </h4>
                    <p>{description}</p>
                </div>
                <SettingsSaveStatus state={saveState} />
                {trailing}
            </header>
            <FieldGroup className="gap-0">{children}</FieldGroup>
            {footer}
        </section>
    );
}

export function SettingsActionButton({
    className,
    ...props
}: ComponentProps<typeof Button>) {
    return (
        <Button
            type="button"
            variant="ghost"
            size="sm"
            className={cn("h-[26px] rounded-[7px] px-2.5 text-xs", className)}
            {...props}
        />
    );
}

/** Explicit save row for blocks edited as a form. */
export function SettingsActions({
    children,
    disabled,
    errorLabel,
    label,
    onSave,
    saveLabel,
    state,
}: {
    /** Extra actions shown after the save button. */
    children?: ReactNode;
    disabled: boolean;
    errorLabel?: string;
    label: string;
    onSave: () => void;
    /** Names the block being saved, since every block has a save button. */
    saveLabel: string;
    state: SettingsSaveState;
}) {
    const { language } = useLanguage();
    const isZh = language === "zh-CN";

    return (
        // biome-ignore lint/a11y/useSemanticElements: A fieldset would restyle and re-scope the action row.
        <div
            role="group"
            aria-label={label}
            className="mt-[18px] flex flex-wrap items-center justify-end gap-2"
        >
            <SettingsActionButton
                variant="default"
                aria-busy={state === "saving"}
                aria-label={saveLabel}
                disabled={disabled}
                onClick={onSave}
            >
                {isZh ? "保存" : "Save"}
                {state === "saving" ? (
                    <Spinner size="2xs" aria-hidden="true" />
                ) : null}
            </SettingsActionButton>
            {children}
            <SettingsSaveStatus errorLabel={errorLabel} state={state} />
        </div>
    );
}

export function SettingsRow({
    children,
    controlId,
    description,
    error,
    label,
    wide = false,
}: {
    children: ReactNode;
    /** Omit when the control names itself, for example a toggle group. */
    controlId?: string;
    description: string;
    /** Validation message; the control must reference `${controlId}-error`. */
    error?: string;
    label: string;
    /** Stacks the control below its label on narrow screens. */
    wide?: boolean;
}) {
    return (
        <Field
            data-invalid={error ? "true" : undefined}
            orientation="horizontal"
            className={cn(
                "grid gap-4 border-b border-border py-3 text-foreground! last:border-b-0 has-[>[data-slot=field-content]]:items-center",
                wide
                    ? "grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-4"
                    : "grid-cols-[minmax(0,1fr)_auto]",
            )}
        >
            <FieldContent className="min-w-0 gap-0.5">
                {controlId ? (
                    <FieldLabel
                        htmlFor={controlId}
                        className="text-[13px] leading-[18px] font-semibold"
                    >
                        {label}
                    </FieldLabel>
                ) : (
                    <FieldTitle className="text-[13px] leading-[18px] font-semibold">
                        {label}
                    </FieldTitle>
                )}
                <FieldDescription
                    id={controlId ? `${controlId}-description` : undefined}
                    className="text-xs! leading-[18px]! text-muted-foreground!"
                >
                    {description}
                </FieldDescription>
            </FieldContent>
            <FieldControl className="min-w-0">{children}</FieldControl>
            {error ? (
                <FieldError
                    id={controlId ? `${controlId}-error` : undefined}
                    className="col-span-full -mt-2 text-right text-[11.5px] font-medium"
                >
                    {error}
                </FieldError>
            ) : null}
        </Field>
    );
}

export function SettingsSegmentedControl<Value extends string>({
    busy,
    label,
    onValueChange,
    options,
    value,
}: {
    busy: boolean;
    label: string;
    onValueChange: (value: Value) => void;
    options: ReadonlyArray<{ label: string; value: Value }>;
    value: Value;
}) {
    return (
        <ToggleGroup
            aria-disabled={busy ? "true" : "false"}
            aria-label={label}
            className="rounded-[9px] border border-border bg-muted p-[3px]"
            disabled={busy}
            size="sm"
            type="single"
            value={value}
            onValueChange={(nextValue) => {
                if (nextValue) onValueChange(nextValue as Value);
            }}
        >
            {options.map((option) => (
                <ToggleGroupItem
                    key={option.value}
                    className="h-[27px] min-w-[52px] rounded-[6px] px-3.5 text-xs font-semibold text-[var(--fg-secondary)] hover:bg-transparent data-[state=on]:bg-card data-[state=on]:text-foreground data-[state=on]:shadow-xs dark:data-[state=on]:bg-foreground/8"
                    disabled={busy}
                    value={option.value}
                >
                    {option.label}
                </ToggleGroupItem>
            ))}
        </ToggleGroup>
    );
}

export function SettingsNumberInput({
    disabled,
    id,
    max = Number.MAX_SAFE_INTEGER,
    min,
    onCommit,
    value,
}: {
    disabled: boolean;
    id: string;
    max?: number;
    min: number;
    onCommit: (value: number) => void;
    value: number;
}) {
    const [draft, setDraft] = useState(String(value));
    const pendingRef = useRef<number | null>(null);
    const timeoutRef = useRef<number | undefined>(undefined);
    const onCommitRef = useRef(onCommit);
    onCommitRef.current = onCommit;

    useEffect(() => {
        setDraft(String(value));
    }, [value]);

    const flush = useCallback(() => {
        window.clearTimeout(timeoutRef.current);
        const pending = pendingRef.current;
        pendingRef.current = null;
        if (pending !== null) onCommitRef.current(pending);
    }, []);

    // Closing the dialog right after typing must not drop the value.
    useEffect(() => flush, [flush]);

    const commitDraft = () => {
        const parsed = Number(draft);
        const next =
            draft.trim() && Number.isFinite(parsed)
                ? Math.max(min, Math.min(max, Math.floor(parsed)))
                : value;
        setDraft(String(next));
        pendingRef.current = next === value ? null : next;
        flush();
    };

    return (
        <Input
            className="h-[30px] w-[120px] max-w-full px-2.5 font-mono text-xs"
            disabled={disabled}
            id={id}
            max={max === Number.MAX_SAFE_INTEGER ? undefined : max}
            min={min}
            type="number"
            value={draft}
            onBlur={commitDraft}
            onChange={(event) => {
                const text = event.target.value;
                const parsed = Number(text);
                setDraft(text);
                window.clearTimeout(timeoutRef.current);
                // Out-of-range text is still being typed; blur normalizes it.
                const ready =
                    text.trim() !== "" &&
                    Number.isInteger(parsed) &&
                    parsed >= min &&
                    parsed <= max &&
                    parsed !== value;
                pendingRef.current = ready ? parsed : null;
                if (ready) {
                    timeoutRef.current = window.setTimeout(
                        flush,
                        NUMBER_COMMIT_DELAY_MS,
                    );
                }
            }}
            onKeyDown={(event) => {
                if (event.key === "Enter") commitDraft();
            }}
        />
    );
}
