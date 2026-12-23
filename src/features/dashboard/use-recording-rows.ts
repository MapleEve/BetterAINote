"use client";

import { useCallback, useRef, useState } from "react";
import {
    applyRecordingTagAssignmentToFacets,
    applyRecordingTagCatalogToFacets,
    type RecordingListFacets,
} from "@/features/dashboard/recording-list-controller";
import type {
    TranscriptionData,
    TranscriptionJobData,
} from "@/features/dashboard/transcript-data";
import {
    applyRecordingTagCatalog,
    type RecordingTag,
} from "@/lib/recording-tags";
import type { Recording } from "@/types/recording";

/**
 * The rows of the list page with their transcripts, jobs and facet counts, and
 * the changes the page makes to them before the server is read again.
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
        setLiveRecordings,
        liveTranscriptions,
        setLiveTranscriptions,
        liveJobs,
        setLiveJobs,
        facets,
        setFacets,
        applyRecordingTags,
        applyTagCatalog,
        retitleRecording,
        dropRow,
    };
}
