import { describe, expect, it } from "vitest";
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
});
