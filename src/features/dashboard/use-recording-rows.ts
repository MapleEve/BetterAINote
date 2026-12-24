"use client";

import { useCallback, useRef, useState } from "react";
import {
    applyRecordingTagAssignmentToFacets,
    applyRecordingTagCatalogToFacets,
    type RecordingListFacets,
} from "@/features/dashboard/recording-list-controller";
import {
    buildPagedRecordingMaps,
    type QueriedRecording,
} from "@/features/dashboard/recording-list-view";
import {
    areTranscriptionsEqual,
    hasTranscriptContent,
    mergeTranscriptionData,
    reconcileTranscriptionMaps,
    type TranscriptionData,
    type TranscriptionJobData,
    type TranscriptionPollTranscriptData,
} from "@/features/dashboard/transcript-data";
import {
    applyRecordingTagCatalog,
    type RecordingTag,
} from "@/lib/recording-tags";
import {
    arePublicTranscriptionJobsEqual,
    type PublicTranscriptionJob,
} from "@/lib/transcription/job-state";
import type { Recording } from "@/types/recording";

/**
 * The rows of the list page with their transcripts, jobs and facet counts. All
 * that writes them is here, the reads of the server and the changes the page
 * makes before the next one.
 */
export function useRecordingRows({
    recordings,
    transcriptions,
    transcriptionJobs,
    tagsNarrowList,
    reload,
    reloadQuietly,
}: {
    recordings: Recording[];
    transcriptions: Map<string, TranscriptionData>;
    transcriptionJobs: Map<string, TranscriptionJobData>;
    /** Whether a tag assignment can move a recording off the list. */
    tagsNarrowList: boolean;
    reload: () => void;
    reloadQuietly: () => void;
}) {
    const [liveRecordings, setLiveRecordings] = useState(recordings);
    const [liveTranscriptions, setLiveTranscriptions] = useState(
        () => new Map(transcriptions),
    );
    const [liveJobs, setLiveJobs] = useState(transcriptionJobs);
    const [facets, setFacets] = useState<RecordingListFacets | null>(null);
    const liveRecordingsRef = useRef(liveRecordings);
    liveRecordingsRef.current = liveRecordings;

    const applyRecordingTags = useCallback(
        (recordingId: string, tags: RecordingTag[]) => {
            const previousTags =
                liveRecordingsRef.current.find(
                    (item) => item.id === recordingId,
                )?.tags ?? [];
            liveRecordingsRef.current = liveRecordingsRef.current.map((item) =>
                item.id === recordingId ? { ...item, tags } : item,
            );
            setLiveRecordings((items) =>
                items.map((item) =>
                    item.id === recordingId ? { ...item, tags } : item,
                ),
            );
            const membershipChanged =
                previousTags.length !== tags.length ||
                previousTags.some(
                    (tag) => !tags.some((next) => next.id === tag.id),
                );
            if (!membershipChanged) return;
            if (tagsNarrowList) {
                reload();
                return;
            }
            setFacets((current) =>
                applyRecordingTagAssignmentToFacets(
                    current,
                    previousTags,
                    tags,
                ),
            );
            reloadQuietly();
        },
        [reload, reloadQuietly, tagsNarrowList],
    );

    /** Carries a changed catalog into the rows and their counts. */
    const applyTagCatalog = useCallback(
        (catalog: RecordingTag[], removedTag: boolean) => {
            setLiveRecordings((items) =>
                items.map((item) =>
                    item.tags.length === 0
                        ? item
                        : {
                              ...item,
                              tags: applyRecordingTagCatalog(
                                  item.tags,
                                  catalog,
                              ),
                          },
                ),
            );
            if (removedTag) {
                reload();
                return;
            }
            setFacets((current) =>
                applyRecordingTagCatalogToFacets(current, catalog),
            );
        },
        [reload],
    );

    const retitleRecording = useCallback(
        (recordingId: string, filename: string) => {
            setLiveRecordings((items) =>
                items.map((item) =>
                    item.id === recordingId ? { ...item, filename } : item,
                ),
            );
        },
        [],
    );

    /** New page props replace the rows; a kept transcript stays. */
    const syncRecordings = useCallback((next: Recording[]) => {
        setLiveRecordings(next);
    }, []);
    const syncTranscriptions = useCallback(
        (next: Map<string, TranscriptionData>) => {
            setLiveTranscriptions((current) =>
                reconcileTranscriptionMaps(current, next),
            );
        },
        [],
    );
    const syncJobs = useCallback((next: Map<string, TranscriptionJobData>) => {
        setLiveJobs(next);
    }, []);

    /** The rows of a list answer, with what came with them. */
    const showRows = useCallback((next: QueriedRecording[]) => {
        const {
            transcriptions: nextTranscriptions,
            transcriptionJobs: nextJobs,
        } = buildPagedRecordingMaps(next);
        setLiveRecordings(next);
        setLiveTranscriptions((current) =>
            reconcileTranscriptionMaps(current, nextTranscriptions),
        );
        setLiveJobs(nextJobs);
    }, []);

    /** Takes over what a run or a status answer says about a transcript. */
    const mergeTranscript = useCallback(
        (recordingId: string, incoming: TranscriptionData) => {
            setLiveTranscriptions((previous) => {
                const current = previous.get(recordingId);
                const merged = mergeTranscriptionData(current, incoming);
                if (areTranscriptionsEqual(current, merged)) {
                    return previous;
                }
                const next = new Map(previous);
                next.set(recordingId, merged);
                return next;
            });
        },
        [],
    );

    /** The full transcript as read for one recording, or that it has none. */
    const recordReadTranscript = useCallback(
        (
            recordingId: string,
            transcription: TranscriptionPollTranscriptData | null | undefined,
        ) => {
            if (!transcription) {
                setLiveTranscriptions((previous) => {
                    const current = previous.get(recordingId);
                    if (hasTranscriptContent(current)) {
                        return previous;
                    }
                    const next = new Map(previous);
                    next.set(recordingId, {
                        ...current,
                        hasTranscript: false,
                        text: null,
                        segments: null,
                    });
                    return next;
                });
                return;
            }

            setLiveTranscriptions((previous) => {
                const current = previous.get(recordingId);
                const merged = mergeTranscriptionData(current, {
                    hasTranscript:
                        hasTranscriptContent({
                            text: transcription.text,
                            segments: transcription.segments,
                        }) || Boolean(current?.hasTranscript),
                    text: transcription.text ?? null,
                    language: transcription.detectedLanguage ?? null,
                    speakerMap: transcription.speakerMap ?? null,
                    segments: transcription.segments ?? null,
                });
                if (areTranscriptionsEqual(current, merged)) {
                    return previous;
                }
                const next = new Map(previous);
                next.set(recordingId, merged);
                return next;
            });
        },
        [],
    );

    const renameSpeakers = useCallback(
        (recordingId: string, speakerMap: Record<string, string>) => {
            // Keyed by the saved recording, which may no longer be selected.
            setLiveTranscriptions((previous) => {
                const current = previous.get(recordingId);
                if (!current) {
                    return previous;
                }
                const next = new Map(previous);
                next.set(recordingId, {
                    ...current,
                    speakerMap,
                    segments: current.segments?.map((segment) => ({
                        ...segment,
                        displaySpeaker:
                            speakerMap[segment.speakerLabel ?? ""]?.trim() ||
                            segment.speakerLabel,
                    })),
                });
                return next;
            });
        },
        [],
    );

    /** The latest job of a recording; `null` when it is known to have none. */
    const setJob = useCallback(
        (recordingId: string, job: TranscriptionJobData | null) => {
            setLiveJobs((previous) => {
                const current = previous.get(recordingId);
                if (!job) {
                    if (!current) return previous;
                    const next = new Map(previous);
                    next.delete(recordingId);
                    return next;
                }
                if (
                    arePublicTranscriptionJobsEqual(
                        current as PublicTranscriptionJob | undefined,
                        job as PublicTranscriptionJob,
                    )
                ) {
                    return previous;
                }
                const next = new Map(previous);
                next.set(recordingId, job);
                return next;
            });
        },
        [],
    );

    const dropRow = useCallback((deletedId: string) => {
        setLiveRecordings((items) =>
            items.filter((item) => item.id !== deletedId),
        );
        setLiveTranscriptions((items) => {
            const next = new Map(items);
            next.delete(deletedId);
            return next;
        });
        setLiveJobs((items) => {
            const next = new Map(items);
            next.delete(deletedId);
            return next;
        });
    }, []);

    return {
        liveRecordings,
        liveTranscriptions,
        liveJobs,
        facets,
        /** New counts from the server. */
        showFacets: setFacets,
        syncRecordings,
        syncTranscriptions,
        syncJobs,
        showRows,
        mergeTranscript,
        recordReadTranscript,
        renameSpeakers,
        setJob,
        applyRecordingTags,
        applyTagCatalog,
        retitleRecording,
        dropRow,
    };
}
