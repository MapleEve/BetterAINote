import {
    AudioLines,
    CircleAlert,
    FileText,
    Unplug,
    UsersRound,
} from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { DetailHeader } from "@/components/business/detail-header";
import { PlayerControls } from "@/components/business/player-controls";
import {
    PlayerPanel,
    type PlayerPanelProps,
} from "@/components/business/player-panel";
import { RenameEditor } from "@/components/business/rename-editor";
import {
    RetranscribeBanner,
    type RetranscribeState,
} from "@/components/business/retranscribe-banner";
import {
    SourceTranscriptList,
    SourceTranscriptRow,
    SourceTranscriptRowSkeleton,
} from "@/components/business/source-transcript-row";
import { SpeakerCreateForm } from "@/components/business/speaker-create-form";
import { SpeakerMergePopover } from "@/components/business/speaker-merge-popover";
import { SpeakerRow } from "@/components/business/speaker-row";
import { TranscriptTurn } from "@/components/business/transcript-turn";
import { UserTag } from "@/components/business/user-tag";
import { PencilGlyph, SparkleGlyph } from "@/components/icons/glyphs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { IconButton } from "@/components/ui/icon-button";
import type { SpeakerGroup } from "@/services/speaker-review";
import { Demo, noop, Section } from "../demo";
import { TAGS } from "./fixtures";

const TITLE = "产品周会 · Q2 priorities review";

const HEADER_ACTIONS = (
    <>
        <IconButton aria-label="重命名">
            <PencilGlyph />
        </IconButton>
        <Button variant="glass">
            <SparkleGlyph />
            AI 重命名
        </Button>
    </>
);

const RENAME_LABELS = {
    cancel: "取消",
    input: "录音标题",
    retry: "重试",
    save: "保存",
    saving: "正在保存…",
};

const PLAYER_LABELS = {
    back: "后退 5 秒",
    forward: "前进 5 秒",
    pause: "暂停",
    play: "播放",
    progress: "播放进度",
    speed: "播放速度",
    toggleMute: "静音",
    volume: "音量",
    volumeLevel: "音量",
};

function Player({
    panel,
    ...controls
}: Partial<ComponentProps<typeof PlayerControls>> & {
    panel?: Partial<PlayerPanelProps>;
}) {
    return (
        <PlayerPanel dateLabel="2026-04-22 · 14:00" {...panel}>
            <PlayerControls
                currentTimeLabel="12:34"
                durationLabel="47:18"
                isPlaying={false}
                labels={PLAYER_LABELS}
                onCyclePlaybackSpeed={noop}
                onSeekBySeconds={noop}
                onSeekToPercent={noop}
                onToggleMute={noop}
                onTogglePlayPause={noop}
                onVolumeChange={noop}
                onVolumeOpenChange={noop}
                progress={26.5}
                speedLabel="1.0×"
                volume={80}
                volumeOpen={false}
                {...controls}
            />
        </PlayerPanel>
    );
}

const DINGTALK = { label: "钉钉", provider: "dingtalk-a1" };

function speaker(overrides: Partial<SpeakerGroup>): SpeakerGroup {
    return {
        hasVoiceprint: true,
        id: "speaker",
        isInTranscript: true,
        name: "志远 · CEO",
        profileId: "profile",
        rawLabels: ["Speaker 1"],
        segmentCount: 14,
        share: 44,
        speakers: [],
        suggestion: null,
        totalDurationMs: 402_000,
        ...overrides,
    };
}

const LINKED = speaker({});
const WENLI = speaker({
    id: "wenli",
    name: "文丽 · PM",
    segmentCount: 15,
    share: 35,
    totalDurationMs: 318_000,
});
const UNKNOWN = speaker({
    hasVoiceprint: false,
    id: "unknown",
    name: "说话人 4",
    profileId: null,
    segmentCount: 3,
    share: 8,
    totalDurationMs: 72_000,
});

function Speaker(
    props: Partial<ComponentProps<typeof SpeakerRow>> & {
        group: SpeakerGroup;
    },
) {
    return (
        <SpeakerRow
            canEnrollVoiceprint
            editing={false}
            failed={null}
            onCloseEdit={noop}
            onCreateProfile={noop}
            onEdit={noop}
            onSave={noop}
            profiles={[]}
            saving={null}
            showVoiceprints={false}
            {...props}
        />
    );
}

const SPEAKERS: { rows: ReactNode; state: string; title: string }[] = [
    {
        rows: (
            <>
                <Speaker avatarTone="steel" group={LINKED} />
                <Speaker avatarTone="info" group={WENLI} />
            </>
        ),
        state: "linked",
        title: "Default · linked",
    },
    {
        rows: (
            <Speaker
                avatarTone="success"
                group={speaker({
                    hasVoiceprint: false,
                    name: "说话人 3",
                    profileId: null,
                    segmentCount: 9,
                    suggestion: {
                        name: "兆和 · Engineering",
                        profileId: "zhaohe",
                        similarity: null,
                        voiceprintRef: "demo",
                    },
                    totalDurationMs: 181_000,
                })}
            />
        ),
        state: "suggested",
        title: "Unlinked · suggestion",
    },
    {
        rows: <Speaker avatarTone="steel" editing group={LINKED} />,
        state: "editing",
        title: "Editing · rename",
    },
    {
        rows: (
            <>
                <Speaker
                    avatarTone="info"
                    group={WENLI}
                    saving={{
                        groupId: "wenli",
                        name: "文丽 · PM",
                        update: { rawLabels: ["Speaker 2"] },
                    }}
                />
                <Speaker
                    avatarTone="success"
                    failed={{
                        groupId: "speaker",
                        name: "兆和 · Engineering",
                        update: { rawLabels: ["Speaker 3"] },
                    }}
                    group={LINKED}
                />
            </>
        ),
        state: "saving · error",
        title: "Saving / Error",
    },
    {
        rows: (
            <Speaker
                avatarTone="steel"
                defaultConfirmingUnlink
                group={LINKED}
            />
        ),
        state: "confirm",
        title: "Unlink · confirm",
    },
    {
        rows: <Speaker group={UNKNOWN} />,
        state: "no match",
        title: "No-match · open suggestion gone",
    },
    {
        rows: (
            <Speaker
                avatarTone="warning"
                group={speaker({ hasVoiceprint: false })}
                showVoiceprints
            />
        ),
        state: "voiceprint missing",
        title: "Voiceprint missing",
    },
];

const RETRANSCRIBE: [
    title: string,
    state: RetranscribeState,
    heading: string,
    description: string,
][] = [
    [
        "Queued",
        "queued",
        "转写任务已加入队列",
        "正在排队等待开始转写，期间可继续浏览。",
    ],
    [
        "Running",
        "running",
        "正在重新转写",
        "已完成 12% · 当前结果仍可阅读，完成后自动刷新。",
    ],
    [
        "Failed · with retry / dismiss",
        "failed",
        "本次重新转写失败",
        "VoScript worker 暂时不可达 · 原稿未被覆盖。",
    ],
    [
        "Completed · refresh marker",
        "completed",
        "转写完成",
        "逐字稿、说话人映射与摘要已刷新。",
    ],
];

export function DetailSections() {
    return (
        <>
            <Section
                columns="full"
                description="录音详情的标题行"
                id="dhead"
                title="DetailHeader"
            >
                <Demo
                    stage="canvas"
                    state="default"
                    title="Normal · upstream owned"
                >
                    <DetailHeader actions={HEADER_ACTIONS} title={TITLE} />
                </Demo>
                <Demo
                    stage="canvas"
                    state="local copy"
                    title="Local-only badge"
                >
                    <DetailHeader
                        actions={HEADER_ACTIONS}
                        localBadge={{
                            description: "仅存在本地副本",
                            label: "本地副本",
                        }}
                        title="客服培训复盘"
                    />
                </Demo>
                <Demo stage="canvas" state="empty" title="Empty state">
                    <EmptyState
                        description="详情、播放与逐字稿会出现在这里。"
                        icon={<FileText />}
                        title="从左侧选择一条录音"
                        variant="panel"
                    />
                </Demo>
            </Section>

            <Section
                columns="full"
                description="就地改名"
                id="rename"
                title="RenameEditor"
            >
                {(
                    [
                        ["Edit · open", {}],
                        ["Saving", { saving: true }],
                        ["Error", { error: "保存失败 · 请重试" }],
                    ] as const
                ).map(([title, state]) => (
                    <Demo
                        key={title}
                        stage="canvas"
                        state={title.toLowerCase()}
                        title={title}
                    >
                        <RenameEditor
                            labels={RENAME_LABELS}
                            onCancel={noop}
                            onChange={noop}
                            onSubmit={noop}
                            value={TITLE}
                            {...state}
                        />
                    </Demo>
                ))}
            </Section>

            <Section
                columns="full"
                description="播放、定位、速度、音量"
                id="player"
                title="PlayerControls"
            >
                <Demo
                    stage="canvas"
                    state="paused"
                    title="Default · paused at 00:00"
                >
                    <Player
                        currentTimeLabel="00:00"
                        panel={{
                            source: DINGTALK,
                            status: { label: "已更新", tone: "ok" },
                            tags: <UserTag tag={TAGS.weekly} />,
                        }}
                        progress={0}
                    />
                </Demo>
                <Demo
                    stage="canvas"
                    state="playing"
                    title="Playing · mid-track"
                >
                    <Player
                        isPlaying
                        panel={{ source: DINGTALK }}
                        speedLabel="1.5×"
                    />
                </Demo>
                <Demo stage="canvas" state="muted" title="Muted">
                    <Player volume={0} />
                </Demo>
                <Demo stage="menu" state="open" title="Volume · open">
                    <Player volumeOpen />
                </Demo>
                <Demo
                    stage="canvas"
                    state="disabled"
                    title="No audio · disabled"
                >
                    <Player
                        disabled
                        panel={{
                            noAudio: {
                                description:
                                    "音频还没有下载，或文件已经丢失，暂时无法播放和重新转写。",
                                title: "本地没有音频文件",
                            },
                        }}
                        progress={0}
                    />
                </Demo>
                <Demo
                    stage="canvas"
                    state="disabled"
                    title="No audio · source has none"
                >
                    <Player
                        disabled
                        panel={{
                            noAudio: {
                                description:
                                    "这条录音没有本地音频，无法播放或运行私有重转写。",
                                title: "来源仅同步转写与报告",
                            },
                        }}
                        progress={0}
                    />
                </Demo>
            </Section>

            <Section
                columns="full"
                description="说话人与段落"
                id="turn"
                title="TranscriptTurn"
            >
                <Demo stage="canvas" state="default" title="Default">
                    <ol>
                        <TranscriptTurn
                            speaker="志远 · CEO"
                            text="这周我们先看 Q2 的三个核心优先级。第一是把 AI 重命名做稳定，覆盖钉钉、TicNote 和 Plaud 三个来源。第二是说话人审阅的体验要降到三步以内。"
                            timeLabel="00:12 – 01:48"
                            tone="steel"
                        />
                        <TranscriptTurn
                            speaker="文丽 · PM"
                            text="关于 AI 重命名我们和后端确认了，标题写回会先在 TicNote 上线，钉钉这边的 API 还在等审核。"
                            timeLabel="01:50 – 02:34"
                            tone="info"
                        />
                    </ol>
                </Demo>
                <Demo
                    stage="canvas"
                    state="empty"
                    title="Empty · no transcript yet"
                >
                    <EmptyState
                        description="来源已就绪，转写任务还在排队中。"
                        icon={<AudioLines />}
                        title="还没有逐字稿"
                    />
                </Demo>
            </Section>

            <Section
                columns="full"
                description="来源给出的逐字稿"
                id="srcrow2"
                title="SourceTranscriptRow"
            >
                <Demo stage="canvas" state="ready" title="Loaded">
                    <SourceTranscriptList>
                        <SourceTranscriptRow
                            speaker="志远"
                            time="00:12 – 01:48"
                        >
                            这周我们先看 Q2 的三个核心优先级。第一是把 AI
                            重命名做稳定…
                        </SourceTranscriptRow>
                        <SourceTranscriptRow
                            speaker="文丽"
                            time="01:50 – 02:34"
                        >
                            关于 AI 重命名我们和后端确认了…
                        </SourceTranscriptRow>
                        <SourceTranscriptRow
                            speaker="兆和"
                            time="02:36 – 03:20"
                        >
                            VoScript 的私有部署文档我已经更新了…
                        </SourceTranscriptRow>
                    </SourceTranscriptList>
                </Demo>
                <Demo stage="canvas" state="loading" title="Loading">
                    <SourceTranscriptRowSkeleton />
                    <SourceTranscriptRowSkeleton
                        lines={["w-[88%]", "w-[60%]"]}
                    />
                </Demo>
                <Demo stage="canvas" state="empty" title="Unsupported">
                    <EmptyState
                        description="TicNote 当前只返回音频和元数据，本系统的逐字稿基于本地转写生成。"
                        icon={<Unplug />}
                        title="该来源不提供逐字稿"
                        variant="inset"
                    />
                </Demo>
                <Demo stage="canvas" state="error" title="Error · re-pull">
                    <EmptyState
                        actions={
                            <>
                                <Button size="sm">重试</Button>
                                <Button size="sm" variant="ghost">
                                    在钉钉中打开
                                </Button>
                            </>
                        }
                        description="钉钉返回了一个错误，可能是网络抖动或来源临时不可用。"
                        icon={<CircleAlert />}
                        title="无法读取来源详情"
                        tone="danger"
                        variant="inset"
                    />
                </Demo>
            </Section>

            <Section
                columns="full"
                description="说话人审阅"
                id="spkr"
                title="SpeakerRow"
            >
                {SPEAKERS.map(({ rows, state, title }) => (
                    <Demo
                        key={title}
                        stage="canvas"
                        state={state}
                        title={title}
                    >
                        <ul className="flex flex-col gap-1.5">{rows}</ul>
                    </Demo>
                ))}
                <Demo stage="canvas" state="empty" title="No saved speakers">
                    <EmptyState
                        description="在某一段录音里把说话人改名后会自动建立。"
                        icon={<UsersRound />}
                        title="还没有已保存的说话人"
                        variant="inset"
                    />
                </Demo>
                <Demo state="action" title="Merge similar">
                    <SpeakerMergePopover
                        busy={false}
                        candidates={[]}
                        onMerge={noop}
                    />
                </Demo>
                <Demo
                    stage="canvas"
                    state="create"
                    title="Create new · saved speaker"
                >
                    <SpeakerCreateForm
                        canEnrollVoiceprint
                        defaultName="兆和 · Engineering"
                        group={speaker({
                            name: "说话人 3",
                            profileId: null,
                            segmentCount: 9,
                        })}
                        onCancel={noop}
                        onSave={noop}
                        profiles={[]}
                    />
                </Demo>
            </Section>

            <Section
                columns="full"
                description="重新转写的进度与结果"
                id="retx"
                title="Retranscribe"
            >
                {RETRANSCRIBE.map(([demo, state, title, description]) => (
                    <Demo key={demo} stage="canvas" state={state} title={demo}>
                        <RetranscribeBanner
                            description={description}
                            dismissLabel="收起"
                            onDismiss={noop}
                            onRetry={noop}
                            retryLabel="重试转写"
                            state={state}
                            title={title}
                        />
                    </Demo>
                ))}
                <Demo stage="canvas" state="disabled" title="Unavailable">
                    <Badge>当前来源不支持私有重转写</Badge>
                </Demo>
            </Section>
        </>
    );
}
