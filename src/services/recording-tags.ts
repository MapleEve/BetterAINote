import {
    isRecordingTagColor,
    isRecordingTagIcon,
    type RecordingTag,
} from "@/lib/recording-tags";

const RECORDING_TAGS_ENDPOINT = "/api/recording-tags";

export type RecordingTagDraft = Pick<RecordingTag, "color" | "icon" | "name">;

export class RecordingTagRequestError extends Error {
    constructor(
        message: string,
        public readonly status: number,
    ) {
        super(message);
        this.name = "RecordingTagRequestError";
    }
}

function parseRecordingTag(value: unknown): RecordingTag | null {
    if (!value || typeof value !== "object") return null;
    const tag = value as Record<string, unknown>;
    if (
        typeof tag.id !== "string" ||
        typeof tag.name !== "string" ||
        !isRecordingTagColor(tag.color) ||
        !isRecordingTagIcon(tag.icon)
    ) {
        return null;
    }

    return {
        id: tag.id,
        name: tag.name,
        color: tag.color,
        icon: tag.icon,
        ...(typeof tag.recordingCount === "number"
            ? { recordingCount: tag.recordingCount }
            : {}),
    };
}

async function requestJson(input: string, init: RequestInit) {
    let response: Response;
    try {
        response = await fetch(input, init);
    } catch {
        throw new RecordingTagRequestError("Network request failed", 0);
    }

    const data = (await response.json().catch(() => null)) as Record<
        string,
        unknown
    > | null;
    if (!response.ok) {
        throw new RecordingTagRequestError(
            typeof data?.error === "string" ? data.error : "Request failed",
            response.status,
        );
    }

    return data ?? {};
}

function requireTag(data: Record<string, unknown>) {
    const tag = parseRecordingTag(data.tag);
    if (!tag) {
        throw new RecordingTagRequestError("Invalid tag response", 500);
    }
    return tag;
}

function jsonInit(method: string, body: unknown): RequestInit {
    return {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
    };
}

export async function createRecordingTag(draft: RecordingTagDraft) {
    const data = await requestJson(
        RECORDING_TAGS_ENDPOINT,
        jsonInit("POST", draft),
    );
    return requireTag(data);
}

export async function updateRecordingTag(
    tagId: string,
    draft: RecordingTagDraft,
) {
    const data = await requestJson(
        `${RECORDING_TAGS_ENDPOINT}/${encodeURIComponent(tagId)}`,
        jsonInit("PATCH", draft),
    );
    return requireTag(data);
}

export async function deleteRecordingTag(tagId: string) {
    await requestJson(
        `${RECORDING_TAGS_ENDPOINT}/${encodeURIComponent(tagId)}`,
        { method: "DELETE" },
    );
}

export async function saveRecordingTagAssignments(
    recordingId: string,
    tagIds: string[],
) {
    const data = await requestJson(
        `/api/recordings/${encodeURIComponent(recordingId)}/tags`,
        jsonInit("PUT", { tagIds }),
    );
    if (!Array.isArray(data.tags)) {
        throw new RecordingTagRequestError("Invalid tags response", 500);
    }
    return data.tags.flatMap((value) => {
        const tag = parseRecordingTag(value);
        return tag ? [tag] : [];
    });
}
