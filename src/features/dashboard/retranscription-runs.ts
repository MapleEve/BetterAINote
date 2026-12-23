import { useCallback, useEffect, useRef } from "react";

type Run = { requestedAt?: string | null; status?: string | null } | undefined;

/** Per run: whether the recording had a transcript when the run was first seen. */
export type EarlierTranscripts = Readonly<Record<string, boolean>>;

const runKey = (recordingId: string, job: Run) =>
    job?.requestedAt ? `${recordingId} ${job.requestedAt}` : null;

/**
 * Notes for every new run whether it replaces a transcript. Once a run is done
 * the recording has one either way, so it has to be noted before.
 */
export function noteEarlierTranscripts<Job extends NonNullable<Run>>(
    known: EarlierTranscripts,
    jobs: ReadonlyMap<string, Job>,
    isActive: (job: Job) => boolean,
    hasTranscript: (recordingId: string) => boolean,
): EarlierTranscripts {
    let next = known;
    for (const [recordingId, job] of jobs) {
        const key = runKey(recordingId, job);
        if (!key || key in next || !isActive(job)) continue;
        next = { ...next, [key]: hasTranscript(recordingId) };
    }
    return next;
}

/**
 * Whether the run replaces a transcript. `unnoted` answers when that was never
 * noted: a finished run is then not known, for example after the page was
 * opened again.
 */
export function replacedTranscript(
    known: EarlierTranscripts,
    recordingId: string,
    job: Run,
    unnoted = false,
) {
    const key = runKey(recordingId, job);
    return (key === null ? undefined : known[key]) ?? unnoted;
}

/** Tells of a running or finished run whether it replaces a transcript. */
export function useReplacedTranscript<Job extends NonNullable<Run>>(
    jobs: ReadonlyMap<string, Job>,
    transcripts: ReadonlyMap<string, { hasTranscript?: boolean }>,
    isActive: (job: Job) => boolean,
) {
    // Not state: nothing has to be drawn when a run starts. Setting state here
    // would also loop, because `jobs` is a new object in every render while an
    // update to it is waiting.
    const knownRef = useRef<EarlierTranscripts>({});
    useEffect(() => {
        knownRef.current = noteEarlierTranscripts(
            knownRef.current,
            jobs,
            isActive,
            (id) => Boolean(transcripts.get(id)?.hasTranscript),
        );
    }, [isActive, jobs, transcripts]);
    return useCallback(
        (recordingId: string, job: Run, unnoted?: boolean) =>
            replacedTranscript(knownRef.current, recordingId, job, unnoted),
        [],
    );
}
