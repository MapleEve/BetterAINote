import type { ActivityItem } from "@/features/dashboard/components/activity-items";
import type { PublicTranscriptionJob } from "@/lib/transcription/job-state";

export const ACTIVITY_DISMISSALS_STORAGE_KEY =
    "dashboard-dismissed-activity-items";
export const MAX_PERSISTED_ACTIVITY_DISMISSALS = 200;

export type ActivityDismissalMap = ReadonlyMap<string, string | undefined>;

function formatFingerprintTime(
    value: Date | string | null | undefined,
): string | undefined {
    if (value instanceof Date) {
        return Number.isNaN(value.getTime()) ? undefined : value.toISOString();
    }
    if (typeof value !== "string") return undefined;
    const trimmed = value.trim();
    if (!trimmed) return undefined;
    const parsed = Date.parse(trimmed);
    return Number.isNaN(parsed) ? trimmed : new Date(parsed).toISOString();
}

/**
 * Computes a language-independent fingerprint for a specific occurrence of an
 * activity notice, so the same occurrence stays dismissed across restarts while
 * a newer run or sync round notifies again.
 */
export function activityDismissalFingerprint(
    item: ActivityItem,
    jobs: ReadonlyMap<string, PublicTranscriptionJob>,
): string | undefined {
    if (item.recordingId) {
        const job = jobs.get(item.recordingId);
        return (
            job?.requestedAt ??
            formatFingerprintTime(job?.completedAt) ??
            formatFingerprintTime(item.occurredAt)
        );
    }

    const occurredAt = formatFingerprintTime(item.occurredAt);
    if (item.id.startsWith("source-sync-failed-")) {
        const action = item.action ?? "";
        return occurredAt ? `${occurredAt}|${action}` : action || undefined;
    }

    return occurredAt;
}

export function trimActivityDismissals(
    entries: ActivityDismissalMap,
    maxEntries = MAX_PERSISTED_ACTIVITY_DISMISSALS,
): Map<string, string | undefined> {
    if (maxEntries <= 0) return new Map();
    const list = [...entries.entries()];
    const sliced =
        list.length > maxEntries ? list.slice(list.length - maxEntries) : list;
    return new Map(sliced);
}

export function recordActivityDismissal(
    current: ActivityDismissalMap,
    id: string,
    fingerprint: string | undefined,
    maxEntries = MAX_PERSISTED_ACTIVITY_DISMISSALS,
): Map<string, string | undefined> {
    const next = new Map(current);
    // Re-insert so the most recently dismissed notice stays at the tail.
    next.delete(id);
    next.set(id, fingerprint);
    return trimActivityDismissals(next, maxEntries);
}

export function mergeActivityDismissals(
    persisted: ActivityDismissalMap,
    current: ActivityDismissalMap,
    maxEntries = MAX_PERSISTED_ACTIVITY_DISMISSALS,
): Map<string, string | undefined> {
    const merged = new Map(persisted);
    for (const [id, fingerprint] of current) {
        merged.delete(id);
        merged.set(id, fingerprint);
    }
    return trimActivityDismissals(merged, maxEntries);
}

export function parsePersistedActivityDismissals(
    stored: string | null,
    maxEntries = MAX_PERSISTED_ACTIVITY_DISMISSALS,
): Map<string, string | undefined> {
    if (!stored) return new Map();
    try {
        const parsed: unknown = JSON.parse(stored);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
            return new Map();
        }
        const entries = new Map<string, string | undefined>();
        for (const [key, value] of Object.entries(parsed)) {
            if (!key.trim()) continue;
            if (typeof value === "string") {
                entries.set(key, value);
            } else if (value === null) {
                entries.set(key, undefined);
            }
        }
        return trimActivityDismissals(entries, maxEntries);
    } catch {
        return new Map();
    }
}

export function serializePersistedActivityDismissals(
    entries: ActivityDismissalMap,
    maxEntries = MAX_PERSISTED_ACTIVITY_DISMISSALS,
): string {
    const trimmed = trimActivityDismissals(entries, maxEntries);
    const record: Record<string, string | null> = Object.create(null);
    for (const [id, fingerprint] of trimmed) {
        record[id] = fingerprint ?? null;
    }
    return JSON.stringify(record);
}

function getBrowserLocalStorage(): Storage | null {
    if (typeof window === "undefined") return null;
    try {
        return window.localStorage ?? null;
    } catch {
        return null;
    }
}

export function readPersistedActivityDismissals(): Map<
    string,
    string | undefined
> {
    const storage = getBrowserLocalStorage();
    if (!storage) return new Map();
    try {
        return parsePersistedActivityDismissals(
            storage.getItem(ACTIVITY_DISMISSALS_STORAGE_KEY),
        );
    } catch {
        return new Map();
    }
}

export function writePersistedActivityDismissals(
    entries: ActivityDismissalMap,
): void {
    const storage = getBrowserLocalStorage();
    if (!storage) return;
    try {
        if (entries.size === 0) {
            storage.removeItem(ACTIVITY_DISMISSALS_STORAGE_KEY);
            return;
        }
        storage.setItem(
            ACTIVITY_DISMISSALS_STORAGE_KEY,
            serializePersistedActivityDismissals(entries),
        );
    } catch {
        // Ignore storage quota or privacy-mode errors.
    }
}
