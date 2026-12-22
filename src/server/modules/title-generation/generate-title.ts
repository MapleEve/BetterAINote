import { eq } from "drizzle-orm";
import { OpenAI } from "openai";
import { db } from "@/db";
import { userSettings } from "@/db/schema/core";
import {
    getDefaultPromptConfig,
    getPromptById,
    type PromptConfiguration,
} from "@/lib/ai/prompt-presets";
import { getDecryptedTitleGenerationProviderConfig } from "./config";

const DEFAULT_CHAT_MODEL = "gpt-4.1-mini";

type TitleGenerationMetadata = {
    recordingDate?: string | null;
    recordingTime?: string | null;
    currentFilename?: string | null;
};

export type TitleGenerationResult =
    | { status: "generated"; title: string }
    | { status: "unconfigured" }
    | { status: "failed" };

export async function generateTitleFromTranscription(
    userId: string,
    transcriptionText: string,
    metadata?: TitleGenerationMetadata,
): Promise<string | null> {
    const result = await generateTitleForTranscription(
        userId,
        transcriptionText,
        metadata,
    );
    return result.status === "generated" ? result.title : null;
}

/**
 * Same as generateTitleFromTranscription, but tells an unconfigured service
 * apart from a provider failure so callers can show the right state.
 */
export async function generateTitleForTranscription(
    userId: string,
    transcriptionText: string,
    metadata?: TitleGenerationMetadata,
): Promise<TitleGenerationResult> {
    try {
        const [userSettingsRow] = await db
            .select()
            .from(userSettings)
            .where(eq(userSettings.userId, userId))
            .limit(1);

        let promptConfig: PromptConfiguration = getDefaultPromptConfig();
        if (userSettingsRow?.titleGenerationPrompt) {
            const config =
                userSettingsRow.titleGenerationPrompt as PromptConfiguration;
            promptConfig = {
                selectedPrompt: config.selectedPrompt || "default",
                customPrompts: config.customPrompts || [],
            };
        }

        let promptTemplate = getPromptById(
            promptConfig.selectedPrompt,
            promptConfig,
        );

        if (!promptTemplate) {
            console.warn(
                `Prompt not found: ${promptConfig.selectedPrompt}, using default`,
            );
            const defaultConfig = getDefaultPromptConfig();
            promptTemplate = getPromptById(
                defaultConfig.selectedPrompt,
                defaultConfig,
            );
            if (!promptTemplate) {
                return { status: "failed" };
            }
        }

        const dedicatedConfig =
            await getDecryptedTitleGenerationProviderConfig(userId);

        const apiKey = dedicatedConfig.apiKey;
        const baseURL = dedicatedConfig.baseUrl || undefined;
        const model = dedicatedConfig.model || DEFAULT_CHAT_MODEL;

        if (!apiKey) {
            return { status: "unconfigured" };
        }

        const openai = new OpenAI({
            apiKey,
            baseURL,
        });

        // Truncate transcription if too long (to save tokens)
        const maxTranscriptionLength = 2000;
        const truncatedTranscription =
            transcriptionText.length > maxTranscriptionLength
                ? `${transcriptionText.substring(0, maxTranscriptionLength)}...`
                : transcriptionText;

        const prompt = promptTemplate
            .replace("{transcription}", truncatedTranscription)
            .replace("{recording_date}", metadata?.recordingDate || "unknown")
            .replace("{recording_time}", metadata?.recordingTime || "unknown")
            .replace("{current_filename}", metadata?.currentFilename || "None");

        const response = await openai.chat.completions.create({
            model,
            messages: [
                {
                    role: "system",
                    content:
                        "You generate clean filenames for synced audio recordings. Follow the requested filename format exactly and do not add explanations.",
                },
                {
                    role: "user",
                    content: prompt,
                },
            ],
            temperature: 0.2,
            max_tokens: 80,
        });

        const title = response.choices[0]?.message?.content?.trim() || null;

        if (!title) {
            return { status: "failed" };
        }

        // Clean up the title (remove quotes, colons, etc. if AI didn't follow rules)
        let cleanedTitle = title
            .replace(/^["']|["']$/g, "")
            .replace(/[\\/:*?"<>|]/g, " ")
            .replace(/\s+/g, " ")
            .trim();

        if (cleanedTitle.length > 96) {
            cleanedTitle = cleanedTitle.substring(0, 96).trim();
        }

        return cleanedTitle
            ? { status: "generated", title: cleanedTitle }
            : { status: "failed" };
    } catch (error) {
        // Never log the message: provider errors can echo request content.
        const status = (error as { status?: unknown } | null)?.status;
        console.error("Error generating title:", {
            type: error instanceof Error ? error.constructor.name : "unknown",
            status: typeof status === "number" ? status : null,
        });
        return { status: "failed" };
    }
}
