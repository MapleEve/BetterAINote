import { describe, expect, it } from "vitest";
import {
    canSeedTranscriptionSettings,
    getTranscriptionDefaultsUpdate,
} from "@/features/onboarding/transcription-defaults";

const FACTORY = {
    autoTranscribe: true,
    defaultTranscriptionLanguage: null,
    defaultTranscriptionProvider: null,
};

describe("transcription settings during setup", () => {
    it("fills in the defaults on the first run", () => {
        expect(canSeedTranscriptionSettings(FACTORY, false)).toBe(true);

        const seed = { canSeed: true, savedProvider: null };
        expect(
            getTranscriptionDefaultsUpdate({
                ...seed,
                language: "zh-CN",
                provider: "ticnote",
            }),
        ).toEqual({
            autoTranscribe: true,
            defaultTranscriptionLanguage: "zh",
            defaultTranscriptionProvider: "ticnote",
        });
        expect(
            getTranscriptionDefaultsUpdate({
                ...seed,
                language: "en",
                provider: null,
            }),
        ).toEqual({
            autoTranscribe: true,
            defaultTranscriptionLanguage: "en",
            defaultTranscriptionProvider: null,
        });
        expect(
            getTranscriptionDefaultsUpdate({
                ...seed,
                language: "zh-CN",
                provider: "feishu-minutes",
            }),
        ).toEqual({
            autoTranscribe: false,
            defaultTranscriptionLanguage: null,
            defaultTranscriptionProvider: "feishu-minutes",
        });
    });

    it.each([
        { ...FACTORY, autoTranscribe: false },
        { ...FACTORY, defaultTranscriptionLanguage: "ja" },
        { ...FACTORY, defaultTranscriptionProvider: "ticnote" as const },
    ])("treats changed settings as the user's own: %o", (settings) => {
        expect(canSeedTranscriptionSettings(settings, false)).toBe(false);
    });

    it("does not mistake auto detect chosen by a returning user for unset", () => {
        expect(canSeedTranscriptionSettings(FACTORY, true)).toBe(false);
    });

    it("sends nothing when a returning user skips the step", () => {
        for (const saved of [null, "ticnote"] as const) {
            expect(
                getTranscriptionDefaultsUpdate({
                    canSeed: false,
                    language: "zh-CN",
                    provider: saved,
                    savedProvider: saved,
                }),
            ).toBeNull();
        }
    });

    it("sends only the source when a returning user changes it", () => {
        expect(
            getTranscriptionDefaultsUpdate({
                canSeed: false,
                language: "zh-CN",
                provider: "feishu-minutes",
                savedProvider: "ticnote",
            }),
        ).toEqual({ defaultTranscriptionProvider: "feishu-minutes" });
    });
});
