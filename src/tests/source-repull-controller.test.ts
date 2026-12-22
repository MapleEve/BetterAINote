import { describe, expect, it, vi } from "vitest";
import {
    createSourceRepullController,
    sourceRepullFailureMessageKey,
} from "@/features/source-report/source-repull-controller";

function jsonResponse(body: unknown, status = 200) {
    return new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
    });
}

function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((resolvePromise) => {
        resolve = resolvePromise;
    });
    return { promise, resolve };
}

function setup(recordingId: string | null = "rec-1") {
    const current = { recordingId };
    const deps = {
        fetchImpl: vi.fn<typeof fetch>(),
        getRecordingId: () => current.recordingId,
        onReport: vi.fn(),
        onStateChange: vi.fn(),
        onSuccess: vi.fn(),
        onFailure: vi.fn(),
    };
    const controller = createSourceRepullController(deps);
    return { controller, current, deps };
}

describe("source repull controller", () => {
    it("posts once for the recording and reports success", async () => {
        const { controller, deps } = setup();
        deps.fetchImpl.mockResolvedValue(
            jsonResponse({
                summaryMarkdown: "v2",
                repull: { state: "succeeded" },
            }),
        );

        await controller.run();

        expect(deps.fetchImpl).toHaveBeenCalledTimes(1);
        expect(deps.fetchImpl).toHaveBeenCalledWith(
            "/api/recordings/rec-1/source-report",
            { method: "POST", cache: "no-store" },
        );
        expect(deps.onReport).toHaveBeenCalledWith(
            expect.objectContaining({ summaryMarkdown: "v2" }),
        );
        expect(deps.onStateChange.mock.calls).toEqual([
            ["loading", null],
            ["success", null],
        ]);
        expect(deps.onSuccess).toHaveBeenCalledTimes(1);
        expect(deps.onFailure).not.toHaveBeenCalled();
    });

    it("joins a refresh-driven resume while its own request is in flight", async () => {
        const { controller, deps } = setup();
        const pending = deferred<Response>();
        deps.fetchImpl.mockReturnValue(pending.promise);

        const first = controller.run();
        const resumed = controller.resume({ state: "running" });
        const clicked = controller.run();

        expect(resumed).toBe(first);
        expect(clicked).toBe(first);
        pending.resolve(jsonResponse({ repull: { state: "succeeded" } }));
        await Promise.all([first, resumed, clicked]);

        expect(deps.fetchImpl).toHaveBeenCalledTimes(1);
        expect(deps.onSuccess).toHaveBeenCalledTimes(1);
    });

    it("starts a new request after the previous one settled", async () => {
        const { controller, deps } = setup();
        deps.fetchImpl.mockImplementation(async () =>
            jsonResponse({ repull: { state: "succeeded" } }),
        );

        await controller.run();
        await controller.run();

        expect(deps.fetchImpl).toHaveBeenCalledTimes(2);
        expect(deps.onSuccess).toHaveBeenCalledTimes(2);
    });

    it("surfaces the server failure reason", async () => {
        const { controller, deps } = setup();
        deps.fetchImpl.mockResolvedValue(
            jsonResponse(
                {
                    error: "Failed to repull source",
                    repull: {
                        state: "failed",
                        reason: "source-connection-unavailable",
                    },
                },
                409,
            ),
        );

        await controller.run();

        expect(deps.onStateChange).toHaveBeenLastCalledWith(
            "error",
            "source-connection-unavailable",
        );
        expect(deps.onFailure).toHaveBeenCalledWith(
            "source-connection-unavailable",
        );
        expect(deps.onReport).not.toHaveBeenCalled();
    });

    it("treats network errors and unreadable bodies as generic failures", async () => {
        const { controller, deps } = setup();
        deps.fetchImpl
            .mockRejectedValueOnce(new TypeError("network down"))
            .mockResolvedValueOnce(new Response("not json", { status: 502 }));

        await controller.run();
        await controller.run();

        expect(deps.onFailure.mock.calls).toEqual([[null], [null]]);
        expect(deps.onSuccess).not.toHaveBeenCalled();
    });

    it("ignores the response when the user switched to another recording", async () => {
        const { controller, current, deps } = setup();
        const pending = deferred<Response>();
        deps.fetchImpl.mockReturnValue(pending.promise);

        const run = controller.run();
        current.recordingId = "rec-2";
        pending.resolve(jsonResponse({ repull: { state: "succeeded" } }));
        await run;

        expect(deps.onReport).not.toHaveBeenCalled();
        expect(deps.onSuccess).not.toHaveBeenCalled();
        expect(deps.onStateChange.mock.calls).toEqual([["loading", null]]);
    });

    it("does not let an old recording's request block the new recording", async () => {
        const { controller, current, deps } = setup();
        const pending = deferred<Response>();
        deps.fetchImpl
            .mockReturnValueOnce(pending.promise)
            .mockResolvedValueOnce(
                jsonResponse({ repull: { state: "succeeded" } }),
            );

        const oldRun = controller.run();
        current.recordingId = "rec-2";
        await controller.run();
        pending.resolve(jsonResponse({ repull: { state: "succeeded" } }));
        await oldRun;

        expect(deps.fetchImpl).toHaveBeenNthCalledWith(
            2,
            "/api/recordings/rec-2/source-report",
            { method: "POST", cache: "no-store" },
        );
        expect(deps.onSuccess).toHaveBeenCalledTimes(1);
    });

    it("restores a persisted failure without posting", async () => {
        const { controller, deps } = setup();

        await controller.resume({
            state: "failed",
            reason: "source-recording-not-found",
        });
        await controller.resume(null);

        expect(deps.fetchImpl).not.toHaveBeenCalled();
        expect(deps.onStateChange.mock.calls).toEqual([
            ["error", "source-recording-not-found"],
        ]);
        expect(deps.onFailure).not.toHaveBeenCalled();
    });

    it("clears a shown failure once the server reports the recording idle again", async () => {
        const { controller, deps } = setup();

        await controller.resume({ state: "failed", reason: null });
        await controller.resume({ state: "idle" });

        expect(deps.onStateChange.mock.calls).toEqual([
            ["error", null],
            ["idle", null],
        ]);
    });

    it("does nothing without a recording", async () => {
        const { controller, deps } = setup(null);

        await controller.run();

        expect(deps.fetchImpl).not.toHaveBeenCalled();
        expect(deps.onStateChange).not.toHaveBeenCalled();
    });

    it("maps failure reasons to localized message keys", () => {
        expect(
            sourceRepullFailureMessageKey("source-connection-unavailable"),
        ).toBe("sourceReport.repullConnectionUnavailable");
        expect(
            sourceRepullFailureMessageKey("source-recording-not-found"),
        ).toBe("sourceReport.repullRecordingMissing");
        expect(sourceRepullFailureMessageKey("source-repull-unavailable")).toBe(
            "sourceReport.repullUnavailable",
        );
        expect(sourceRepullFailureMessageKey(null)).toBe(
            "sourceReport.repullFailed",
        );
    });
});
