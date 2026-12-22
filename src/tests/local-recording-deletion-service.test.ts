import { afterEach, describe, expect, it, vi } from "vitest";
import { translate } from "@/lib/i18n";
import { deleteLocalRecording } from "@/services/recordings";

function respond(status: number, body: string) {
    const fetchMock = vi.fn(async () => new Response(body, { status }));
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
}

describe("deleteLocalRecording", () => {
    afterEach(() => vi.unstubAllGlobals());

    it("sends one delete request and treats an already deleted recording as done", async () => {
        const fetchMock = respond(200, '{"success":true}');
        await expect(deleteLocalRecording("a/b")).resolves.toBeNull();
        expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
            "/api/recordings/a%2Fb",
            { method: "DELETE" },
        );

        respond(404, '{"code":"not-found"}');
        await expect(deleteLocalRecording("a")).resolves.toBeNull();
    });

    it.each([
        [409, "source-owns-original"],
        [409, "storage-path-rejected"],
        [503, "storage-unavailable"],
        [409, "recording-changed"],
        [503, "cleanup-pending"],
    ])("reports %i %s with a translated message", async (status, code) => {
        respond(status, JSON.stringify({ error: "internal", code }));
        const failure = await deleteLocalRecording("a");
        expect(failure).toBe(code);
        for (const language of ["zh-CN", "en"] as const) {
            const key = `recordingDetail.delete.errors.${failure}`;
            expect(translate(language, key)).not.toBe(key);
        }
    });

    it("falls back to a generic failure", async () => {
        respond(500, "<html>");
        await expect(deleteLocalRecording("a")).resolves.toBe("failed");
        respond(401, '{"code":"something-new"}');
        await expect(deleteLocalRecording("a")).resolves.toBe("failed");
        vi.stubGlobal(
            "fetch",
            vi.fn(async () => {
                throw new TypeError("offline");
            }),
        );
        await expect(deleteLocalRecording("a")).resolves.toBe("failed");
    });
});
