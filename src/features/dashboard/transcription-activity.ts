/**
 * The notices cover every recording, the list only its current page. This puts
 * the two together: the last answer about all recordings, and the runs of the
 * list, which hears of a start or an end at once. `requestedAt` tells the runs
 * of one recording apart.
 */
import {
    arePublicTranscriptionJobsEqual,
    isActiveTranscriptionJob,
    type PublicTranscriptionJob,
    type TranscriptionActivityEntry,
} from "@/lib/transcription/job-state";

type Entries = ReadonlyMap<string, TranscriptionActivityEntry>;
type Jobs = ReadonlyMap<string, PublicTranscriptionJob>;
type ListedRecordings = readonly { id: string; filename: string }[];

function isLaterRun(
    job: PublicTranscriptionJob,
    other: PublicTranscriptionJob,
) {
    return Boolean(
        job.requestedAt &&
            other.requestedAt &&
            job.requestedAt > other.requestedAt,
    );
}

export function activityRunKey(
    recordingId: string,
    job: PublicTranscriptionJob,
) {
    return `${recordingId}@${job.requestedAt ?? ""}`;
}

/** Whether two answers say the same about every recording. */
export function areActivityEntriesEqual(left: Entries, right: Entries) {
    if (left.size !== right.size) return false;
    return [...right].every(([recordingId, entry]) => {
        const other = left.get(recordingId);
        return (
            other !== undefined &&
            other.title === entry.title &&
            other.canRetranscribe === entry.canRetranscribe &&
            arePublicTranscriptionJobsEqual(other.job, entry.job)
        );
    });
}

/** What the notices are built from, newest run first. */
export function mergeActivityJobs({
    entries,
    liveJobs,
    liveRecordings,
    resolvedRecordingIds,
}: {
    entries: Entries;
    liveJobs: Jobs;
    liveRecordings: ListedRecordings;
    /** Runs this page saw finishing. */
    resolvedRecordingIds: ReadonlySet<string>;
}) {
    const jobs = new Map<string, PublicTranscriptionJob>();
    const recordingNameById = new Map<string, string>();
    const resolved = new Set(resolvedRecordingIds);
    for (const [recordingId, entry] of entries) {
        jobs.set(recordingId, entry.job);
        recordingNameById.set(recordingId, entry.title);
        // Only asked for since the page was opened.
        if (entry.job.status === "succeeded") resolved.add(recordingId);
    }
    for (const [recordingId, job] of liveJobs) {
        const answered = jobs.get(recordingId);
        // Within one run the list wins, so both always name the same state.
        if (!answered || !isLaterRun(answered, job)) {
            jobs.set(recordingId, job);
        }
    }
    for (const recording of liveRecordings) {
        recordingNameById.set(recording.id, recording.filename);
    }

    return {
        jobs: new Map(
            [...jobs].sort(([, left], [, right]) =>
                (right.requestedAt ?? "").localeCompare(left.requestedAt ?? ""),
            ),
        ),
        recordingNameById,
        resolvedRecordingIds: resolved,
    };
}

/**
 * Names what the list knows and the last answer does not, so that a change is a
 * reason to ask again instead of waiting for the next tick.
 */
export function activityRefreshKey({
    completedSince,
    entries,
    liveJobs,
    liveRecordings,
}: {
    completedSince: string;
    entries: Entries;
    liveJobs: Jobs;
    liveRecordings: ListedRecordings;
}) {
    const keys: string[] = [];
    for (const [recordingId, job] of liveJobs) {
        const answered = entries.get(recordingId)?.job;
        const listIsAhead = answered
            ? isLaterRun(job, answered) ||
              (!isLaterRun(answered, job) &&
                  isActiveTranscriptionJob(answered) &&
                  !isActiveTranscriptionJob(job))
            : isActiveTranscriptionJob(job) ||
              job.status === "failed" ||
              (job.completedAt ?? "") >= completedSince;
        if (listIsAhead) {
            keys.push(`${activityRunKey(recordingId, job)}:${job.status}`);
        }
    }
    for (const recording of liveRecordings) {
        const entry = entries.get(recording.id);
        if (entry && entry.title !== recording.filename) {
            keys.push(`${recording.id}:${recording.filename}`);
        }
    }
    return keys.sort().join("\n");
}

/**
 * Runs of listed recordings that the list has never shown, for example one the
 * background worker started. The list has to reload, or it would contradict the
 * notices. The caller limits how often it asks for one run.
 */
export function findRunsTheListMissed({
    entries,
    liveJobs,
    liveRecordings,
    shownRuns,
}: {
    entries: Entries;
    liveJobs: Jobs;
    liveRecordings: ListedRecordings;
    shownRuns: ReadonlySet<string>;
}) {
    return liveRecordings.flatMap(({ id }) => {
        const answered = entries.get(id)?.job;
        if (!answered) return [];
        const run = activityRunKey(id, answered);
        if (shownRuns.has(run)) return [];
        const listed = liveJobs.get(id);
        // A running job of the list is followed by its own status poll.
        return !listed ||
            (!isActiveTranscriptionJob(listed) && isLaterRun(answered, listed))
            ? [run]
            : [];
    });
}
