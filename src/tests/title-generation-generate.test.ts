import { beforeEach, describe, expect, it, type Mock, vi } from "vitest";

const { createCompletion } = vi.hoisted(() => ({
    createCompletion: vi.fn(),
}));

vi.mock("@/db", () => ({
    db: {
        select: vi.fn(() => ({
            from: vi.fn(() => ({
                where: vi.fn(() => ({
                    limit: vi.fn().mockResolvedValue([]),
                })),
            })),
        })),
    },
}));

vi.mock("@/server/modules/title-generation/config", () => ({
    getDecryptedTitleGenerationProviderConfig: vi.fn(),
}));

vi.mock("openai", () => ({
    OpenAI: vi.fn().mockImplementation(function OpenAIStub() {
        return { chat: { completions: { create: createCompletion } } };
    }),
}));

import { OpenAI } from "openai";
import { isTitleGenerationConfigured } from "@/lib/ai/title-generation-config";
import { getDecryptedTitleGenerationProviderConfig } from "@/server/modules/title-generation/config";
import {
    generateTitleForTranscription,
    generateTitleFromTranscription,
} from "@/server/modules/title-generation/generate-title";

const configured = {
    apiKey: "test-key",
    baseUrl: "http://127.0.0.1:9/v1",
    model: "local-model",
};

describe("generateTitleForTranscription", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        (getDecryptedTitleGenerationProviderConfig as Mock).mockResolvedValue(
            configured,
        );
    });

    it("reports an unconfigured service without calling the provider", async () => {
        (getDecryptedTitleGenerationProviderConfig as Mock).mockResolvedValue({
            apiKey: null,
            baseUrl: null,
            model: null,
        });

        await expect(
            generateTitleForTranscription("user-1", "Speaker 1: hello"),
        ).resolves.toEqual({ status: "unconfigured" });
        expect(OpenAI).not.toHaveBeenCalled();
    });

    it("returns a cleaned title from the configured provider", async () => {
        createCompletion.mockResolvedValue({
            choices: [{ message: { content: '"Weekly: launch / review"' } }],
        });

        await expect(
            generateTitleForTranscription("user-1", "Speaker 1: hello", {
                recordingDate: "2026-04-18",
            }),
        ).resolves.toEqual({
            status: "generated",
            title: "Weekly launch review",
        });
        expect(OpenAI).toHaveBeenCalledWith({
            apiKey: "test-key",
            baseURL: "http://127.0.0.1:9/v1",
        });
        expect(createCompletion).toHaveBeenCalledWith(
            expect.objectContaining({ model: "local-model" }),
        );
    });

    it("generates with the default model when only an API key is saved, and the UI agrees", async () => {
        (getDecryptedTitleGenerationProviderConfig as Mock).mockResolvedValue({
            apiKey: "test-key",
            baseUrl: null,
            model: null,
        });
        createCompletion.mockResolvedValue({
            choices: [{ message: { content: "Default model title" } }],
        });

        await expect(
            generateTitleForTranscription("user-1", "Speaker 1: hello"),
        ).resolves.toEqual({
            status: "generated",
            title: "Default model title",
        });
        expect(
            isTitleGenerationConfigured({ titleGenerationApiKeySet: true }),
        ).toBe(true);
        expect(
            isTitleGenerationConfigured({ titleGenerationApiKeySet: false }),
        ).toBe(false);
        expect(isTitleGenerationConfigured(null)).toBe(false);
    });

    it("logs the provider status without its message", async () => {
        createCompletion.mockRejectedValueOnce(
            Object.assign(new Error("secret request echo"), { status: 401 }),
        );
        const consoleError = vi
            .spyOn(console, "error")
            .mockImplementation(() => undefined);

        await generateTitleForTranscription("user-1", "Speaker 1: hello");

        expect(consoleError).toHaveBeenCalledWith("Error generating title:", {
            type: "Error",
            status: 401,
        });
        consoleError.mockRestore();
    });

    it("reports empty or failing provider responses as failed", async () => {
        createCompletion
            .mockResolvedValueOnce({ choices: [{ message: { content: "" } }] })
            .mockRejectedValueOnce(new Error("upstream 500"));
        const consoleError = vi
            .spyOn(console, "error")
            .mockImplementation(() => undefined);

        await expect(
            generateTitleForTranscription("user-1", "Speaker 1: hello"),
        ).resolves.toEqual({ status: "failed" });
        await expect(
            generateTitleForTranscription("user-1", "Speaker 1: hello"),
        ).resolves.toEqual({ status: "failed" });
        consoleError.mockRestore();
    });

    it("keeps the nullable helper for existing callers", async () => {
        createCompletion.mockResolvedValue({
            choices: [{ message: { content: "Plain title" } }],
        });

        await expect(
            generateTitleFromTranscription("user-1", "Speaker 1: hello"),
        ).resolves.toBe("Plain title");

        (getDecryptedTitleGenerationProviderConfig as Mock).mockResolvedValue({
            apiKey: null,
            baseUrl: null,
            model: null,
        });
        await expect(
            generateTitleFromTranscription("user-1", "Speaker 1: hello"),
        ).resolves.toBeNull();
    });
});
