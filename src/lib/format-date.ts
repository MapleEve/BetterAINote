import {
    format,
    formatDistanceToNow,
    formatDistanceToNowStrict,
} from "date-fns";
import { enUS, zhCN } from "date-fns/locale";
import type { UiLanguage } from "@/lib/i18n";
import type { DateTimeFormat } from "@/types/common";

export type { DateTimeFormat };

function getDateFnsLocale(language: UiLanguage) {
    return language === "zh-CN" ? zhCN : enUS;
}

export function formatRelativeDistance(
    date: Date | string,
    language: UiLanguage,
): string {
    const dateObj = typeof date === "string" ? new Date(date) : date;
    return formatDistanceToNowStrict(dateObj, {
        locale: getDateFnsLocale(language),
    });
}

/** Day and month as text; other years are named so an old date is not misread. */
export function formatCalendarDay(date: Date, language: UiLanguage) {
    const thisYear = date.getFullYear() === new Date().getFullYear();
    const locale = getDateFnsLocale(language);
    return language === "zh-CN"
        ? format(date, thisYear ? "M 月 d 日" : "yyyy 年 M 月 d 日", { locale })
        : format(date, thisYear ? "MMM d" : "MMM d, yyyy", { locale });
}

export function formatCalendarDayShort(date: Date) {
    return format(
        date,
        date.getFullYear() === new Date().getFullYear()
            ? "MM-dd"
            : "yyyy-MM-dd",
    );
}

/** Recording lengths are stored in milliseconds. */
export function formatRecordingDuration(durationMs: number) {
    const seconds = Math.floor(durationMs / 1000);
    if (!Number.isFinite(seconds) || seconds <= 0) return "00:00";
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const secs = seconds % 60;
    if (hours > 0) {
        return `${hours}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
    }
    return `${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

/** Chinese copy keeps a space between a number and the word after it. */
function spaceAfterNumber(text: string) {
    return text.replace(/(\d)(?=\p{Script=Han})/gu, "$1 ");
}

/** "5 minutes ago", or the date once it is a week old. */
export function formatTimeAgo(
    date: Date | string,
    language: UiLanguage,
    justNow: string,
): string {
    const dateObj = typeof date === "string" ? new Date(date) : date;
    const minutes = Math.floor((Date.now() - dateObj.getTime()) / 60_000);
    if (Number.isNaN(minutes)) return "";
    if (minutes < 1) return justNow;

    const relative = new Intl.RelativeTimeFormat(language);
    if (minutes < 60)
        return spaceAfterNumber(relative.format(-minutes, "minute"));
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return spaceAfterNumber(relative.format(-hours, "hour"));
    const days = Math.floor(hours / 24);
    return days < 7
        ? spaceAfterNumber(relative.format(-days, "day"))
        : formatDateTime(dateObj, "absolute", language);
}

/** "in 4 minutes"; empty once the moment has passed. */
export function formatTimeUntil(date: Date, language: UiLanguage): string {
    const minutes = Math.ceil((date.getTime() - Date.now()) / 60_000);
    if (!(minutes > 0)) return "";
    const relative = new Intl.RelativeTimeFormat(language);
    return spaceAfterNumber(
        minutes < 60
            ? relative.format(minutes, "minute")
            : relative.format(Math.round(minutes / 60), "hour"),
    );
}

/** Short time of a list row: it never needs more than the day it belongs to. */
export function formatListTime(
    date: Date | string,
    formatType: DateTimeFormat,
    language: UiLanguage,
    labels: { justNow: string; today: string; yesterday: string },
): string {
    const dateObj = typeof date === "string" ? new Date(date) : date;
    if (formatType !== "absolute") {
        return formatTimeAgo(dateObj, language, labels.justNow);
    }
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const startOfDate = new Date(dateObj);
    startOfDate.setHours(0, 0, 0, 0);
    const days = Math.round(
        (startOfToday.getTime() - startOfDate.getTime()) / 86_400_000,
    );
    const time = format(dateObj, "HH:mm");
    if (days === 0) return `${labels.today} ${time}`;
    if (days === 1) return `${labels.yesterday} ${time}`;
    return formatCalendarDay(dateObj, language);
}

export function formatDateTime(
    date: Date | string,
    formatType: DateTimeFormat = "relative",
    language: UiLanguage = "zh-CN",
): string {
    const dateObj = typeof date === "string" ? new Date(date) : date;
    const locale = getDateFnsLocale(language);

    switch (formatType) {
        case "relative":
            return formatDistanceToNow(dateObj, {
                addSuffix: true,
                locale,
            });
        case "absolute":
            return language === "zh-CN"
                ? format(dateObj, "yyyy/MM/dd HH:mm", { locale })
                : format(dateObj, "MMM d, yyyy h:mm a", { locale });
        case "iso":
            return dateObj.toISOString();
        default:
            return formatDistanceToNow(dateObj, {
                addSuffix: true,
                locale,
            });
    }
}
