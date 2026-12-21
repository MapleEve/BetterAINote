export const RECORDING_TAG_COLORS = [
    "purple",
    "blue",
    "red",
    "orange",
    "green",
    "slate",
] as const;

export const RECORDING_TAG_ICONS = [
    "grid",
    "user",
    "heart",
    "clock",
    "tag",
    "star",
    "dialog",
    "flag",
    "book",
    "bulb",
    "file",
    "mic",
] as const;

export type RecordingTagColor = (typeof RECORDING_TAG_COLORS)[number];
export type RecordingTagIcon = (typeof RECORDING_TAG_ICONS)[number];

export type RecordingTag = {
    id: string;
    name: string;
    color: RecordingTagColor;
    icon: RecordingTagIcon;
    recordingCount?: number;
};

export const MAX_RECORDING_TAG_NAME_LENGTH = 12;

export function isRecordingTagColor(
    value: unknown,
): value is RecordingTagColor {
    return (
        typeof value === "string" &&
        RECORDING_TAG_COLORS.includes(value as RecordingTagColor)
    );
}

export function isRecordingTagIcon(value: unknown): value is RecordingTagIcon {
    return (
        typeof value === "string" &&
        RECORDING_TAG_ICONS.includes(value as RecordingTagIcon)
    );
}

export function normalizeRecordingTagName(value: unknown) {
    return typeof value === "string" ? value.trim() : "";
}

export function isValidRecordingTagName(name: string) {
    return (
        name.length > 0 &&
        Array.from(name).length <= MAX_RECORDING_TAG_NAME_LENGTH
    );
}

export function isDuplicateRecordingTagName(
    catalog: readonly RecordingTag[],
    candidate: string,
    excludeTagId?: string,
) {
    const name = normalizeRecordingTagName(candidate);
    return catalog.some(
        (tag) =>
            tag.id !== excludeTagId &&
            normalizeRecordingTagName(tag.name) === name,
    );
}

export function toggleRecordingTagId(tagIds: readonly string[], tagId: string) {
    return tagIds.includes(tagId)
        ? tagIds.filter((id) => id !== tagId)
        : [...tagIds, tagId];
}

/** Re-reads assigned tags from the catalog so renames, recolors and deletes stay in sync. */
export function applyRecordingTagCatalog(
    tags: readonly RecordingTag[],
    catalog: readonly RecordingTag[],
) {
    const catalogById = new Map(catalog.map((tag) => [tag.id, tag]));
    return tags.flatMap((tag) => {
        const current = catalogById.get(tag.id);
        if (!current) return [];
        const { recordingCount: _count, ...visual } = current;
        return [visual];
    });
}

export function adjustRecordingTagCounts(
    catalog: readonly RecordingTag[],
    previousTagIds: readonly string[],
    nextTagIds: readonly string[],
) {
    const previous = new Set(previousTagIds);
    const next = new Set(nextTagIds);
    return catalog.map((tag) => {
        const delta =
            (next.has(tag.id) ? 1 : 0) - (previous.has(tag.id) ? 1 : 0);
        if (delta === 0) return tag;
        return {
            ...tag,
            recordingCount: Math.max(0, (tag.recordingCount ?? 0) + delta),
        };
    });
}
