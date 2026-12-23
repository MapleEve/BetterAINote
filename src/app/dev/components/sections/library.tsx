import { Mic, Search } from "lucide-react";
import { useState } from "react";
import { ListPagination } from "@/components/business/list-pagination";
import {
    RecordingListGroup,
    RecordingListItem,
    type RecordingListItemProps,
} from "@/components/business/recording-list-item";
import { TagSelector } from "@/components/business/tag-selector";
import { TimelineFilter } from "@/components/business/timeline-filter";
import { EmptyState } from "@/components/ui/empty-state";
import { FilterChip, FilterChipGroup } from "@/components/ui/filter-chip";
import { Demo, noop, Section } from "../demo";
import { TAGS } from "./fixtures";

type RowProps = Omit<RecordingListItemProps, "children">;

const ROWS: { props: RowProps; state: string; title: string }[] = [
    {
        props: {
            durationLabel: "47:18",
            source: { label: "钉钉", provider: "dingtalk-a1" },
            status: { label: "已更新", tone: "ok" },
            tag: TAGS.weekly,
            timeLabel: "今天 14:00",
            title: "产品周会 · Q2 priorities review",
        },
        state: "default",
        title: "Default · already updated",
    },
    {
        props: {
            durationLabel: "22:04",
            selected: true,
            source: { label: "Plaud", provider: "plaud" },
            status: { label: "正在转写", tone: "warn" },
            tag: TAGS.oneOnOne,
            timeLabel: "今天 10:30",
            title: "1:1 with Wenli · Q2 OKR alignment",
        },
        state: "selected",
        title: "Active / selected",
    },
    {
        props: {
            "data-pin": "hover",
            durationLabel: "1:12:30",
            source: { label: "飞书妙记", provider: "feishu-minutes" },
            status: { label: "已更新", tone: "ok" },
            tag: TAGS.customer,
            timeLabel: "昨天 16:00",
            title: "投资人沟通 0418 · A 轮反馈",
        } as RowProps,
        state: "hover",
        title: "Hover",
    },
    {
        props: {
            "data-pin": "focus",
            durationLabel: "33:42",
            source: { label: "TicNote", provider: "ticnote" },
            status: { label: "仅本地", tone: "info" },
            tag: TAGS.followUp,
            timeLabel: "昨天 15:00",
            title: "客服培训复盘",
        } as RowProps,
        state: "focus",
        title: "Focus",
    },
];

const PERIODS = [
    { count: 6, label: "全部", value: "all" },
    { count: 2, label: "今天", value: "today" },
    { count: 3, label: "昨天", value: "yesterday" },
    { count: 1, label: "更早", value: "earlier" },
];

const TAG_OPTIONS = [
    { count: 6, label: "全部", value: "all" },
    { count: 2, label: "产品周会", value: "weekly" },
    { count: 3, label: "未标记", value: "untagged" },
];

function OpenTagSelector() {
    const [open, setOpen] = useState(true);
    return (
        <TagSelector
            onOpenChange={setOpen}
            onValueChange={noop}
            open={open}
            options={TAG_OPTIONS}
            value="weekly"
        />
    );
}

export function LibrarySections() {
    return (
        <>
            <Section
                columns="wide"
                description="录音列表的一行"
                id="listitem"
                title="RecordingListItem"
            >
                {ROWS.map(({ props, state, title }) => (
                    <Demo
                        key={title}
                        stage="canvas"
                        state={state}
                        title={title}
                    >
                        <RecordingListItem {...props} />
                    </Demo>
                ))}
                <Demo stage="canvas" state="empty" title="Empty state">
                    <EmptyState
                        description="录音会从已连接的来源同步到这里。"
                        icon={<Mic />}
                        title="还没有录音"
                    />
                </Demo>
                <Demo
                    stage="canvas"
                    state="filtered empty"
                    title="No-match · filtered"
                >
                    <EmptyState
                        description="尝试切换收藏 / 来源 / 标签筛选。"
                        icon={<Search />}
                        title="当前筛选下没有匹配的录音"
                    />
                </Demo>
                <Demo stage="canvas" state="group" title="Day group">
                    <RecordingListGroup count={2} id="demo-day" label="今天">
                        {ROWS.slice(0, 2).map(({ props, title }) => (
                            <RecordingListItem
                                {...props}
                                key={title}
                                tagOverflow={2}
                            />
                        ))}
                    </RecordingListGroup>
                </Demo>
                <Demo stage="canvas" state="paged" title="Pagination">
                    <ListPagination
                        currentPage={2}
                        label="录音列表分页"
                        loaded={50}
                        nextLabel="下一页"
                        onNext={noop}
                        onPrevious={noop}
                        previousLabel="上一页"
                        total={247}
                        totalPages={5}
                    />
                </Demo>
            </Section>

            <Section
                description="按时间筛选"
                id="tfilter"
                title="TimelineFilter"
            >
                <Demo state="default" title="Default">
                    <TimelineFilter
                        aria-label="时间"
                        onValueChange={noop}
                        options={PERIODS}
                        value="all"
                    />
                </Demo>
                <Demo state="hover · focus" title="Hover / Focus">
                    <FilterChipGroup
                        aria-label="时间"
                        onValueChange={noop}
                        value=""
                    >
                        <FilterChip count={6} value="all">
                            全部
                        </FilterChip>
                        <FilterChip count={2} data-pin="hover" value="today">
                            今天
                        </FilterChip>
                        <FilterChip
                            count={3}
                            data-pin="focus"
                            value="yesterday"
                        >
                            昨天
                        </FilterChip>
                    </FilterChipGroup>
                </Demo>
                <Demo state="disabled" title="Empty bucket">
                    <TimelineFilter
                        aria-label="时间"
                        onValueChange={noop}
                        options={PERIODS.slice(0, 3).map((period) => ({
                            ...period,
                            count: 0,
                            disabled: period.value !== "all",
                        }))}
                        value="all"
                    />
                </Demo>
            </Section>

            <Section description="按标签筛选" id="tagsel" title="TagSelector">
                {(
                    [
                        ["Trigger · all", "all"],
                        ["Trigger · single tag", "weekly"],
                        ["Trigger · untagged", "untagged"],
                    ] as const
                ).map(([title, value]) => (
                    <Demo key={title} state={value} title={title}>
                        <TagSelector
                            onOpenChange={noop}
                            onValueChange={noop}
                            open={false}
                            options={TAG_OPTIONS}
                            value={value}
                        />
                    </Demo>
                ))}
                <Demo stage="menu" state="open" title="List · open">
                    <OpenTagSelector />
                </Demo>
            </Section>
        </>
    );
}
