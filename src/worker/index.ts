import { syncWorker } from "@/server/modules/sync/worker";
import { stopTranscriptionJobs } from "@/server/modules/transcription/jobs";

// Kept below the 10 seconds that both Docker and the desktop client allow.
const SHUTDOWN_TIMEOUT_MS = 8_000;

async function main() {
    console.info("[worker] starting BetterAINote sync worker");
    syncWorker.start();

    const shutdown = (signal: NodeJS.Signals) => {
        console.info(`[worker] received ${signal}, shutting down`);
        // Abort in-flight provider calls so their jobs record an uncertain
        // outcome instead of being resubmitted by the next worker, and let the
        // sync in progress finish writing.
        void Promise.allSettled([
            stopTranscriptionJobs(SHUTDOWN_TIMEOUT_MS),
            syncWorker.drain(SHUTDOWN_TIMEOUT_MS),
        ]).finally(() => process.exit(0));
    };

    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);

    await new Promise(() => {});
}

main().catch((error) => {
    console.error("[worker] fatal error:", error);
    process.exit(1);
});
