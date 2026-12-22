import type {
    VoiceTranscribePayload,
    VoiceTranscribeSegment,
} from "@/lib/transcription/providers/types";

export function deriveSpeakerMapFromVoiceTranscribePayload(
    payload: VoiceTranscribePayload | null | undefined,
) {
    if (!payload) {
        return null;
    }

    const entries = Object.entries(payload.speakerMap ?? {});
    const nextMap: Record<string, string> = {};

    for (const [label, match] of entries) {
        const matchedName = match.matchedName?.trim();
        if (matchedName) {
            nextMap[label] = matchedName;
        }
    }

    if (Object.keys(nextMap).length > 0) {
        return nextMap;
    }

    for (const segment of payload.segments ?? []) {
        const matchedName = segment.speakerName?.trim();
        if (matchedName) {
            nextMap[segment.speakerLabel] = matchedName;
        }
    }

    return Object.keys(nextMap).length > 0 ? nextMap : null;
}

export function mergeSpeakerMaps(
    savedSpeakerMap: Record<string, string> | null | undefined,
    payload: VoiceTranscribePayload | null | undefined,
) {
    if (savedSpeakerMap) {
        return savedSpeakerMap;
    }

    return deriveSpeakerMapFromVoiceTranscribePayload(payload);
}

export function applySpeakerMap(
    text: string,
    speakerMap: Record<string, string> | null | undefined,
) {
    if (!speakerMap || Object.keys(speakerMap).length === 0) {
        return text;
    }

    const nameByLabel = new Map(
        Object.entries(speakerMap)
            .filter(([label, name]) => label && name.trim())
            .map(([label, name]) => [label.toLowerCase(), name]),
    );
    if (nameByLabel.size === 0) {
        return text;
    }

    // One pass, so a name that looks like another label is not replaced again.
    const labels = [...nameByLabel.keys()]
        .sort((left, right) => right.length - left.length)
        .map(
            (label) =>
                label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") +
                // "Speaker 1" must not match the start of "Speaker 10".
                (/\d$/.test(label) ? "(?!\\d)" : ""),
        );
    return text.replace(
        new RegExp(labels.join("|"), "gi"),
        (label) => nameByLabel.get(label.toLowerCase()) ?? label,
    );
}

export function buildTranscriptMetrics(
    text: string,
    speakerMap: Record<string, string> | null,
) {
    const trimmed = text.trim();

    return {
        wordCount: trimmed ? trimmed.split(/\s+/).length : 0,
        characterCount: text.length,
        mappedSpeakerCount: Object.values(speakerMap ?? {}).filter((name) =>
            name.trim(),
        ).length,
    };
}

export function buildDisplaySegments(
    payload: VoiceTranscribePayload | null | undefined,
    speakerMap: Record<string, string> | null | undefined,
) {
    if (!payload || !Array.isArray(payload.segments)) {
        return null;
    }

    return payload.segments.map((segment: VoiceTranscribeSegment) => ({
        ...segment,
        // A saved map is authoritative: a label the user unlinked or dismissed
        // must not fall back to the provider's name.
        displaySpeaker:
            speakerMap?.[segment.speakerLabel]?.trim() ||
            (speakerMap ? null : segment.speakerName?.trim()) ||
            segment.speakerLabel,
    }));
}
