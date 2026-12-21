import { afterEach, describe, expect, it, vi } from "vitest";
import {
    adjustRecordingTagCounts,
    applyRecordingTagCatalog,
    isDuplicateRecordingTagName,
    type RecordingTag,
    toggleRecordingTagId,
} from "@/lib/recording-tags";
import {
    createRecordingTag,
    deleteRecordingTag,
    RecordingTagRequestError,
    saveRecordingTagAssignments,
    updateRecordingTag,
} from "@/services/recording-tags";

const review: RecordingTag = {
    color: "blue",
    icon: "grid",
    id: "tag-review",
    name: "Review",
};

function jsonResponse(body: unknown, status = 200) {
    return new Response(JSON.stringify(body), {
        headers: { "Content-Type": "application/json" },
        status,
    });
}

afterEach(() => {
    vi.unstubAllGlobals();
});

describe("recording tag service client", () => {
    it("creates tags with a JSON POST and parses the response", async () => {
        const fetchMock = vi
            .fn()
            .mockResolvedValue(jsonResponse({ tag: { ...review } }));
        vi.stubGlobal("fetch", fetchMock);

        await expect(
            createRecordingTag({ color: "blue", icon: "grid", name: "Review" }),
        ).resolves.toEqual(review);
        expect(fetchMock).toHaveBeenCalledWith("/api/recording-tags", {
            body: JSON.stringify({
                color: "blue",
                icon: "grid",
                name: "Review",
            }),
            headers: { "Content-Type": "application/json" },
            method: "POST",
        });
    });

    it("updates tags by encoded id and keeps recording counts", async () => {
        const fetchMock = vi.fn().mockResolvedValue(
            jsonResponse({
                tag: { ...review, name: "Renamed", recordingCount: 4 },
            }),
        );
        vi.stubGlobal("fetch", fetchMock);

        await expect(
            updateRecordingTag("tag/1", {
                color: "blue",
                icon: "grid",
                name: "Renamed",
            }),
        ).resolves.toEqual({ ...review, name: "Renamed", recordingCount: 4 });
        expect(fetchMock.mock.calls[0]?.[0]).toBe(
            "/api/recording-tags/tag%2F1",
        );
        expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ method: "PATCH" });
    });

    it("deletes tags and surfaces API status codes and messages", async () => {
        const fetchMock = vi
            .fn()
            .mockResolvedValueOnce(jsonResponse({ deleted: true }))
            .mockResolvedValueOnce(
                jsonResponse({ error: "Tag not found" }, 404),
            );
        vi.stubGlobal("fetch", fetchMock);

        await expect(deleteRecordingTag("tag-review")).resolves.toBeUndefined();
        const failure = deleteRecordingTag("missing").catch(
            (error: unknown) => error,
        );
        const error = await failure;
        expect(error).toBeInstanceOf(RecordingTagRequestError);
        expect(error).toMatchObject({ message: "Tag not found", status: 404 });
    });

    it("treats network failures, non-JSON errors and malformed payloads as request errors", async () => {
        vi.stubGlobal(
            "fetch",
            vi
                .fn()
                .mockRejectedValueOnce(new TypeError("fetch failed"))
                .mockResolvedValueOnce(new Response("busy", { status: 503 }))
                .mockResolvedValueOnce(jsonResponse({ tag: { id: 1 } }))
                .mockResolvedValueOnce(jsonResponse({ tags: "nope" })),
        );

        await expect(deleteRecordingTag("a")).rejects.toMatchObject({
            status: 0,
        });
        await expect(deleteRecordingTag("a")).rejects.toMatchObject({
            message: "Request failed",
            status: 503,
        });
        await expect(
            createRecordingTag({ color: "blue", icon: "grid", name: "x" }),
        ).rejects.toMatchObject({ message: "Invalid tag response" });
        await expect(
            saveRecordingTagAssignments("recording-1", []),
        ).rejects.toMatchObject({ message: "Invalid tags response" });
    });

    it("saves assignments with a PUT and drops malformed tag rows", async () => {
        const fetchMock = vi.fn().mockResolvedValue(
            jsonResponse({
                tags: [review, { id: "bad", name: "x", color: "pink" }, null],
            }),
        );
        vi.stubGlobal("fetch", fetchMock);

        await expect(
            saveRecordingTagAssignments("recording 1", ["tag-review"]),
        ).resolves.toEqual([review]);
        expect(fetchMock).toHaveBeenCalledWith(
            "/api/recordings/recording%201/tags",
            expect.objectContaining({
                body: JSON.stringify({ tagIds: ["tag-review"] }),
                method: "PUT",
            }),
        );
    });
});

describe("recording tag catalog helpers", () => {
    const followUp: RecordingTag = {
        color: "orange",
        icon: "clock",
        id: "tag-follow-up",
        name: "Follow up",
        recordingCount: 1,
    };

    it("detects duplicate names after trimming and ignores the edited tag", () => {
        expect(isDuplicateRecordingTagName([review], "  Review ")).toBe(true);
        expect(isDuplicateRecordingTagName([review], "review")).toBe(false);
        expect(
            isDuplicateRecordingTagName([review], "Review", "tag-review"),
        ).toBe(false);
    });

    it("toggles tag ids while preserving assignment order", () => {
        expect(toggleRecordingTagId(["a", "b"], "c")).toEqual(["a", "b", "c"]);
        expect(toggleRecordingTagId(["a", "b", "c"], "b")).toEqual(["a", "c"]);
    });

    it("re-reads assigned tags from the catalog and drops deleted tags", () => {
        const renamed = { ...review, name: "Reviewed", recordingCount: 2 };
        expect(applyRecordingTagCatalog([review, followUp], [renamed])).toEqual(
            [
                {
                    color: "blue",
                    icon: "grid",
                    id: "tag-review",
                    name: "Reviewed",
                },
            ],
        );
    });

    it("adjusts recording counts for added and removed assignments", () => {
        expect(
            adjustRecordingTagCounts(
                [review, followUp],
                ["tag-follow-up"],
                ["tag-review"],
            ),
        ).toEqual([
            { ...review, recordingCount: 1 },
            { ...followUp, recordingCount: 0 },
        ]);
        expect(adjustRecordingTagCounts([review], ["x"], ["x"])).toEqual([
            review,
        ]);
    });
});
