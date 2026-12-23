"use client";

import type { ReactNode } from "react";
import {
    type SaveState,
    SaveStatus,
    SettingsActions,
    SettingsButton,
} from "@/components/business/settings-actions";
import { useLanguage } from "@/components/language-provider";

/** Save state in the interface language. */
export function SettingsSaveStatus({
    errorLabel,
    id,
    state,
}: {
    errorLabel?: string;
    id?: string;
    state: SaveState;
}) {
    const { language } = useLanguage();
    const isZh = language === "zh-CN";
    const labels: Record<SaveState, string> = {
        error:
            errorLabel ??
            (isZh
                ? "保存失败，已恢复原值"
                : "Save failed. The previous value was restored."),
        idle: "",
        saved: isZh ? "已保存" : "Saved",
        saving: isZh ? "保存中" : "Saving",
    };

    return (
        <SaveStatus id={id} state={state}>
            {labels[state]}
        </SaveStatus>
    );
}

/** Explicit save row for blocks edited as a form. */
export function SettingsSaveActions({
    children,
    disabled,
    errorLabel,
    label,
    onSave,
    saveLabel,
    state,
    statusId,
}: {
    /** Extra actions shown after the save button. */
    children?: ReactNode;
    disabled: boolean;
    errorLabel?: string;
    label: string;
    onSave: () => void;
    /** Names the block being saved, since every block has a save button. */
    saveLabel: string;
    state: SaveState;
    statusId?: string;
}) {
    const { language } = useLanguage();

    return (
        <SettingsActions aria-label={label} className="mt-[18px]">
            <SettingsButton
                aria-describedby={state === "idle" ? undefined : statusId}
                aria-label={saveLabel}
                busy={state === "saving"}
                disabled={disabled}
                onClick={onSave}
                variant="primary"
            >
                {language === "zh-CN" ? "保存" : "Save"}
            </SettingsButton>
            {children}
            <SettingsSaveStatus
                errorLabel={errorLabel}
                id={statusId}
                state={state}
            />
        </SettingsActions>
    );
}
