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

/** False when it is not known, for example after the page was opened again. */
export function replacedTranscript(
    known: EarlierTranscripts,
    recordingId: string,
    job: Run,
) {
    const key = runKey(recordingId, job);
    return key !== null && known[key] === true;
}
