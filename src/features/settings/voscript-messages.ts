import { localizeServiceUrlProblem } from "@/features/settings/localized-message";
import {
    PUBLIC_VOICEPRINT_AUTH_ERROR,
    PUBLIC_VOICEPRINT_NOT_FOUND_ERROR,
    PUBLIC_VOICEPRINT_REQUEST_ERROR,
    PUBLIC_VOICEPRINT_SERVICE_ERROR,
} from "@/lib/voice-transcribe/public-errors";

const BETTERAINOTE_UNREACHABLE = {
    en: "BetterAINote could not be reached. Check that it is running.",
    zh: "无法连接 BetterAINote，请确认服务正在运行。",
};

/**
 * The settings and voiceprint routes answer with one fixed public message per
 * failure. Known ones are shown in the interface language; anything else is a
 * specific validation message and is shown as received.
 */
const VOSCRIPT_MESSAGES: Record<string, { en: string; zh: string }> = {
    // How Chrome, Safari and Firefox report that BetterAINote is unreachable.
    "Failed to fetch": BETTERAINOTE_UNREACHABLE,
    "Load failed": BETTERAINOTE_UNREACHABLE,
    "NetworkError when attempting to fetch resource.": BETTERAINOTE_UNREACHABLE,
    "Failed to fetch VoScript settings": {
        en: "VoScript settings could not be loaded. Try again.",
        zh: "VoScript 设置加载失败，请重试。",
    },
    "Failed to update VoScript settings": {
        en: "Save failed. Your changes are still in the form.",
        zh: "保存失败，已保留填写内容",
    },
    "Failed to test VoScript connection": {
        en: "The service could not be reached. Check the service URL.",
        zh: "无法连接到服务，请检查服务地址。",
    },
    "VoScript host is unreachable from this device": {
        en: "This device cannot reach the service. Check the service URL. On macOS, also allow BetterAINote under System Settings > Privacy & Security > Local Network.",
        zh: "本机无法访问该服务。请检查服务地址；macOS 还需在「系统设置 > 隐私与安全性 > 本地网络」中允许 BetterAINote。",
    },
    "Failed to fetch speaker profiles": {
        en: "Saved speakers could not be read from this device. Try again.",
        zh: "本地说话人档案读取失败，请重试。",
    },
    "Speaker profile not found": {
        en: "This speaker no longer exists. Refresh and try again.",
        zh: "这个说话人已不存在，请刷新后重试。",
    },
    "Invalid speaker profile retry operation": {
        en: "This retry is no longer valid. Refresh to see the current speakers.",
        zh: "这次重试已失效，请刷新后查看当前的说话人。",
    },
    "displayName is required": {
        en: "Speaker name is required",
        zh: "必须填写说话人名称",
    },
    "Failed to fetch remote voiceprints": {
        en: "VoScript did not respond. Retry, or check the service connection above.",
        zh: "VoScript 没有响应。点击重试或先检查上面的服务连接。",
    },
    "Configure a private transcription service URL to browse remote voiceprints.":
        {
            en: "Save a working VoScript connection first.",
            zh: "请先在 VoScript 保存可用的服务连接。",
        },
    "The configured voice-transcribe provider is missing a base URL.": {
        en: "Save a working VoScript connection first.",
        zh: "请先在 VoScript 保存可用的服务连接。",
    },
    [PUBLIC_VOICEPRINT_SERVICE_ERROR]: {
        en: "The voiceprint service is temporarily unavailable. Try again later.",
        zh: PUBLIC_VOICEPRINT_SERVICE_ERROR,
    },
    [PUBLIC_VOICEPRINT_AUTH_ERROR]: {
        en: "VoScript rejected the API key. Check it and try again.",
        zh: PUBLIC_VOICEPRINT_AUTH_ERROR,
    },
    [PUBLIC_VOICEPRINT_NOT_FOUND_ERROR]: {
        en: "The voiceprint no longer exists. Refresh and try again.",
        zh: PUBLIC_VOICEPRINT_NOT_FOUND_ERROR,
    },
    [PUBLIC_VOICEPRINT_REQUEST_ERROR]: {
        en: "The voiceprint could not be changed. Check the name and try again.",
        zh: PUBLIC_VOICEPRINT_REQUEST_ERROR,
    },
};

export function localizeVoScriptMessage(message: string, isZh: boolean) {
    const known = Object.hasOwn(VOSCRIPT_MESSAGES, message)
        ? VOSCRIPT_MESSAGES[message]
        : null;
    if (!known) return localizeServiceUrlProblem(message, isZh) ?? message;
    return isZh ? known.zh : known.en;
}
