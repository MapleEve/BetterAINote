import { localizeVoScriptMessage } from "@/features/settings/voscript-messages";

export function describedBy(...ids: Array<string | false | undefined>) {
    return ids.filter(Boolean).join(" ") || undefined;
}

/** Names the block a save button belongs to, and how its save went. */
export function getSaveLabel(state: string, target: string, isZh: boolean) {
    if (state === "saving") {
        return isZh ? `${target}保存中` : `Saving ${target}`;
    }
    if (state === "saved") {
        return isZh ? `${target}已保存` : `${target} saved`;
    }
    return isZh ? `保存${target}` : `Save ${target}`;
}

/** A block that failed validation says so beside the field itself. */
export function getSaveErrorLabel(
    error: string | null,
    isInvalid: boolean,
    isZh: boolean,
) {
    if (isInvalid) return isZh ? "还没有保存" : "Not saved yet";
    return localizeVoScriptMessage(
        error ?? "Failed to update VoScript settings",
        isZh,
    );
}
