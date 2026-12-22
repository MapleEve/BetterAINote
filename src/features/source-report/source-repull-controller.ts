export type SourceRepullUiState = "idle" | "loading" | "success" | "error";

export interface SourceRepullSnapshot {
    state: "idle" | "running" | "succeeded" | "failed";
    reason?: string | null;
}

export type SourceRepullFailureMessageKey =
    | "sourceReport.repullConnectionUnavailable"
    | "sourceReport.repullRecordingMissing"
    | "sourceReport.repullUnavailable"
    | "sourceReport.repullFailed";

export function sourceRepullFailureMessageKey(
    reason: string | null | undefined,
): SourceRepullFailureMessageKey {
    switch (reason) {
        case "source-connection-unavailable":
            return "sourceReport.repullConnectionUnavailable";
        case "source-recording-not-found":
            return "sourceReport.repullRecordingMissing";
        case "source-repull-unavailable":
            return "sourceReport.repullUnavailable";
        default:
            return "sourceReport.repullFailed";
    }
}

export interface SourceRepullControllerDeps<TReport> {
    fetchImpl: typeof fetch;
    getRecordingId: () => string | null;
    onReport: (report: TReport) => void;
    onStateChange: (state: SourceRepullUiState, reason: string | null) => void;
    onSuccess: () => void;
    onFailure: (reason: string | null) => void;
}

/**
 * Drives the recording-scoped "re-pull source" action. The server joins
 * duplicate requests for the same recording, so resuming a run that is still
 * in flight after a reload is just another POST. Within one controller a
 * second call for the same recording joins the request it already owns, so
 * a report refresh during a repull never produces a second toast.
 */
export function createSourceRepullController<TReport>(
    deps: SourceRepullControllerDeps<TReport>,
) {
    let inFlight: { recordingId: string; promise: Promise<void> } | null = null;
    let uiState: SourceRepullUiState = "idle";
    const setUiState = (state: SourceRepullUiState, reason: string | null) => {
        uiState = state;
        deps.onStateChange(state, reason);
    };

    const execute = async (targetRecordingId: string) => {
        const isCurrent = () => deps.getRecordingId() === targetRecordingId;
        const fail = (reason: string | null) => {
            setUiState("error", reason);
            deps.onFailure(reason);
        };

        try {
            const response = await deps.fetchImpl(
                `/api/recordings/${targetRecordingId}/source-report`,
                { method: "POST", cache: "no-store" },
            );
            const payload = await response.json().catch(() => null);
            if (!isCurrent()) {
                return;
            }

            if (!response.ok || !payload) {
                fail(payload?.repull?.reason ?? null);
                return;
            }

            deps.onReport(payload as TReport);
            setUiState("success", null);
            deps.onSuccess();
        } catch {
            if (isCurrent()) {
                fail(null);
            }
        }
    };

    const run = () => {
        const targetRecordingId = deps.getRecordingId();
        if (!targetRecordingId) {
            return Promise.resolve();
        }

        if (inFlight?.recordingId === targetRecordingId) {
            return inFlight.promise;
        }

        setUiState("loading", null);
        const entry = {
            recordingId: targetRecordingId,
            promise: Promise.resolve().then(() => execute(targetRecordingId)),
        };
        inFlight = entry;
        void entry.promise.finally(() => {
            if (inFlight === entry) {
                inFlight = null;
            }
        });
        return entry.promise;
    };

    const resume = (snapshot: SourceRepullSnapshot | null | undefined) => {
        if (snapshot?.state === "running") {
            return run();
        }

        if (snapshot?.state === "failed") {
            setUiState("error", snapshot.reason ?? null);
        } else if (snapshot && uiState === "error" && !inFlight) {
            // The server no longer reports the failure (for example a later
            // sync refreshed the source), so a report refresh clears it too.
            setUiState("idle", null);
        }
        return Promise.resolve();
    };

    return { run, resume };
}
