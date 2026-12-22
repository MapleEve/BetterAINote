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
