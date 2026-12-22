"use client";

import type { Ref } from "react";
import { ListModeBar } from "@/components/business/list-header";
import { ListPagination } from "@/components/business/list-pagination";
import {
    RecordingListGroup as RecordingListGroupView,
    RecordingListItem,
} from "@/components/business/recording-list-item";
import { TagSelector } from "@/components/business/tag-selector";
import { TimelineFilter } from "@/components/business/timeline-filter";
import type { BadgeTone } from "@/components/ui/badge";
import { SegmentedTabs } from "@/components/ui/segmented-tabs";
import type { RecordingListTimelineFilter } from "@/features/dashboard/recording-list-controller";
import { formatListTime } from "@/lib/format-date";
import type { UiLanguage } from "@/lib/i18n";
import type { RecordingTag } from "@/lib/recording-tags";
import type { DateTimeFormat } from "@/types/common";

export type RecordingListMode = "tags" | "timeline";

export type RecordingListTagOption = {
    count: number;
    label: string;
    value: "all" | "untagged" | `tag:${string}`;
};

export type RecordingListRowModel = {
    durationLabel: string;
    filename: string;
    id: string;
    source: { label: string; provider: string };
    startTime: string;
    status: { label: string; tone: BadgeTone };
    tag?: RecordingTag;
    /** Tags beyond the displayed chip, shown as a `+N` counter. */
    tagOverflow?: number;
};

export type RecordingListGroup = {
    entries: RecordingListRowModel[];
    id: string;
    label: string;
};

type RecordingListControlsProps = {
    language: UiLanguage;
    listMode: RecordingListMode;
    onListModeChange: (mode: RecordingListMode) => void;
    onTagFilterChange: (value: RecordingListTagOption["value"]) => void;
    onTagFilterOpenChange: (open: boolean) => void;
    onTimelineFilterChange: (value: RecordingListTimelineFilter) => void;
    selectedTagFilter: RecordingListTagOption["value"];
    tagFilterOpen: boolean;
    tagFilterOptions: RecordingListTagOption[];
    tagFilterRef: Ref<HTMLDivElement>;
    timelineCounts: Record<RecordingListTimelineFilter, number>;
    timelineFilter: RecordingListTimelineFilter;
    visibleCount: number;
};

type RecordingListProps = {
    dateTimeFormat: DateTimeFormat;
    groups: RecordingListGroup[];
    language: UiLanguage;
    onRowRef?: (recordingId: string, node: HTMLButtonElement | null) => void;
    onSelect: (recordingId: string) => void;
    selectedId: string | null;
};

type RecordingListPaginationProps = {
    currentPage: number;
    language: UiLanguage;
    loaded: number;
    onNext: () => void;
    onPrevious: () => void;
    total: number;
    totalPages: number;
};

const TIMELINE_FILTERS: RecordingListTimelineFilter[] = [
    "all",
    "today",
    "yesterday",
    "last7",
    "earlier",
];

const copy = {
    en: {
        all: "All",
        earlier: "Earlier",
        justNow: "just now",
        last7: "Last 7 days",
        listMode: "List mode",
        next: "Next",
        pages: "Recording list pages",
        previous: "Previous",
        tags: "Tags",
        timeline: "Time",
        timelineTitle: "Timeline",
        today: "Today",
        visible: (count: number) => `${count} visible`,
        yesterday: "Yesterday",
    },
    "zh-CN": {
        all: "全部",
        earlier: "更早",
        justNow: "刚刚",
        last7: "近 7 天",
        listMode: "列表模式",
        next: "下一页",
        pages: "录音列表分页",
        previous: "上一页",
        tags: "标签",
        timeline: "时间",
        timelineTitle: "时间线",
        today: "今天",
        visible: (count: number) => `${count} 条`,
        yesterday: "昨天",
    },
} as const;

function listCopy(language: UiLanguage) {
    return language === "zh-CN" ? copy["zh-CN"] : copy.en;
}

export function RecordingListControls({
    language,
    listMode,
    onListModeChange,
    onTagFilterChange,
    onTagFilterOpenChange,
    onTimelineFilterChange,
    selectedTagFilter,
    tagFilterOpen,
    tagFilterOptions,
    tagFilterRef,
    timelineCounts,
    timelineFilter,
    visibleCount,
}: RecordingListControlsProps) {
    const text = listCopy(language);
    const isTimeline = listMode === "timeline";

    return (
        <>
            <ListModeBar
                count={text.visible(visibleCount)}
                label={isTimeline ? text.timelineTitle : text.tags}
            >
                <SegmentedTabs
                    aria-label={text.listMode}
                    data-control="segmented-tabs"
                    data-part="dashboard-recording-list-mode-segmented"
                    items={[
                        { label: text.timeline, value: "timeline" },
                        { label: text.tags, value: "tags" },
                    ]}
                    onValueChange={onListModeChange}
                    value={listMode}
                />
            </ListModeBar>
            <TimelineFilter
                aria-label={text.timelineTitle}
                className="mt-2.5"
                hidden={!isTimeline}
                inert={!isTimeline}
                onValueChange={onTimelineFilterChange}
                options={TIMELINE_FILTERS.filter(
                    (filter) => filter === "all" || timelineCounts[filter] > 0,
                ).map((filter) => ({
                    count: timelineCounts[filter],
                    label: text[filter],
                    value: filter,
                }))}
                value={timelineFilter}
            />
            <TagSelector
                className="mt-2.5"
                hidden={isTimeline}
                inert={isTimeline}
                onOpenChange={onTagFilterOpenChange}
                onValueChange={onTagFilterChange}
                open={tagFilterOpen}
                options={tagFilterOptions}
                ref={tagFilterRef}
                value={selectedTagFilter}
            />
        </>
    );
}

export function RecordingList({
    dateTimeFormat,
    groups,
    language,
    onRowRef,
    onSelect,
    selectedId,
}: RecordingListProps) {
    const text = listCopy(language);
    return (
        <div
            className="flex flex-col gap-0.5 p-1"
            data-list="dashboard-recording-rows"
        >
            {groups.map((group) => (
                <RecordingListGroupView
                    count={group.entries.length}
                    id={`recording-list-group-${group.id}`}
                    key={group.id}
                    label={group.label}
                >
                    {group.entries.map((recording) => (
                        <RecordingListItem
                            data-control="dashboard-recording-row"
                            data-recording-id={recording.id}
                            durationLabel={recording.durationLabel}
                            key={recording.id}
                            onClick={() => onSelect(recording.id)}
                            ref={(node) => onRowRef?.(recording.id, node)}
                            selected={recording.id === selectedId}
                            source={recording.source}
                            status={recording.status}
                            tag={recording.tag}
                            tagOverflow={recording.tagOverflow}
                            timeLabel={formatListTime(
                                recording.startTime,
                                dateTimeFormat,
                                language,
                                text,
                            )}
                            title={recording.filename}
                        />
                    ))}
                </RecordingListGroupView>
            ))}
        </div>
    );
}

export function RecordingListPagination({
    language,
    ...props
}: RecordingListPaginationProps) {
    const text = listCopy(language);
    return (
        <ListPagination
            label={text.pages}
            nextLabel={text.next}
            previousLabel={text.previous}
            {...props}
        />
    );
}
