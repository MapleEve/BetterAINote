import type { BadgeTone } from "@/components/ui/badge";
import type {
    RecordingListGroup,
    RecordingListTagOption,
} from "@/features/dashboard/components/recording-list";
import type { RecordingListEmptyKind } from "@/features/dashboard/components/recording-list-state";
import {
    type DashboardListMode,
    type DashboardTagFilter,
    tagFilterValue,
    tagIdFromFilter,
} from "@/features/dashboard/filter-state";
import {
    getRecordingTimelineFilter,
    type RecordingListFacets,
    type RecordingListTimelineFilter,
} from "@/features/dashboard/recording-list-controller";
import {
    type DashboardSourceFilter,
    providerLabel,
} from "@/features/dashboard/source-filter-state";
import {
    hasTranscriptContent,
    type TranscriptionData,
    type TranscriptionJobData,
} from "@/features/dashboard/transcript-data";
import type { Translator } from "@/features/dashboard/translator";
import { formatRecordingDuration } from "@/lib/format-date";
import type { UiLanguage } from "@/lib/i18n";
import type { RecordingTag } from "@/lib/recording-tags";
import { getTranscriptionJobStateLabelKey } from "@/lib/transcription/job-display";
import type { Recording } from "@/types/recording";

export type QueriedRecording = Recording & {
    transcript?: {
        rawText?: string | null;
        detectedLanguage?: string | null;
        supportsSpeakers?: boolean;
        speakerMap?: Record<string, string> | null;
    } | null;
    transcriptionJob?: TranscriptionJobData | null;
};

export type RecordingQueryResponse = {
    anchorPage: number | null;
    facets?: unknown;
    recordings: QueriedRecording[];
    pagination: {
        page: number;
        pageSize: number;
        total: number;
    };
};

export type RecordingListViewState =
    | "loading"
    | "ready"
    | RecordingListEmptyKind;

type RecordingListStatus = {
    label: string;
    tone: BadgeTone;
};

export function getRecordingListStatus(
    recording: Recording,
    transcription: TranscriptionData | null | undefined,
    job: TranscriptionJobData | null | undefined,
    t: Translator,
): RecordingListStatus {
    if (job?.status === "failed") {
        return {
            label: t("recordingList.status.failed"),
            tone: "err",
        };
    }
    const activeStateKey = getTranscriptionJobStateLabelKey(job);
    if (activeStateKey) {
        return {
            label: t(activeStateKey),
            tone: "warn",
        };
    }
    if (hasTranscriptContent(transcription) || transcription?.hasTranscript) {
        return {
            label: t("recordingList.status.updated"),
            tone: "ok",
        };
    }
    if (recording.upstreamDeleted) {
        return {
            label: t("recordingList.status.localOnly"),
            tone: "info",
        };
    }
    return {
        label: t("recordingList.status.pending"),
        tone: "neu",
    };
}

export function buildPagedRecordingMaps(recordings: QueriedRecording[]) {
    const transcriptions = new Map<string, TranscriptionData>();
    const transcriptionJobs = new Map<string, TranscriptionJobData>();

    for (const recording of recordings) {
        if (recording.transcript) {
            transcriptions.set(recording.id, {
                hasTranscript: Boolean(recording.transcript.rawText?.trim()),
                ...(typeof recording.transcript.supportsSpeakers === "boolean"
                    ? {
                          supportsSpeakers:
                              recording.transcript.supportsSpeakers,
                      }
                    : {}),
                text: recording.transcript.rawText ?? null,
                language: recording.transcript.detectedLanguage ?? null,
                speakerMap: recording.transcript.speakerMap ?? null,
            });
        }
        if (recording.transcriptionJob) {
            transcriptionJobs.set(recording.id, recording.transcriptionJob);
        }
    }

    return { transcriptions, transcriptionJobs };
}

type RecordingListEntry = {
    groupId: string;
    groupLabel: string;
    recording: Recording;
    displayTag?: RecordingTag;
};

/** How many recordings each source has: the server's count, else the page's. */
export function countSources(
    facets: RecordingListFacets | null,
    recordings: readonly Recording[],
) {
    const counts = new Map<string, number>();
    if (facets?.sources) {
        for (const [provider, total] of Object.entries(facets.sources)) {
            counts.set(provider, total);
        }
        return counts;
    }
    for (const recording of recordings) {
        counts.set(
            recording.sourceProvider,
            (counts.get(recording.sourceProvider) ?? 0) + 1,
        );
    }
    return counts;
}

export function libraryTotal(
    facets: RecordingListFacets | null,
    recordings: readonly Recording[],
) {
    return facets?.sources
        ? Object.values(facets.sources).reduce(
              (total, value) => total + value,
              0,
          )
        : recordings.length;
}

export function filterBySource(
    recordings: Recording[],
    source: DashboardSourceFilter,
) {
    return source === "all"
        ? recordings
        : recordings.filter((recording) => recording.sourceProvider === source);
}

export function countTimeline(
    recordings: readonly Recording[],
    facets: RecordingListFacets | null,
) {
    const counts: Record<RecordingListTimelineFilter, number> = {
        all: recordings.length,
        today: 0,
        yesterday: 0,
        last7: 0,
        earlier: 0,
    };
    for (const recording of recordings) {
        counts[getRecordingTimelineFilter(recording.startTime)] += 1;
    }
    return facets?.timeline ?? counts;
}

/** The entries of the tag dropdown: the server's facets, else the page's. */
export function buildTagFilterOptions({
    facets,
    recordings,
    selectedTagFilter,
    language,
    t,
}: {
    facets: RecordingListFacets | null;
    recordings: readonly Recording[];
    selectedTagFilter: DashboardTagFilter;
    language: UiLanguage;
    t: Translator;
}): RecordingListTagOption[] {
    const tags = new Map<string, { id: string; name: string; count: number }>();
    let untagged = 0;
    for (const recording of recordings) {
        if (recording.tags.length === 0) {
            untagged += 1;
            continue;
        }
        for (const tag of recording.tags) {
            const existing = tags.get(tag.id);
            if (existing) {
                existing.count += 1;
            } else {
                tags.set(tag.id, { id: tag.id, name: tag.name, count: 1 });
            }
        }
    }
    if (facets) {
        const options: RecordingListTagOption[] = [
            {
                value: "all",
                label: t("recordingList.timeline.all"),
                count: facets.tags.all,
            },
            ...facets.tags.items.map((tag) => ({
                value: tagFilterValue(tag.id),
                label: tag.name,
                count: tag.count,
            })),
        ];
        if (facets.tags.untagged > 0 || selectedTagFilter === "untagged") {
            options.push({
                value: "untagged",
                label: t("recordingList.untagged"),
                count: facets.tags.untagged,
            });
        }
        return options;
    }
    const options: RecordingListTagOption[] = [
        {
            value: "all",
            label: t("recordingList.timeline.all"),
            count: recordings.length,
        },
    ];
    Array.from(tags.values())
        .sort((a, b) =>
            a.name.localeCompare(b.name, language === "zh-CN" ? "zh-CN" : "en"),
        )
        .forEach((tag) => {
            options.push({
                value: tagFilterValue(tag.id),
                label: tag.name,
                count: tag.count,
            });
        });
    if (untagged > 0 || selectedTagFilter === "untagged") {
        options.push({
            value: "untagged",
            label: t("recordingList.untagged"),
            count: untagged,
        });
    }
    return options;
}

/** Keeps a selected tag that has no recording in the dropdown, above "untagged". */
export function withEmptyTagOption(
    options: RecordingListTagOption[],
    selectedTagFilter: DashboardTagFilter,
    emptyLabel: string | null,
): RecordingListTagOption[] {
    if (emptyLabel === null) return options;
    return [
        ...options.filter((option) => option.value !== "untagged"),
        { value: selectedTagFilter, label: emptyLabel, count: 0 },
        ...options.filter((option) => option.value === "untagged"),
    ];
}

/** The rows in list order; in tag mode a recording shows once per tag. */
export function buildListEntries(
    recordings: readonly Recording[],
    listMode: DashboardListMode,
    selectedTagFilter: DashboardTagFilter,
    t: Translator,
) {
    const entries: RecordingListEntry[] = [];

    if (listMode === "tags") {
        for (const recording of recordings) {
            if (selectedTagFilter === "untagged") {
                if (recording.tags.length === 0) {
                    entries.push({
                        groupId: "untagged",
                        groupLabel: t("recordingList.untagged"),
                        recording,
                    });
                }
                continue;
            }

            const selectedTagId = tagIdFromFilter(selectedTagFilter);
            const matchingTags = selectedTagId
                ? recording.tags.filter((tag) => tag.id === selectedTagId)
                : recording.tags;

            if (matchingTags.length === 0) {
                if (selectedTagFilter === "all") {
                    entries.push({
                        groupId: "untagged",
                        groupLabel: t("recordingList.untagged"),
                        recording,
                    });
                }
                continue;
            }

            for (const tag of matchingTags) {
                entries.push({
                    displayTag: tag,
                    groupId: tag.id,
                    groupLabel: tag.name,
                    recording,
                });
            }
        }
        return entries;
    }

    for (const recording of recordings) {
        const bucket = getRecordingTimelineFilter(recording.startTime);
        entries.push({
            groupId: bucket,
            groupLabel: t(`recordingList.timeline.${bucket}`),
            recording,
        });
    }
    return entries;
}

export function uniqueRecordings(entries: readonly RecordingListEntry[]) {
    const seen = new Set<string>();
    const recordings: Recording[] = [];
    for (const entry of entries) {
        if (seen.has(entry.recording.id)) continue;
        seen.add(entry.recording.id);
        recordings.push(entry.recording);
    }
    return recordings;
}

export function resolveListState({
    loading,
    failed,
    entryCount,
    hasExternalFilter,
    hasSelectedTagFilter,
    hasTimelineFilter,
    hasTagFavorite,
    pageRecordingCount,
}: {
    loading: boolean;
    failed: boolean;
    entryCount: number;
    /** A source, search or favorite narrows the list. */
    hasExternalFilter: boolean;
    hasSelectedTagFilter: boolean;
    hasTimelineFilter: boolean;
    hasTagFavorite: boolean;
    pageRecordingCount: number;
}): RecordingListViewState {
    if (loading) return "loading";
    if (failed) return "error";
    if (entryCount > 0) return "ready";
    if (hasExternalFilter) return "no-match";
    if (hasSelectedTagFilter) return "tag-empty";
    if (hasTimelineFilter) return "timeline-empty";
    if (hasTagFavorite) return "tag-empty";
    return pageRecordingCount === 0 ? "empty" : "no-match";
}

/** The entries as the list draws them, grouped in order of appearance. */
export function buildListGroups(
    entries: readonly RecordingListEntry[],
    transcriptions: ReadonlyMap<string, TranscriptionData>,
    jobs: ReadonlyMap<string, TranscriptionJobData>,
    language: UiLanguage,
    t: Translator,
): RecordingListGroup[] {
    const groups: {
        id: string;
        label: string;
        entries: RecordingListEntry[];
    }[] = [];
    for (const entry of entries) {
        const existing = groups.find((group) => group.id === entry.groupId);
        if (existing) {
            existing.entries.push(entry);
        } else {
            groups.push({
                entries: [entry],
                id: entry.groupId,
                label: entry.groupLabel,
            });
        }
    }
    return groups.map((group) => ({
        id: group.id,
        label: group.label,
        entries: group.entries.map((entry) => ({
            durationLabel: formatRecordingDuration(entry.recording.duration),
            filename: entry.recording.filename,
            id: entry.recording.id,
            source: {
                label: providerLabel(entry.recording.sourceProvider, language),
                provider: entry.recording.sourceProvider,
            },
            startTime: entry.recording.startTime,
            status: getRecordingListStatus(
                entry.recording,
                transcriptions.get(entry.recording.id),
                jobs.get(entry.recording.id),
                t,
            ),
            tag: entry.displayTag ?? entry.recording.tags[0],
            tagOverflow: Math.max(0, entry.recording.tags.length - 1),
        })),
    }));
}

/** Unique recordings in the exact top-to-bottom order the list draws them. */
export function displayedRecordingsInOrder(
    groups: readonly RecordingListGroup[],
    recordings: readonly Recording[],
): Recording[] {
    const byId = new Map(
        recordings.map((recording) => [recording.id, recording]),
    );
    const seen = new Set<string>();
    const ordered: Recording[] = [];
    for (const group of groups) {
        for (const entry of group.entries) {
            if (seen.has(entry.id)) continue;
            const recording = byId.get(entry.id);
            if (!recording) continue;
            seen.add(entry.id);
            ordered.push(recording);
        }
    }
    return ordered;
}

/** What plays next: the one after it on this page, if any. */
export function recordingAfter(
    recordings: readonly Recording[],
    recordingId: string,
) {
    const index = recordings.findIndex(
        (recording) => recording.id === recordingId,
    );
    return index >= 0 ? recordings[index + 1] : undefined;
}
