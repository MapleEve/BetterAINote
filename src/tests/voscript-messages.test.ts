import { describe, expect, it } from "vitest";
import { readableMessage } from "@/features/settings/localized-message";
import { localizeVoScriptMessage } from "@/features/settings/voscript-messages";
import { VoiceTranscribeHttpError } from "@/lib/voice-transcribe/client";
import { getPublicVoiceTranscribeErrorMessage } from "@/lib/voice-transcribe/public-errors";

describe("VoScript message localization", () => {
    it("tells a rejected key apart from an unavailable service in both languages", () => {
        const describeStatus = (status: number, isZh: boolean) =>
            localizeVoScriptMessage(
                getPublicVoiceTranscribeErrorMessage(
                    new VoiceTranscribeHttpError("token=secret", status),
                ),
                isZh,
            );

        for (const status of [401, 403]) {
            expect(describeStatus(status, true)).toBe(
                "VoScript 拒绝了 API key，请检查后重试",
            );
            expect(describeStatus(status, false)).toBe(
                "VoScript rejected the API key. Check it and try again.",
            );
        }
        expect(describeStatus(503, true)).toBe(
            "声纹服务暂时不可用，请稍后重试",
        );
        expect(describeStatus(503, false)).toBe(
            "The voiceprint service is temporarily unavailable. Try again later.",
        );
    });

    it("leaves specific validation messages and object keys untouched", () => {
        for (const message of [
            "privateTranscriptionBaseUrl must not include credentials",
            "constructor",
            "",
        ]) {
            expect(localizeVoScriptMessage(message, true)).toBe(message);
        }
    });

    it("never shows an English server sentence in the Chinese interface", () => {
        const fallback = {
            en: "Failed to update speaker profile",
            zh: "更新说话人档案失败",
        };

        expect(
            readableMessage("Failed to update speaker profile", fallback, true),
        ).toBe("更新说话人档案失败");
        expect(readableMessage(undefined, fallback, true)).toBe(fallback.zh);
        expect(readableMessage("  ", fallback, false)).toBe(fallback.en);
        expect(readableMessage("名称已被使用", fallback, true)).toBe(
            "名称已被使用",
        );
        expect(readableMessage("Name is taken", fallback, false)).toBe(
            "Name is taken",
        );
        expect(localizeVoScriptMessage("Speaker profile not found", true)).toBe(
            "这个说话人已不存在，请刷新后重试。",
        );
    });
});
