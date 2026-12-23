import type { RecordingTag } from "@/lib/recording-tags";

type Queue = {
    pending: number;
    tail: Promise<void>;
    /** What the last finished change left on the recording. */
    tags: RecordingTag[] | null;
};

const queues = new Map<string, Queue>();

/**
 * Runs the tag changes of one recording one after the other. A change can still
 * be on its way when the user comes back to the recording and makes the next
 * one, so each starts from what the one before it left.
 *
 * `change` gets those tags, or null when it is the first, and returns the tags
 * it leaves, or null when it changed nothing.
 */
export function queueTagChange(
    recordingId: string,
    change: (current: RecordingTag[] | null) => Promise<RecordingTag[] | null>,
) {
    const queue: Queue = queues.get(recordingId) ?? {
        pending: 0,
        tags: null,
        tail: Promise.resolve(),
    };
    queues.set(recordingId, queue);
    queue.pending += 1;
    const run = queue.tail
        .then(async () => {
            queue.tags = (await change(queue.tags)) ?? queue.tags;
        })
        .finally(() => {
            queue.pending -= 1;
            if (queue.pending === 0) queues.delete(recordingId);
        });
    queue.tail = run.catch(() => {});
    return run;
}
