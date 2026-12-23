import { Check, CircleAlert, Pause, Search } from "lucide-react";
import { RecordingListSkeleton } from "@/components/business/recording-list-skeleton";
import { SourceTag } from "@/components/business/source-tag";
import { SyncPill } from "@/components/business/sync-pill";
import { TranscriptSkeleton } from "@/components/business/transcript-turn";
import { UserTag } from "@/components/business/user-tag";
import {
    PlayGlyph,
    SkipBackGlyph,
    SkipForwardGlyph,
} from "@/components/icons/glyphs";
import { type BadgeTone, StatusPill } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FieldRow } from "@/components/ui/field-row";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { RoundButton } from "@/components/ui/round-button";
import { SegmentedTabs } from "@/components/ui/segmented-tabs";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Demo, noop, Section } from "../demo";
import { TAGS } from "./fixtures";

const STATUSES: [title: string, label: string, tone: BadgeTone][] = [
    ["已更新 · ok", "已更新", "ok"],
    ["正在转写 · warn", "正在转写", "warn"],
    ["仅本地 · info", "仅本地", "info"],
    ["转写失败 · err", "转写失败", "err"],
    ["待处理 · neu", "待处理", "neu"],
];

const MODES = [
    { label: "时间", value: "time" },
    { label: "标签", value: "tags" },
];
const PANES = [
    { label: "逐字稿", value: "transcript" },
    { label: "说话人", value: "speakers" },
    { label: "来源详情", value: "source" },
];
const MODELS = [
    { label: "OpenAI · Whisper-1", value: "whisper" },
    { label: "Deepgram · Nova-3", value: "nova" },
    { label: "讯飞 · 极速版", value: "iflytek" },
];

export function PrimitiveSections() {
    return (
        <>
            <Section
                description="Button、IconButton、RoundButton"
                id="button"
                title="Button / IconButton"
            >
                <Demo state="default" title="Default · Glass">
                    <Button variant="glass">AI 重命名</Button>
                    <Button size="sm" variant="glass">
                        小号
                    </Button>
                </Demo>
                <Demo state="default" title="Default · Ghost">
                    <Button variant="ghost">取消</Button>
                    <Button size="sm" variant="ghost">
                        忽略
                    </Button>
                </Demo>
                <Demo state="primary · danger" title="Primary · Danger">
                    <Button>保存</Button>
                    <Button variant="danger">删除本地副本</Button>
                </Demo>
                <Demo state="hover" title="Hover">
                    <Button data-pin="hover" variant="glass">
                        AI 重命名
                    </Button>
                    <Button data-pin="hover" variant="ghost">
                        取消
                    </Button>
                </Demo>
                <Demo state="focus" title="Focus">
                    <Button data-pin="focus" variant="glass">
                        AI 重命名
                    </Button>
                    <Button data-pin="focus" variant="ghost">
                        取消
                    </Button>
                </Demo>
                <Demo state="disabled" title="Disabled">
                    <Button disabled variant="glass">
                        AI 重命名
                    </Button>
                    <Button disabled variant="ghost">
                        取消
                    </Button>
                    <Button disabled>保存</Button>
                </Demo>
                <Demo state="loading" title="Loading">
                    <Button status="loading" variant="glass">
                        保存中…
                    </Button>
                    <Button status="loading" variant="ghost">
                        测试连接…
                    </Button>
                </Demo>
                <Demo state="success" title="Success">
                    <Button status="success" variant="ghost">
                        <Check aria-hidden="true" />
                        已保存
                    </Button>
                </Demo>
                <Demo state="error" title="Error">
                    <Button status="error" variant="ghost">
                        <CircleAlert aria-hidden="true" />
                        保存失败 · 重试
                    </Button>
                </Demo>
                <Demo
                    state="default · hover · focus · disabled"
                    title="IconButton"
                >
                    <IconButton aria-label="搜索">
                        <Search />
                    </IconButton>
                    <IconButton aria-label="搜索" data-pin="hover">
                        <Search />
                    </IconButton>
                    <IconButton aria-label="搜索" data-pin="focus">
                        <Search />
                    </IconButton>
                    <IconButton aria-label="搜索" disabled>
                        <Search />
                    </IconButton>
                </Demo>
                <Demo state="default · disabled" title="RoundButton · Player">
                    <RoundButton aria-label="后退">
                        <SkipBackGlyph />
                    </RoundButton>
                    <RoundButton aria-label="播放" size="play">
                        <PlayGlyph />
                    </RoundButton>
                    <RoundButton aria-label="前进">
                        <SkipForwardGlyph />
                    </RoundButton>
                    <RoundButton aria-label="暂停" disabled>
                        <Pause />
                    </RoundButton>
                </Demo>
                <Demo state="variant" title="Neutral · Link · Mono">
                    <Button variant="neutral">查看</Button>
                    <Button variant="link">重试同步</Button>
                    <Button mono variant="ghost">
                        1.0×
                    </Button>
                </Demo>
            </Section>

            <Section
                description="StatusPill、SourceTag、UserTag、SyncPill"
                id="badge"
                title="Badge / StatusPill"
            >
                {STATUSES.map(([title, label, tone]) => (
                    <Demo key={title} state={tone} title={title}>
                        <StatusPill tone={tone}>{label}</StatusPill>
                    </Demo>
                ))}
                <Demo state="SourceTag" title="来源标签">
                    <SourceTag provider="dingtalk-a1" />
                    <SourceTag provider="plaud" />
                    <SourceTag provider="ticnote" />
                </Demo>
                <Demo state="UserTag" title="用户标签">
                    <UserTag tag={TAGS.weekly} />
                    <UserTag tag={TAGS.oneOnOne} />
                    <UserTag tag={TAGS.customer} />
                    <UserTag tag={TAGS.followUp} />
                </Demo>
                <Demo stage="column" state="SyncPill" title="Sync pill">
                    <SyncPill state="ok" title="已同步 · 2 分钟前" />
                    <SyncPill state="syncing" title="正在同步…" />
                    <SyncPill state="error" title="同步失败 · 重试" />
                    <SyncPill
                        actionLabel="立即更新"
                        detail="你仍可以手动检查新录音。"
                        onSync={noop}
                        state="paused"
                        title="自动更新已暂停 · 12 分钟前"
                    />
                </Demo>
            </Section>

            <Section
                description="Input、Select、Switch、FieldRow"
                id="input"
                title="Input / Select / Switch"
            >
                <Demo
                    stage="column"
                    state="default · focus · disabled · error"
                    title="Text input"
                >
                    <Input aria-label="App ID" defaultValue="cli_a1f3c91d2" />
                    <Input
                        aria-label="App Secret"
                        data-pin="focus"
                        placeholder="App Secret"
                    />
                    <Input aria-label="禁用" defaultValue="只读" disabled />
                    <Input
                        aria-invalid="true"
                        aria-label="Cookie"
                        placeholder="Cookie"
                    />
                </Demo>
                <Demo
                    stage="column"
                    state="default · focus · disabled"
                    title="Select"
                >
                    <Select
                        aria-label="模型"
                        defaultValue="whisper"
                        options={MODELS}
                    />
                    <Select
                        aria-label="模型"
                        data-pin="focus"
                        defaultValue="whisper"
                        options={MODELS}
                    />
                    <Select
                        aria-label="模型"
                        defaultValue="off"
                        disabled
                        options={[{ label: "禁用", value: "off" }]}
                    />
                </Demo>
                <Demo state="off · on · focus · disabled" title="Toggle">
                    <Switch aria-label="关" />
                    <Switch aria-label="开" defaultChecked />
                    <Switch aria-label="焦点" data-pin="focus" />
                    <Switch aria-label="禁用" disabled />
                </Demo>
                <Demo stage="column" state="FieldRow" title="Field row" wide>
                    <FieldRow
                        description="飞书 Open Platform · 应用唯一标识"
                        htmlFor="demo-app-id"
                        name="APP_ID"
                    >
                        <Input defaultValue="cli_a1f3c91d2" id="demo-app-id" />
                    </FieldRow>
                    <FieldRow
                        description="用于换取 tenant_access_token"
                        htmlFor="demo-app-secret"
                        name="APP_SECRET"
                    >
                        <Input defaultValue="••••••••••" id="demo-app-secret" />
                    </FieldRow>
                    <FieldRow
                        description="默认 https://open.feishu.cn"
                        htmlFor="demo-base-url"
                        name="BASE_URL"
                    >
                        <Input
                            defaultValue="https://open.feishu.cn"
                            id="demo-base-url"
                        />
                    </FieldRow>
                </Demo>
            </Section>

            <Section description="分段切换" id="seg" title="SegmentedTabs">
                <Demo state="sm" title="Default · 2 options">
                    <SegmentedTabs
                        aria-label="分组方式"
                        items={MODES}
                        onValueChange={noop}
                        value="time"
                    />
                </Demo>
                <Demo state="md" title="3 options">
                    <SegmentedTabs
                        aria-label="详情"
                        items={PANES}
                        onValueChange={noop}
                        size="md"
                        value="speakers"
                    />
                </Demo>
                <Demo state="focus" title="Focus">
                    <SegmentedTabs
                        aria-label="分组方式"
                        getItemProps={(_, { active }) =>
                            active ? { "data-pin": "focus" } : {}
                        }
                        items={MODES}
                        onValueChange={noop}
                        value="time"
                    />
                </Demo>
                <Demo state="disabled" title="Disabled tab">
                    <SegmentedTabs
                        aria-label="分组方式"
                        items={[
                            { label: "时间", value: "time" },
                            { disabled: true, label: "标签", value: "tags" },
                        ]}
                        onValueChange={noop}
                        value="time"
                    />
                </Demo>
            </Section>

            <Section
                columns="wide"
                description="加载占位"
                id="skeleton"
                title="Skeleton"
            >
                <Demo
                    stage="canvas"
                    state="loading"
                    title="Recording list skeleton"
                >
                    <RecordingListSkeleton />
                </Demo>
                <Demo
                    stage="canvas"
                    state="loading"
                    title="Transcript skeleton"
                >
                    <TranscriptSkeleton label="正在载入逐字稿" />
                </Demo>
            </Section>
        </>
    );
}
