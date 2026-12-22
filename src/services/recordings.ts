export type LocalDeletionFailure =
    | "source-owns-original"
    | "storage-path-rejected"
    | "storage-unavailable"
    | "recording-changed"
    | "cleanup-pending"
    | "failed";

const LOCAL_DELETION_FAILURES = new Set<string>([
    "source-owns-original",
    "storage-path-rejected",
    "storage-unavailable",
    "recording-changed",
    "cleanup-pending",
]);

/** Deletes a recording's local copy; resolves with the reason if it failed. */
export async function deleteLocalRecording(
    recordingId: string,
): Promise<LocalDeletionFailure | null> {
    let response: Response;
    try {
        response = await fetch(
            `/api/recordings/${encodeURIComponent(recordingId)}`,
            { method: "DELETE" },
        );
    } catch {
        return "failed";
    }

    const data = (await response.json().catch(() => null)) as {
        code?: unknown;
    } | null;
    // Already deleted elsewhere, for example in another tab.
    if (response.ok || data?.code === "not-found") return null;
    return typeof data?.code === "string" &&
        LOCAL_DELETION_FAILURES.has(data.code)
        ? (data.code as LocalDeletionFailure)
        : "failed";
}
