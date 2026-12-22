import { summarizeSourceError } from "@/lib/data-sources/error-log";
import { upsertSyncWorkerStateForUsers } from "./worker-state";

// The worker counts as offline after at least 60s without a heartbeat, so a
// running sync can miss a few beats before it is reported.
export const SYNC_WORKER_HEARTBEAT_INTERVAL_MS = 15_000;

/**
 * Keeps `lastHeartbeatAt` fresh while `task` runs. The timer lives in the
 * process doing the work, so the heartbeat goes stale when that process dies.
 */
export async function withSyncWorkerHeartbeat<T>(
    userIds: string[],
    task: () => Promise<T>,
): Promise<T> {
    let beat = Promise.resolve();
    const intervalId = setInterval(() => {
        beat = beat
            .then(() =>
                upsertSyncWorkerStateForUsers(userIds, {
                    lastHeartbeatAt: new Date(),
                }),
            )
            .catch((error) => {
                console.error(
                    "[worker] heartbeat update failed:",
                    summarizeSourceError(error),
                );
            });
    }, SYNC_WORKER_HEARTBEAT_INTERVAL_MS);

    try {
        return await task();
    } finally {
        clearInterval(intervalId);
        await beat;
    }
}
