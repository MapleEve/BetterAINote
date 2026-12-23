const HAN = /\p{Script=Han}/u;

/**
 * Some routes answer with an English sentence. The Chinese interface shows its
 * own wording for those instead.
 */
export function readableMessage(
    message: string | null | undefined,
    fallback: { en: string; zh: string },
    isZh: boolean,
) {
    const text = message?.trim();
    if (text && (!isZh || HAN.test(text))) return text;
    return isZh ? fallback.zh : fallback.en;
}
