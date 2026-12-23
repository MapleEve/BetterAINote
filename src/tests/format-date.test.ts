import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    formatListTime,
    formatTimeAgo,
    formatTimeUntil,
} from "@/lib/format-date";

const NOW = new Date(2026, 11, 23, 9, 30);
const minutes = (count: number) => new Date(NOW.getTime() + count * 60_000);

beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
});
afterEach(() => {
    vi.useRealTimers();
});

describe("relative times", () => {
    it("puts a space between the number and the Chinese unit", () => {
        expect(formatTimeAgo(minutes(-12), "zh-CN", "刚刚")).toBe("12 分钟前");
        expect(formatTimeAgo(minutes(-12), "en", "just now")).toBe(
            "12 minutes ago",
        );
    });

    it("counts up to a moment and says nothing once it has passed", () => {
        expect(formatTimeUntil(minutes(3.2), "zh-CN")).toBe("4 分钟后");
        expect(formatTimeUntil(minutes(180), "en")).toBe("in 3 hours");
        expect(formatTimeUntil(minutes(0), "zh-CN")).toBe("");
        expect(formatTimeUntil(minutes(-5), "zh-CN")).toBe("");
        expect(formatTimeUntil(new Date(Number.NaN), "zh-CN")).toBe("");
    });
});

describe("list row time", () => {
    const labels = { justNow: "刚刚", today: "今天", yesterday: "昨天" };
    const format = (date: Date) =>
        formatListTime(date, "absolute", "zh-CN", labels);

    it("names the day by the calendar, not by 24 hours", () => {
        expect(format(new Date(2026, 11, 23, 0, 5))).toBe("今天 00:05");
        expect(format(new Date(2026, 11, 22, 23, 55))).toBe("昨天 23:55");
        const older = format(new Date(2026, 11, 21, 23, 55));
        expect(older).toMatch(/12.*21/);
        expect(older).not.toContain("昨天");
    });

    it("follows the relative date setting", () => {
        expect(formatListTime(minutes(-12), "relative", "zh-CN", labels)).toBe(
            "12 分钟前",
        );
    });
});
