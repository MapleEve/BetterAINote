import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nextSyncText } from "@/features/dashboard/next-sync-text";
import { translate } from "@/lib/i18n";

describe("when sources are read next", () => {
    const now = new Date("2026-04-18T10:00:00.000Z");
    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(now);
    });
    afterEach(() => vi.useRealTimers());

    const text = (minutes: number | null, autoSyncEnabled = true) =>
        nextSyncText(
            (key, values) => translate("zh-CN", key, values),
            "zh-CN",
            {
                autoSyncEnabled,
                nextSyncTime:
                    minutes === null
                        ? null
                        : new Date(now.getTime() + minutes * 60_000),
            },
        );

    it("counts down to the next read, also before the first one", () => {
        expect(text(4)).toMatch(/^下次更新.*4.*分钟后$/);
    });

    it("never calls a coming read a past one", () => {
        for (const minutes of [null, 0, -3]) {
            expect(text(minutes)).toBe("等待自动更新");
        }
        expect(text(4, false)).toBe("你仍可以手动检查新录音。");
    });
});
