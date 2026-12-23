import { Mic, Unplug } from "lucide-react";
import { CopyButton } from "@/components/business/copy-button";
import { FavoriteNavItem } from "@/components/business/favorite-nav-item";
import { ListModeBar, ListTitle } from "@/components/business/list-header";
import { Sidebar, SidebarSection } from "@/components/business/sidebar";
import { SourceMark } from "@/components/business/source-mark";
import {
    SourceReportActionButton,
    SourceReportActions,
    SourceReportEmpty,
    SourceReportMetaList,
    SourceReportMetaRow,
    SourceReportMetricCard,
    SourceReportMetricCards,
    SourceReportMissingNotice,
    SourceReportRepullError,
    SourceReportSection,
    SourceReportSkeleton,
    SourceReportStatusBadge,
    SourceReportSummary,
} from "@/components/business/source-report";
import { SourceRow } from "@/components/business/source-row";
import { SpeakerMergePopover } from "@/components/business/speaker-merge-popover";
import { SpeakerPanelHeader } from "@/components/business/speaker-panel-header";
import {
    SpeakerListSkeleton,
    SpeakerRawRow,
} from "@/components/business/speaker-row";
import { SyncPill } from "@/components/business/sync-pill";
import {
    UserTagAddButton,
    UserTagButton,
    UserTagOverflow,
    UserTagOverflowButton,
} from "@/components/business/user-tag";
import { Button } from "@/components/ui/button";
import { SegmentedTabs } from "@/components/ui/segmented-tabs";
import type {
    SpeakerGroup,
    SpeakerReviewSpeaker,
} from "@/services/speaker-review";
import { Demo, noop, Section } from "../demo";
import { TAGS } from "./fixtures";

const RAW: SpeakerReviewSpeaker = {
    hasPlayableSample: true,
    hasVoiceprint: true,
    matchedProfileId: null,
    matchedProfileName: null,
    rawLabel: "Speaker 3",
    sampleSegments: [
        {
            endMs: 200_000,
            startMs: 156_000,
            text: "部署文档我已经更新了，下周可以发出来。",
        },
    ],
    segmentCount: 9,
    suggestion: null,
    totalDurationMs: 181_000,
    transcriptName: null,
};

function group(name: string, segmentCount: number): SpeakerGroup {
    return {
        hasVoiceprint: true,
        id: name,
        isInTranscript: true,
        name,
        profileId: null,
        rawLabels: [name],
        segmentCount,
        share: 20,
        speakers: [],
        suggestion: null,
        totalDurationMs: 181_000,
    };
}

const METRICS = {
    "segment-count": "分段数",
    source: "来源",
    "summary-status": "摘要状态",
    "transcript-status": "转写状态",
};

function SidebarDemo({ collapsed }: { collapsed: boolean }) {
    return (
        <div className={collapsed ? "h-80 w-14" : "h-80 w-66"}>
            <Sidebar
                className="h-full"
                collapsed={collapsed}
                footer={
                    <SyncPill
                        actionLabel="立即更新"
                        collapsed={collapsed}
                        detail="下次更新 4 分钟后"
                        onSync={noop}
                        state="ok"
                        title="自动更新 · 12 分钟前"
                    />
                }
                navLabel={collapsed ? "收起的侧栏" : "侧栏"}
                subtitle="私人工作空间"
            >
                <SidebarSection collapsed={collapsed} label="收藏">
                    <FavoriteNavItem
                        collapsed={collapsed}
                        count={247}
                        icon={<Mic />}
                        label="全部录音"
                        onClick={noop}
                        selected
                    />
                </SidebarSection>
                <SidebarSection
                    collapsed={collapsed}
                    error={collapsed ? null : "暂时读不到来源状态"}
                    label="来源"
                >
                    <SourceRow
                        collapsed={collapsed}
                        count={112}
                        label="钉钉"
                        onSelect={noop}
                        provider="dingtalk-a1"
                        selected={false}
                        state="connected-idle"
                    />
                </SidebarSection>
            </Sidebar>
        </div>
    );
}

/** Parts the design file only shows assembled, one by one. */
export function ComposedSections() {
    return (
        <>
            <Section
                columns="full"
                description="侧栏、列表头"
                id="shell-parts"
                title="Sidebar / ListHeader"
            >
                <Demo stage="canvas" state="expanded · error" title="Sidebar">
                    <SidebarDemo collapsed={false} />
                </Demo>
                <Demo
                    stage="canvas"
                    state="collapsed"
                    title="Sidebar · collapsed"
                >
                    <SidebarDemo collapsed />
                </Demo>
                <Demo
                    stage="canvas"
                    state="default"
                    title="ListTitle / ListModeBar"
                >
                    <ListTitle count="112 条 · 钉钉">全部录音</ListTitle>
                    <ListModeBar count="112 条" label="时间线">
                        <SegmentedTabs
                            aria-label="列表分组"
                            items={[
                                { label: "时间", value: "timeline" },
                                { label: "标签", value: "tags" },
                            ]}
                            onValueChange={noop}
                            value="timeline"
                        />
                    </ListModeBar>
                </Demo>
            </Section>

            <Section
                description="可操作的标签与复制按钮"
                id="tag-controls"
                title="UserTagButton / CopyButton"
            >
                <Demo state="default · hover · focus" title="UserTagButton">
                    <UserTagButton tag={TAGS.weekly} />
                    <UserTagButton data-pin="hover" tag={TAGS.oneOnOne} />
                    <UserTagButton data-pin="focus" tag={TAGS.customer} />
                </Demo>
                <Demo state="count · button · add" title="UserTagOverflow">
                    <UserTagOverflow count={2} />
                    <UserTagOverflowButton
                        aria-label="还有 2 个标签"
                        count={2}
                    />
                    <UserTagAddButton>标签</UserTagAddButton>
                </Demo>
                <Demo
                    state="default · busy · ok · err · disabled"
                    title="CopyButton"
                >
                    {(
                        [
                            {},
                            { busy: true },
                            { feedback: "ok" },
                            { feedback: "err" },
                            { disabled: true },
                        ] as const
                    ).map((state) => (
                        <CopyButton
                            failedLabel="复制失败"
                            feedback={null}
                            key={JSON.stringify(state)}
                            onClick={noop}
                            successLabel="已复制"
                            {...state}
                        >
                            复制转录
                        </CopyButton>
                    ))}
                </Demo>
            </Section>

            <Section
                columns="full"
                description="说话人面板的其余部分"
                id="speaker-parts"
                title="SpeakerPanel"
            >
                <Demo stage="canvas" state="default" title="SpeakerPanelHeader">
                    <SpeakerPanelHeader
                        actions={
                            <Button size="sm" variant="ghost">
                                原始复核
                            </Button>
                        }
                        hint="共 38 段"
                        title="3 位说话人"
                    />
                </Demo>
                <Demo
                    stage="canvas"
                    state="idle · playing · saving"
                    title="SpeakerRawRow"
                >
                    <ul className="flex flex-col gap-1.5">
                        {[
                            { isPlaying: false, saving: false },
                            { isPlaying: true, saving: false },
                            { isPlaying: false, saving: true },
                        ].map((state) => (
                            <SpeakerRawRow
                                {...state}
                                busy={state.saving}
                                key={JSON.stringify(state)}
                                name="兆和 · Engineering"
                                onPlay={noop}
                                onRestore={noop}
                                share={20}
                                speaker={RAW}
                            />
                        ))}
                    </ul>
                </Demo>
                <Demo
                    stage="canvas"
                    state="loading"
                    title="SpeakerListSkeleton"
                >
                    <SpeakerListSkeleton label="正在加载说话人" />
                </Demo>
                <Demo stage="menu" state="open" title="Merge similar · open">
                    <SpeakerMergePopover
                        busy={false}
                        candidates={[
                            {
                                id: "a",
                                name: "志远 · CEO",
                                source: group("说话人 4", 3),
                                target: group("志远 · CEO", 14),
                                update: { rawLabels: ["Speaker 4"] },
                            },
                        ]}
                        onMerge={noop}
                        onOpenChange={noop}
                        open
                    />
                </Demo>
            </Section>

            <Section
                columns="full"
                description="来源详情的各个部分"
                id="source-report"
                title="SourceReport"
            >
                <Demo stage="canvas" state="loaded" title="Report · loaded">
                    <div className="flex flex-col gap-3">
                        <SourceReportMetricCards>
                            <SourceReportMetricCard
                                label={METRICS.source}
                                metric="source"
                            >
                                <SourceMark
                                    label="钉钉"
                                    provider="dingtalk-a1"
                                    size="chip"
                                />
                                钉钉
                            </SourceReportMetricCard>
                            <SourceReportMetricCard
                                label={METRICS["transcript-status"]}
                                metric="transcript-status"
                            >
                                <SourceReportStatusBadge tone="ok">
                                    已就绪
                                </SourceReportStatusBadge>
                            </SourceReportMetricCard>
                            <SourceReportMetricCard
                                label={METRICS["summary-status"]}
                                metric="summary-status"
                            >
                                <SourceReportStatusBadge tone="warn">
                                    未生成
                                </SourceReportStatusBadge>
                            </SourceReportMetricCard>
                            <SourceReportMetricCard
                                label={METRICS["segment-count"]}
                                metric="segment-count"
                                number
                            >
                                38
                            </SourceReportMetricCard>
                        </SourceReportMetricCards>
                        <SourceReportSection
                            description="由钉钉返回的只读摘要"
                            section="summary"
                            title="来源原始报告"
                        >
                            <SourceReportSummary
                                lines={["本周对齐 Q2 三个核心优先级。"]}
                            />
                        </SourceReportSection>
                        <SourceReportSection
                            description="由钉钉返回的公开元数据"
                            noticeBefore={
                                <SourceReportMissingNotice state="summary-missing">
                                    来源未提供官方摘要。
                                </SourceReportMissingNotice>
                            }
                            section="metadata"
                            title="来源信息"
                        >
                            <SourceReportMetaList>
                                <SourceReportMetaRow label="来源">
                                    钉钉
                                </SourceReportMetaRow>
                                <SourceReportMetaRow
                                    label="时长"
                                    valueFormat="mono"
                                >
                                    47:18
                                </SourceReportMetaRow>
                            </SourceReportMetaList>
                            <SourceReportActions>
                                <SourceReportActionButton>
                                    重新拉取来源
                                </SourceReportActionButton>
                                <SourceReportRepullError reason={null}>
                                    重新拉取失败，来源暂时没有响应。
                                </SourceReportRepullError>
                            </SourceReportActions>
                        </SourceReportSection>
                    </div>
                </Demo>
                <Demo stage="canvas" state="loading" title="Report · loading">
                    <div className="flex flex-col gap-3">
                        <SourceReportSkeleton
                            description="正在从钉钉读取"
                            labels={METRICS}
                            title="来源转写"
                        />
                    </div>
                </Demo>
                <Demo stage="canvas" state="empty" title="Report · empty">
                    <SourceReportEmpty
                        description="这条录音没有关联的来源记录。"
                        icon={<Unplug />}
                        title="没有来源详情"
                    />
                </Demo>
            </Section>
        </>
    );
}
