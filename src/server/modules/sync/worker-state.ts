import { desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { syncWorkerState } from "@/db/schema/core";
import { env } from "@/lib/env";

export interface PersistedSyncWorkerSummary {
    newRecordings: number;
    updatedRecordings: number;
    removedRecordings: number;
    errorCount: number;
}

interface SyncWorkerStatePatch {
    lastHeartbeatAt?: Date | null;
    lastStartedAt?: Date | null;
    lastFinishedAt?: Date | null;
    nextRunAt?: Date | null;
    manualTriggerRequestedAt?: Date | null;
    isRunning?: boolean;
    lastError?: string | null;
    lastSummary?: PersistedSyncWorkerSummary | null;
}

interface PersistedRunningState {
    isRunning?: boolean | null;
    lastHeartbeatAt?: Date | null;
    lastStartedAt?: Date | null;
    lastFinishedAt?: Date | null;
}

const SYNC_WORKER_HEARTBEAT_MAX_AGE_MS = Math.max(
    env.SYNC_WORKER_TICK_MS * 2,
    60000,
);

export function isPersistedSyncWorkerRunning(
    state: PersistedRunningState | null | undefined,
    now = new Date(),
) {
    if (!state?.isRunning) {
        return false;
    }

    if (
        !state.lastHeartbeatAt ||
        now.getTime() - state.lastHeartbeatAt.getTime() >
            SYNC_WORKER_HEARTBEAT_MAX_AGE_MS
    ) {
        return false;
    }

    if (
        state.lastStartedAt &&
        state.lastFinishedAt &&
        state.lastFinishedAt.getTime() >= state.lastStartedAt.getTime()
    ) {
        return false;
    }

    return true;
}

function serializeLastSummary(
    summary: PersistedSyncWorkerSummary | null | undefined,
): ReturnType<typeof sql> | null | undefined {
    if (summary === undefined) {
        return undefined;
    }

    if (summary === null) {
        return null;
    }

    return sql`${sql.param(summary, syncWorkerState.lastSummary)}`;
}

function buildInsertValues(
    userId: string,
    patch: SyncWorkerStatePatch,
): typeof syncWorkerState.$inferInsert {
    return {
        userId,
        lastHeartbeatAt: patch.lastHeartbeatAt ?? null,
        lastStartedAt: patch.lastStartedAt ?? null,
        lastFinishedAt: patch.lastFinishedAt ?? null,
        nextRunAt: patch.nextRunAt ?? null,
        manualTriggerRequestedAt: patch.manualTriggerRequestedAt ?? null,
        isRunning: patch.isRunning ?? false,
        lastError: patch.lastError ?? null,
        lastSummary: (serializeLastSummary(patch.lastSummary ?? null) ??
            null) as (typeof syncWorkerState.$inferInsert)["lastSummary"],
        updatedAt: new Date(),
    };
}

function buildUpdateValues(patch: SyncWorkerStatePatch) {
    const values: Record<string, unknown> = {
        updatedAt: new Date(),
    };

    if (patch.lastHeartbeatAt !== undefined) {
        values.lastHeartbeatAt = patch.lastHeartbeatAt;
    }
    if (patch.lastStartedAt !== undefined) {
        values.lastStartedAt = patch.lastStartedAt;
    }
    if (patch.lastFinishedAt !== undefined) {
        values.lastFinishedAt = patch.lastFinishedAt;
    }
    if (patch.nextRunAt !== undefined) {
        values.nextRunAt = patch.nextRunAt;
    }
    if (patch.manualTriggerRequestedAt !== undefined) {
        values.manualTriggerRequestedAt = patch.manualTriggerRequestedAt;
    }
    if (patch.isRunning !== undefined) {
        values.isRunning = patch.isRunning;
    }
    if (patch.lastError !== undefined) {
        values.lastError = patch.lastError;
    }
    if (patch.lastSummary !== undefined) {
        values.lastSummary = serializeLastSummary(patch.lastSummary);
    }

    return values;
}

export async function upsertSyncWorkerStateForUsers(
    userIds: string[],
    patch: SyncWorkerStatePatch,
): Promise<void> {
    if (userIds.length === 0) {
        return;
    }

    await Promise.all(
        [...new Set(userIds)].map((userId) =>
            db
                .insert(syncWorkerState)
                .values(buildInsertValues(userId, patch))
                .onConflictDoUpdate({
                    target: syncWorkerState.userId,
                    set: buildUpdateValues(patch),
                }),
        ),
    );
}

export async function getSyncWorkerStateForUser(userId: string) {
    const [state] = await db
        .select()
        .from(syncWorkerState)
        .where(eq(syncWorkerState.userId, userId))
        .limit(1);

    return state ?? null;
}

/**
 * Whether a worker has reported in recently. The worker only writes heartbeats
 * for users with a syncable source but runs index jobs for everyone, so the
 * latest heartbeat of any user counts.
 */
export async function hasLiveSyncWorker(now = new Date()) {
    const [state] = await db
        .select({ lastHeartbeatAt: syncWorkerState.lastHeartbeatAt })
        .from(syncWorkerState)
        .orderBy(desc(syncWorkerState.lastHeartbeatAt))
        .limit(1);

    return Boolean(
        state?.lastHeartbeatAt &&
            now.getTime() - state.lastHeartbeatAt.getTime() <=
                SYNC_WORKER_HEARTBEAT_MAX_AGE_MS,
    );
}

export async function requestManualSyncForUser(userId: string): Promise<void> {
    await upsertSyncWorkerStateForUsers([userId], {
        manualTriggerRequestedAt: new Date(),
    });
}
