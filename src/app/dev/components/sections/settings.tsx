import {
    CircleAlert,
    Cpu,
    Database,
    FileText,
    Info,
    Monitor,
    TriangleAlert,
    UserRound,
    X,
} from "lucide-react";
import type { ReactNode } from "react";
import {
    ProviderCard,
    type ProviderCardProps,
} from "@/components/business/provider-card";
import {
    ProviderDetailHeader,
    ProviderFields,
} from "@/components/business/provider-detail";
import {
    SaveStatus,
    SettingsActions,
    SettingsButton,
} from "@/components/business/settings-actions";
import { SettingsFrame } from "@/components/business/settings-frame";
import {
    SettingsDivider,
    SettingsPane,
    SettingsPaneSkeleton,
    SettingsSection,
} from "@/components/business/settings-pane";
import {
    SettingsRail,
    SettingsRailGroup,
    SettingsRailItem,
} from "@/components/business/settings-rail";
import { SetupCard, SetupNote } from "@/components/business/setup-card";
import { ShortcutList } from "@/components/business/shortcut-list";
import { SourceMark } from "@/components/business/source-mark";
import {
    SpeakerProfileList,
    SpeakerProfileListSkeleton,
    SpeakerProfileRow,
    type SpeakerProfileRowProps,
} from "@/components/business/speaker-profile-row";
import { SlidersGlyph, SparklePlusGlyph } from "@/components/icons/glyphs";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import {
    Card,
    CardAction,
    CardContent,
    CardDescription,
    CardFooter,
    CardHeader,
    CardTitle,
} from "@/components/ui/card";
import { ChoiceCard, ChoiceCardGroup } from "@/components/ui/choice-card";
import {
    Dialog,
    DialogBody,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import {
    Field,
    FieldContent,
    FieldDescription,
    FieldGroup,
    FieldLabel,
    FieldTitle,
} from "@/components/ui/field";
import { FieldNote, FieldRow, FieldValue } from "@/components/ui/field-row";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { OptionRow, OptionRowGroup } from "@/components/ui/option-row";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Select } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { StepProgress } from "@/components/ui/step-progress";
import { Textarea } from "@/components/ui/textarea";
import { Demo, noop, Section } from "../demo";

const CARDS: (Omit<ProviderCardProps, "selected"> & {
    demo: string;
    selected?: boolean;
    state: string;
})[] = [
    {
        demo: "connected · selected",
        hint: "最近更新 · 12 分钟前 · 112 条录音",
        name: "钉钉 闪记",
        provider: "dingtalk-a1",
        selected: true,
        state: "selected",
        status: { label: "已连接", tone: "ok" },
    },
    {
        demo: "syncing",
        hint: "正在同步 · 已读取 12 / 48",
        name: "TicNote",
        provider: "ticnote",
        state: "busy",
        status: { busy: true, label: "同步中", tone: "info" },
    },
    {
        demo: "error",
        hint: "上次同步失败 · 2 小时前",
        name: "Plaud 云端",
        provider: "plaud",
        state: "error",
        status: { label: "同步失败", tone: "err" },
    },
    {
        demo: "needs-setup",
        dimmed: true,
        hint: "待设置 · 两种接入方式",
        name: "飞书妙记",
        provider: "feishu-minutes",
        state: "dimmed",
        status: { label: "待设置", tone: "neu" },
    },
    {
        demo: "expired",
        dimmed: true,
        hint: "登录已过期",
        name: "讯飞听见",
        provider: "iflyrec",
        state: "dimmed",
        status: { label: "需要重新登录", tone: "warn" },
    },
    {
        demo: "disabled",
        disabled: true,
        hint: "已停用",
        name: "钉钉 闪记",
        provider: "dingtalk-a1",
        state: "disabled",
        status: { label: "已停用", tone: "neu" },
    },
    {
        demo: "connected · empty",
        hint: "已连接 · 还没有录音",
        name: "TicNote",
        provider: "ticnote",
        state: "0 条录音",
        status: { label: "已连接", tone: "ok" },
    },
];

const ROW_LABELS: SpeakerProfileRowProps["labels"] = {
    cancel: "取消",
    delete: "删除",
    deleteName: "删除说话人",
    name: "说话人名称",
    rename: "重命名",
    renameName: "重命名说话人",
    save: "保存",
};
const ROW: SpeakerProfileRowProps = {
    busy: false,
    detail: "声纹已就绪 · 14 个样本 · 出现在 14 条录音",
    disabled: false,
    inputId: "demo-profile-ready",
    labels: ROW_LABELS,
    linked: true,
    name: "志远",
    onDelete: noop,
    onRename: async () => true,
    status: "声纹已就绪",
};

const BANNERS = [
    { icon: <Info />, title: "选择适合你的登录方式", tone: "info" },
    { icon: <TriangleAlert />, title: "登录已过期", tone: "warn" },
    { icon: <CircleAlert />, title: "同步失败", tone: "err" },
] as const;

export function SettingsSections() {
    return (
        <>
            <Section
                columns="wide"
                description="设置的左栏"
                id="srail"
                title="SettingsRailItem"
            >
                <Demo
                    stage="canvas"
                    state="selected · hover · focus · disabled"
                    title="Default rail"
                >
                    <SettingsRail aria-label="设置">
                        <SettingsRailGroup label="转录服务">
                            <SettingsRailItem
                                icon={<FileText />}
                                label="转录设置"
                                selected
                            />
                            <SettingsRailItem
                                icon={<SparklePlusGlyph />}
                                label="AI 重命名服务"
                                selected={false}
                            />
                            <SettingsRailItem
                                data-pin="hover"
                                icon={<Cpu />}
                                label="VoScript 服务"
                                selected={false}
                            />
                        </SettingsRailGroup>
                        <SettingsRailGroup label="数据连接">
                            <SettingsRailItem
                                data-pin="focus"
                                icon={<Database />}
                                label="数据源"
                                selected={false}
                            />
                        </SettingsRailGroup>
                        <SettingsRailGroup label="应用界面">
                            <SettingsRailItem
                                icon={<Monitor />}
                                label="显示设置"
                                selected={false}
                            />
                            <SettingsRailItem
                                disabled
                                icon={<SlidersGlyph />}
                                label="杂项"
                                selected={false}
                            />
                        </SettingsRailGroup>
                    </SettingsRail>
                </Demo>
            </Section>

            <Section
                columns="wide"
                description="数据源列表里的来源"
                id="pcard"
                title="ProviderCard"
            >
                {CARDS.map(({ demo, selected = false, state, ...card }) => (
                    <Demo key={demo} stage="canvas" state={state} title={demo}>
                        <ProviderCard {...card} selected={selected} />
                    </Demo>
                ))}
                <Demo
                    stage="canvas"
                    state="hover · focus"
                    title="Hover · Focus"
                >
                    <ProviderCard
                        data-pin="hover"
                        hint="上次同步失败"
                        name="Plaud 云端"
                        provider="plaud"
                        selected={false}
                    />
                    <ProviderCard
                        data-pin="focus"
                        hint="还没有录音"
                        name="TicNote"
                        provider="ticnote"
                        selected={false}
                    />
                </Demo>
            </Section>

            <Section
                columns="full"
                description="来源详情"
                id="pdetail"
                title="ProviderDetail"
            >
                <Demo stage="canvas" state="needs-setup" title="来源详情">
                    <SettingsPane>
                        <ProviderDetailHeader
                            name="飞书妙记"
                            status={{ label: "待设置", tone: "neu" }}
                            summary="开放平台授权"
                        />
                        <ChoiceCardGroup
                            aria-label="登录方式"
                            onValueChange={noop}
                            value="open"
                        >
                            <ChoiceCard
                                badge="推荐"
                                badgeTone="accent"
                                description="使用企业应用的授权信息，可以导入录音。"
                                title="开放平台授权"
                                value="open"
                            />
                            <ChoiceCard
                                badge="个人"
                                description="使用个人网页登录信息，目前只能验证连接。"
                                title="网页登录信息"
                                value="web"
                            />
                        </ChoiceCardGroup>
                        <ProviderFields>
                            <FieldRow
                                description="开放平台的应用 ID"
                                htmlFor="demo-detail-app"
                                name="app_id"
                            >
                                <Input
                                    id="demo-detail-app"
                                    placeholder="cli_a1f3c91d2"
                                />
                            </FieldRow>
                            <FieldRow
                                description="已保存，粘贴新的即可替换"
                                htmlFor="demo-detail-secret"
                                name="app_secret"
                            >
                                <Input
                                    defaultValue="••••••••••"
                                    id="demo-detail-secret"
                                    masked
                                />
                            </FieldRow>
                            <FieldRow
                                description="浏览器登录后复制的内容"
                                htmlFor="demo-detail-cookie"
                                name="Cookie"
                            >
                                <Textarea
                                    id="demo-detail-cookie"
                                    placeholder="session=…"
                                    rows={3}
                                />
                            </FieldRow>
                        </ProviderFields>
                    </SettingsPane>
                </Demo>
                <Demo
                    stage="column"
                    state="info · warn · err"
                    title="Banner · detail"
                >
                    {BANNERS.map((banner) => (
                        <Banner
                            {...banner}
                            actions={
                                <SettingsButton variant="primary">
                                    重试同步
                                </SettingsButton>
                            }
                            description="上次没有读取成功，可以直接重试。"
                            key={banner.title}
                            variant="detail"
                        />
                    ))}
                </Demo>
                <Demo
                    stage="column"
                    state="idle · busy · saving · saved · error"
                    title="SettingsActions"
                >
                    <SettingsActions aria-label="默认">
                        <SettingsButton variant="primary">保存</SettingsButton>
                        <SettingsButton>测试连接</SettingsButton>
                        <SettingsButton variant="ghost-danger">
                            断开连接
                        </SettingsButton>
                    </SettingsActions>
                    <SettingsActions aria-label="保存中">
                        <SettingsButton busy disabled variant="primary">
                            保存
                        </SettingsButton>
                        <SettingsButton busy disabled>
                            正在测试…
                        </SettingsButton>
                        <SaveStatus state="saving">保存中</SaveStatus>
                    </SettingsActions>
                    <SettingsActions aria-label="已保存">
                        <SettingsButton variant="primary">保存</SettingsButton>
                        <SaveStatus state="saved">已保存</SaveStatus>
                    </SettingsActions>
                    <SettingsActions aria-label="保存失败">
                        <SettingsButton variant="primary">保存</SettingsButton>
                        <SaveStatus state="error">保存失败</SaveStatus>
                    </SettingsActions>
                </Demo>
                <Demo stage="column" state="hint" title="EmptyState · hint">
                    <EmptyState
                        description="录制后会在下次同步时出现在录音列表里。"
                        title="这个来源还没有录音"
                        variant="hint"
                    />
                </Demo>
            </Section>

            <Section
                columns="full"
                description="已保存的说话人"
                id="profiles"
                title="SpeakerProfileRow"
            >
                <Demo
                    stage="column"
                    state="ready · no voiceprint · editing · saving"
                    title="SpeakerProfileRow"
                >
                    <SpeakerProfileList aria-label="说话人">
                        <SpeakerProfileRow {...ROW} />
                        <SpeakerProfileRow
                            {...ROW}
                            detail="仅显示名 · 还没有声纹样本 · 出现在 6 条录音"
                            inputId="demo-profile-none"
                            linked={false}
                            name="兆和"
                            status="无声纹"
                        />
                        <SpeakerProfileRow
                            {...ROW}
                            defaultDraft="文丽"
                            inputId="demo-profile-edit"
                            name="文丽"
                        />
                        <SpeakerProfileRow
                            {...ROW}
                            busy
                            defaultDraft="文丽"
                            inputId="demo-profile-busy"
                            name="文丽"
                        />
                    </SpeakerProfileList>
                </Demo>
                <Demo stage="column" state="loading" title="加载">
                    <SpeakerProfileListSkeleton label="正在加载说话人档案" />
                </Demo>
                <Demo stage="column" state="empty · error" title="空与失败">
                    <EmptyState
                        description="在「说话人审阅」里给一段语音命名就会出现在这里。"
                        icon={<UserRound />}
                        title="还没有保存的说话人"
                        variant="inset"
                    />
                    <EmptyState
                        actions={<SettingsButton>重试</SettingsButton>}
                        description="VoScript 没有响应。"
                        icon={<CircleAlert />}
                        title="未能读取说话人档案"
                        tone="danger"
                        variant="inset"
                    />
                </Demo>
            </Section>

            <Section
                columns="wide"
                description="首次引导的卡片"
                id="setup"
                title="SetupCard"
            >
                <Demo
                    stage="canvas"
                    state="selected · default · focus · disabled"
                    title="上手 / Onboarding · 4 步"
                >
                    <SetupCard
                        description="只记录你的偏好。所有已连接的来源都会照常同步。"
                        progress={
                            <StepProgress
                                aria-label="上手步骤"
                                current={1}
                                onStepChange={noop}
                                steps={["一", "二", "三", "四"]}
                            />
                        }
                        title="第 2 步 · 选一个默认转写来源"
                    >
                        <OptionRowGroup
                            aria-label="默认转写来源"
                            onValueChange={noop}
                            value="dingtalk-a1"
                        >
                            {(
                                [
                                    ["dingtalk-a1", "钉钉 闪记 · 已连接"],
                                    ["ticnote", "TicNote · 已连接"],
                                    ["plaud", "Plaud · 已连接"],
                                    ["feishu-minutes", "飞书妙记 · 未连接"],
                                ] as const
                            ).map(([provider, label]) => (
                                <OptionRow
                                    data-pin={
                                        provider === "plaud"
                                            ? "focus"
                                            : undefined
                                    }
                                    disabled={provider === "feishu-minutes"}
                                    key={provider}
                                    media={
                                        <SourceMark
                                            provider={provider}
                                            size="row"
                                        />
                                    }
                                    value={provider}
                                >
                                    {label}
                                </OptionRow>
                            ))}
                        </OptionRowGroup>
                        <SetupNote>未连接的来源不能选。</SetupNote>
                        <SettingsActions aria-label="操作" className="mt-3.5">
                            <SettingsButton>返回</SettingsButton>
                            <SettingsButton>跳过</SettingsButton>
                            <SettingsButton variant="primary">
                                下一步
                            </SettingsButton>
                        </SettingsActions>
                    </SetupCard>
                </Demo>
            </Section>

            <Section
                columns="full"
                description="设置行、分段选择、快捷键、分区骨架"
                id="setctl"
                title="Settings controls"
            >
                <Demo stage="column" state="setting · error" title="设置行">
                    <SettingsSection
                        description="跟随系统，或选择固定主题。"
                        headingId="demo-settings-section"
                        title="主题与外观"
                    >
                        <FieldRow
                            description="深色 / 浅色 / 跟随系统"
                            name="主题"
                            variant="setting"
                        >
                            <SegmentedControl
                                aria-label="主题"
                                onValueChange={noop}
                                options={[
                                    { label: "自动", value: "system" },
                                    { label: "浅色", value: "light" },
                                    { label: "深色", value: "dark" },
                                ]}
                                value="light"
                            />
                        </FieldRow>
                        <FieldRow
                            description="0 为自动"
                            error="不能为负数"
                            htmlFor="demo-min-speakers"
                            name="最少说话人数"
                            variant="setting"
                        >
                            <Input
                                aria-invalid="true"
                                className="w-[187px]"
                                defaultValue="-1"
                                id="demo-min-speakers"
                                type="number"
                            />
                            <FieldNote>人</FieldNote>
                        </FieldRow>
                        <FieldRow name="授权" variant="setting">
                            <FieldValue>访问凭证</FieldValue>
                        </FieldRow>
                    </SettingsSection>
                    <Banner
                        description="填好下面字段并保存后会自动重试。"
                        icon={<CircleAlert />}
                        title="VoScript 当前不可用"
                        variant="notice"
                    />
                    <SegmentedControl
                        aria-label="停用"
                        disabled
                        onValueChange={noop}
                        options={[
                            { label: "宽松", value: "comfy" },
                            { label: "紧凑", value: "compact" },
                        ]}
                        value="comfy"
                    />
                    <ShortcutList
                        items={[
                            { keys: "Space", label: "播放 / 暂停" },
                            { keys: "←", label: "后退 5 秒" },
                        ]}
                    />
                    <IconButton aria-label="关闭" size="dialog">
                        <X />
                    </IconButton>
                </Demo>
                <Demo stage="canvas" state="loading" title="分区骨架">
                    <SettingsPaneSkeleton label="正在加载设置" />
                </Demo>
            </Section>

            <Section
                columns="full"
                description="弹窗外壳、设置框架与基础容器"
                id="shells"
                title="Dialog · SettingsFrame · containers"
            >
                <Demo state="closed · open sm · open lg" title="Dialog">
                    <Dialog>
                        <DialogTrigger asChild>
                            <Button>打开 sm</Button>
                        </DialogTrigger>
                        <DialogContent>
                            <DialogHeader>
                                <DialogTitle>删除这位说话人？</DialogTitle>
                            </DialogHeader>
                            <DialogBody>
                                <DialogDescription>
                                    已有录音中的说话人标注不会自动重写。
                                </DialogDescription>
                            </DialogBody>
                            <DialogFooter>
                                <DialogClose asChild>
                                    <Button variant="glass">取消</Button>
                                </DialogClose>
                                <DialogClose asChild>
                                    <Button variant="danger">删除</Button>
                                </DialogClose>
                            </DialogFooter>
                        </DialogContent>
                    </Dialog>
                    <Dialog>
                        <DialogTrigger asChild>
                            <Button>打开 lg</Button>
                        </DialogTrigger>
                        <DialogContent aria-describedby={undefined} size="lg">
                            <DialogTitle className="sr-only">设置</DialogTitle>
                            <FrameDemo
                                actions={
                                    <DialogClose asChild>
                                        <IconButton
                                            aria-label="关闭"
                                            size="dialog"
                                        >
                                            <X />
                                        </IconButton>
                                    </DialogClose>
                                }
                            />
                        </DialogContent>
                    </Dialog>
                </Demo>
                <Demo stage="canvas" state="default" title="SettingsFrame">
                    <div className="flex h-[360px] w-full flex-col">
                        <FrameDemo />
                    </div>
                </Demo>
                <Demo
                    stage="column"
                    state="default · destructive · warningSoft · compact · spacious · centered"
                    title="Alert"
                >
                    <Alert>
                        <Info aria-hidden="true" />
                        <AlertTitle>正在使用本机设置</AlertTitle>
                        <AlertDescription>
                            修改后只影响这台设备。
                        </AlertDescription>
                    </Alert>
                    <Alert layout="inline" variant="destructive">
                        <CircleAlert aria-hidden="true" />
                        <AlertTitle className="flex-1">重命名失败</AlertTitle>
                        <SettingsButton>重试</SettingsButton>
                    </Alert>
                    <Alert
                        density="compact"
                        layout="inline"
                        variant="warningSoft"
                    >
                        <AlertDescription>来源没有返回摘要。</AlertDescription>
                    </Alert>
                    <Alert
                        density="spacious"
                        layout="centered"
                        variant="destructive"
                    >
                        <CircleAlert aria-hidden="true" />
                        <AlertTitle>无法读取来源详情</AlertTitle>
                        <AlertDescription>来源暂时不可用。</AlertDescription>
                    </Alert>
                </Demo>
                <Demo stage="column" state="default · no padding" title="Card">
                    <Card>
                        <CardHeader>
                            <CardTitle>卡片标题</CardTitle>
                            <CardDescription>一句说明</CardDescription>
                            <CardAction>
                                <SettingsButton>操作</SettingsButton>
                            </CardAction>
                        </CardHeader>
                        <CardContent>内容</CardContent>
                        <CardFooter>页脚</CardFooter>
                    </Card>
                    <Card hasNoPadding>
                        <CardContent>没有上下内边距</CardContent>
                    </Card>
                </Demo>
                <Demo
                    stage="column"
                    state="vertical · horizontal · invalid"
                    title="Field · Label"
                >
                    <FieldGroup>
                        <Field>
                            <FieldLabel htmlFor="demo-field-name">
                                显示名称
                            </FieldLabel>
                            <Input id="demo-field-name" placeholder="Alex" />
                            <FieldDescription>会显示在转写里</FieldDescription>
                        </Field>
                        <Field orientation="horizontal">
                            <FieldContent>
                                <FieldTitle>自动转写</FieldTitle>
                                <FieldDescription>
                                    同步后自动排队
                                </FieldDescription>
                            </FieldContent>
                            <SettingsButton>修改</SettingsButton>
                        </Field>
                        <Field data-invalid="true">
                            <FieldTitle>服务地址</FieldTitle>
                            <Input
                                aria-invalid="true"
                                aria-label="服务地址"
                                defaultValue="voscript"
                            />
                            <FieldDescription>
                                需要 http(s):// 开头
                            </FieldDescription>
                        </Field>
                    </FieldGroup>
                    <Label htmlFor="demo-field-name">单独的标签</Label>
                </Demo>
                <Demo
                    stage="column"
                    state="horizontal · vertical"
                    title="Separator"
                >
                    <Separator />
                    <div className="flex h-6 items-center gap-3">
                        <span>左</span>
                        <Separator orientation="vertical" />
                        <span>右</span>
                    </div>
                    <SettingsDivider />
                </Demo>
            </Section>
        </>
    );
}

function FrameDemo({ actions }: { actions?: ReactNode }) {
    return (
        <SettingsFrame
            actions={actions}
            badge={<Monitor />}
            compactNavigation={
                <Select
                    aria-label="设置分区"
                    onValueChange={noop}
                    options={[{ label: "转录", value: "transcription" }]}
                    value="transcription"
                />
            }
            navigation={
                <SettingsRail aria-label="设置分区">
                    <SettingsRailGroup label="转录服务">
                        <SettingsRailItem
                            icon={<FileText />}
                            label="转录"
                            selected
                        />
                        <SettingsRailItem
                            icon={<Cpu />}
                            label="VoScript"
                            selected={false}
                        />
                    </SettingsRailGroup>
                </SettingsRail>
            }
            subtitle="单用户 · 自托管"
            title="本地部署"
        >
            <SettingsPane title="转录">
                <FieldRow
                    description="同步后自动排队"
                    name="自动转写"
                    variant="setting"
                >
                    <FieldValue>已开启</FieldValue>
                </FieldRow>
            </SettingsPane>
        </SettingsFrame>
    );
}
