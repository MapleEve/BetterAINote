import { formatTimeUntil } from "@/lib/format-date";
import type { UiLanguage } from "@/lib/i18n";

type Translator = (
    key: string,
    replacements?: Record<string, string | number>,
) => string;

/** When sources are read next. Nothing is made up when that is not known. */
export function nextSyncText(
    t: Translator,
    language: UiLanguage,
    {
        autoSyncEnabled,
        nextSyncTime,
    }: { autoSyncEnabled: boolean; nextSyncTime: Date | null },
) {
    if (!autoSyncEnabled) {
        return t("activityOverlay.status.manualCheckAvailable");
    }
    const time = nextSyncTime ? formatTimeUntil(nextSyncTime, language) : "";
    return time
        ? t("activityOverlay.status.nextUpdateAt", { time })
        : t("activityOverlay.status.waitingForAutoUpdate");
}
