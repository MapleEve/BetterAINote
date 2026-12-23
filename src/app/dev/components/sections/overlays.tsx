import { Info } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import type { ActivityItemProps } from "@/components/business/activity-item";
import {
    ActivityPanel,
    type ActivityPanelProps,
} from "@/components/business/activity-panel";
import {
    AiRenamePanel,
    type AiRenamePanelProps,
} from "@/components/business/ai-rename-panel";
import {
    SearchPanel,
    type SearchPanelProps,
} from "@/components/business/search-panel";
import {
    type TagDraft,
    TagManagerPanel,
    type TagManagerPanelLabels,
    type TagManagerPanelProps,
} from "@/components/business/tag-manager-panel";
import { TitlebarSearchButton } from "@/components/business/window-titlebar";
import { BellGlyph } from "@/components/icons/glyphs";
import { Button } from "@/components/ui/button";
import { ConfirmDialogPanel } from "@/components/ui/confirm-dialog-panel";
import { IconButton } from "@/components/ui/icon-button";
import { PopoverSurface } from "@/components/ui/popover";
import { Demo, noop, Section } from "../demo";
import styles from "../gallery.module.css";
import { TAGS } from "./fixtures";

type Scope = "all" | "recording" | "speaker" | "tag" | "transcript";
type SearchDemo = SearchPanelProps<Scope>;

const SCOPES: SearchDemo["scopes"] = [
    { label: "全部", value: "all" },
    { label: "录音", value: "recording" },
    { label: "逐字稿", value: "transcript" },
    { label: "说话人", value: "speaker" },
    { label: "标签", value: "tag" },
];

const RESULTS: SearchDemo["groups"] = [
    {
        items: [
            {
                id: "r1",
                kind: "recording",
                meta: "钉钉 · 47:18 · 4 月 22 日",
                title: "产品周会 · Q2 priorities review",
                trailing: { time: "04-22", type: "open" },
            },
            {
                id: "r2",
                kind: "recording",
                meta: "TicNote · 33:42 · 4 月 21 日",
                title: "客服培训复盘 — 含周会跟进",
                trailing: { time: "04-21", type: "open" },
            },
        ],
        label: "录音",
        type: "recording",
    },
    {
        items: [
            {
                id: "t1",
                kind: "transcript",
                meta: "志远 · 产品周会 · 03:12 – 03:40",
                title: "「这次周会主要对齐 Q2 priorities…」",
                trailing: { time: "03:12", type: "open" },
            },
        ],
        label: "逐字稿",
        type: "transcript",
    },
    {
        items: [
            {
                id: "s1",
                kind: "speaker",
                meta: "4 段 · 出现在 2 条录音",
                title: "周会主持人",
                trailing: { label: "查看不可用", type: "none" },
            },
        ],
        label: "说话人",
        type: "speaker",
    },
    {
        items: [
            {
                id: "g1",
                kind: "tag",
                meta: "2 条录音",
                tag: { color: "purple", icon: "grid" },
                title: "产品周会",
                trailing: { label: "筛选", type: "filter" },
            },
        ],
        label: "标签",
        type: "tag",
    },
];

function SearchPreview({
    demo,
    query = "周会",
    ...props
}: Partial<SearchDemo> & { demo: string; state: SearchDemo["state"] }) {
    const [scope, setScope] = useState<Scope>("all");
    const [text, setText] = useState(query);
    return (
        <Demo stage="overlay" state={props.state} title={demo}>
            <PopoverSurface className={styles.search} padding="none">
                <SearchPanel<Scope>
                    activeIndex={0}
                    groups={[]}
                    idPrefix={`demo-${props.state}`}
                    labels={{
                        clear: "清空",
                        error: "检索失败 · 请稍后再试",
                        indexing: "正在重建本地搜索索引 · 2 / 5 来源完成",
                        loading: "检索中",
                        noQuery: "输入关键字搜索录音、转写片段、说话人或标签",
                        noResults: (
                            <>
                                没有找到与「<strong>{text}</strong>」相关的内容
                            </>
                        ),
                        placeholder: "搜索录音、转写、说话人、标签",
                        results: "搜索结果",
                        retry: "重试",
                        scope: "检索范围",
                        search: "搜索",
                    }}
                    onClear={() => setText("")}
                    onQueryChange={setText}
                    onRetry={noop}
                    onScopeChange={setScope}
                    onSelect={noop}
                    query={text}
                    scope={scope}
                    scopes={SCOPES}
                    {...props}
                />
            </PopoverSurface>
        </Demo>
    );
}

function notice(
    item: Pick<
        ActivityItemProps,
        "body" | "icon" | "time" | "title" | "tone"
    > & {
        action?: string;
        actionState?: "busy" | "done";
        opens?: boolean;
    },
) {
    const { action, actionState, opens, ...rest } = item;
    return {
        ...rest,
        action: action
            ? { label: action, onRun: noop, state: actionState ?? "idle" }
            : null,
        dismissLabel: `忽略 ${item.title}`,
        id: item.title,
        onDismiss: noop,
        onOpen: opens ? noop : undefined,
    } satisfies ActivityPanelProps["items"][number];
}

const IDLE: ActivityPanelProps["status"] = {
    action: "立即更新",
    busy: false,
    line: "自动更新 · 上次 12 分钟前",
    sub: "下次更新约 18 分钟后",
    tone: "ok",
};

const ACTIVITY: {
    count: string;
    demo: string;
    items: ActivityPanelProps["items"];
    status: ActivityPanelProps["status"];
}[] = [
    { count: "全部已处理", demo: "Panel · idle sync", items: [], status: IDLE },
    {
        count: "3 项待处理",
        demo: "Panel · syncing",
        items: [
            notice({
                action: "查看",
                body: "转写已完成，可在右侧查看新版本。",
                icon: "success",
                opens: true,
                time: "3 分钟前",
                title: "1:1 with Wenli",
                tone: "success",
            }),
            notice({
                action: "重试",
                body: "上次更新未完成，可能是网络中断。",
                icon: "error",
                time: "11 分钟前",
                title: "Plaud 同步失败",
                tone: "error",
            }),
            notice({
                action: "前往设置",
                body: "完成连接后这里会出现你的录音",
                icon: "settings",
                time: "2 小时前",
                title: "讯飞听见 需要设置",
                tone: "info",
            }),
        ],
        status: {
            action: "更新中",
            busy: true,
            line: "正在更新…",
            sub: "请稍候",
            tone: "syncing",
        },
    },
    {
        count: "1 项待处理",
        demo: "Worker down",
        items: [
            notice({
                action: "查看设置",
                body: "私有部署的 VoScript 工作器无法连通，新转写任务暂停加入。",
                icon: "server",
                time: "刚刚",
                title: "本地转写服务未响应",
                tone: "error",
            }),
        ],
        status: {
            ...IDLE,
            line: "本地转写服务未响应",
            sub: "检查 VoScript 工作器或重启 BetterAINote",
            tone: "error",
        },
    },
    {
        count: "2 项待处理",
        demo: "Queued tasks",
        items: [
            notice({
                action: "查看",
                body: "转写状态：排队中。",
                icon: "loading",
                opens: true,
                time: "刚刚",
                title: "客服培训复盘",
                tone: "loading",
            }),
            notice({
                action: "查看",
                body: "转写状态：排队中。",
                icon: "loading",
                opens: true,
                time: "3 分钟前",
                title: "设计评审 · 第 12 期",
                tone: "loading",
            }),
        ],
        status: IDLE,
    },
    {
        count: "2 项待处理",
        demo: "Partial-failed sync",
        items: [
            notice({
                action: "重试",
                body: "上次没有读取成功，可以重试。",
                icon: "error",
                time: "2 分钟前",
                title: "Plaud 同步失败",
                tone: "error",
            }),
            notice({
                action: "正在加入…",
                actionState: "busy",
                body: "服务暂时不可用，可重新加入队列。",
                icon: "warn",
                opens: true,
                time: "12 分钟前",
                title: "市场研究讨论 0410 · 转写失败",
                tone: "warn",
            }),
        ],
        status: {
            ...IDLE,
            line: "部分来源更新失败",
            sub: "2 个来源可重试",
            tone: "error",
        },
    },
];

const TAG_LABELS: TagManagerPanelLabels = {
    add: "添加",
    addAria: "添加标签",
    allTags: "全部标签",
    cancel: "取消",
    close: "关闭标签管理",
    color: "颜色",
    colors: {
        blue: "蓝",
        green: "翠",
        orange: "琥",
        purple: "紫",
        red: "玫",
        slate: "石",
    },
    deleteTag: "删除标签",
    editCatalog: "编辑",
    editTag: (name) => `编辑 ${name}`,
    emptyDescription: "在下方为这条录音创建第一个标签。",
    emptyTitle: "还没有任何标签",
    finishEditing: "完成",
    icon: "图标",
    icons: {
        book: "书籍",
        bulb: "灵感",
        clock: "时钟",
        dialog: "对话",
        file: "文件",
        flag: "旗帜",
        grid: "网格",
        heart: "爱心",
        mic: "麦克风",
        star: "星标",
        tag: "标签",
        user: "用户",
    },
    name: "标签名称",
    namePlaceholder: "新建标签…",
    newTag: "新建标签",
    noneSelected: "还没有为这条录音添加标签",
    removeTag: (name) => `移除 ${name}`,
    retry: "重试",
    save: "保存",
    saving: "正在保存标签",
    selected: "已选 · 2",
};

const CATALOG = [TAGS.weekly, TAGS.oneOnOne, TAGS.customer, TAGS.followUp];

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown
    ? Omit<T, K>
    : never;

function TagPreview({
    demo,
    name = "",
    ...props
}: {
    demo: string;
    name?: string;
} & Pick<TagManagerPanelProps, "error" | "pending"> &
    (
        | {
              available?: typeof CATALOG;
              editingCatalog?: boolean;
              view: "manage";
          }
        | { view: "edit" }
        | { view: "delete" }
    )) {
    const [draft, setDraft] = useState<TagDraft>({
        color: props.view === "edit" ? "blue" : "purple",
        icon: "grid",
        name,
    });
    const common: Omit<
        DistributiveOmit<TagManagerPanelProps, "view">,
        "title"
    > = {
        draft,
        error: props.error,
        labels: TAG_LABELS,
        maxNameLength: 40,
        onCancel: noop,
        onClose: noop,
        onDraftChange: (change) =>
            setDraft((current) => ({ ...current, ...change })),
        onSubmit: noop,
        pending: props.pending,
        submittable: Boolean(draft.name) || props.view === "delete",
    };
    return (
        <Demo stage="overlay" state={props.view} title={demo}>
            <PopoverSurface className={styles.tags} padding="none">
                {props.view === "manage" ? (
                    <TagManagerPanel
                        {...common}
                        available={props.available ?? CATALOG}
                        editingCatalog={props.editingCatalog ?? false}
                        onEditTag={noop}
                        onToggleEditing={noop}
                        onToggleTag={noop}
                        selected={[TAGS.weekly, TAGS.oneOnOne]}
                        title="管理标签"
                        view="manage"
                    />
                ) : props.view === "edit" ? (
                    <TagManagerPanel
                        {...common}
                        onDelete={noop}
                        title="编辑标签"
                        view="edit"
                    />
                ) : (
                    <TagManagerPanel
                        {...common}
                        deleteName="重要客户"
                        deleteText="将从 7 条录音上移除。标签本身会从所有录音和筛选中消失，无法撤销。"
                        title="删除标签 · 重要客户"
                        view="delete"
                    />
                )}
            </PopoverSurface>
        </Demo>
    );
}

const AI: (Partial<AiRenamePanelProps> & {
    demo: string;
    state: AiRenamePanelProps["state"];
})[] = [
    {
        demo: "Loading",
        message: "正在根据转写生成标题…",
        regenerate: { busy: true, label: "生成中…", onRun: noop },
        state: "loading",
    },
    {
        demo: "Preview-ready",
        message: "只会替换当前所选录音的标题。",
        state: "preview",
    },
    {
        demo: "Error",
        message: "这次没拿到结果，可能是转写太短或模型暂时不可用。",
        regenerate: { busy: false, label: "重试", onRun: noop },
        state: "error",
    },
    {
        demo: "Review",
        label: "复核确认",
        message: "确认无误后点击「应用」，将替换录音标题且不可一键撤销。",
        state: "review",
    },
    {
        demo: "Unavailable",
        hint: "前往设置 → AI 重命名服务以启用。",
        message: "AI 重命名服务尚未配置或暂时不可用。",
        state: "unavailable",
    },
];

const RETRANSCRIBE = {
    cancelLabel: "取消",
    confirmLabel: "确认重新转写",
    description: <p>新的逐字稿完成后会替换现在的；如果失败，保留现在的。</p>,
    details: [
        "已保存的说话人命名会保留；新结果的编号可能不同，请核对",
        "开启自动重命名时，标题也会换新，包括手动改过的",
        "来源的录音和逐字稿不变；开启标题回写时会写回新标题",
    ],
    onCancel: noop,
    onConfirm: noop,
    title: <h3>重新转写这条录音？</h3>,
};

const DELETE_LOCAL = {
    cancelLabel: "取消",
    confirmLabel: "永久删除",
    description: <p>这条录音在来源系统中已被删除，本地仅留存缓存副本。</p>,
    onCancel: noop,
    onConfirm: noop,
    title: <h3>删除本地副本？</h3>,
    warning: "删除后转写、标签与 AI 标题都会一并清除，且无法恢复。",
};

const TOASTS = [
    { demo: "Toast · success", show: () => toast.success("已保存") },
    { demo: "Toast · info", show: () => toast.info("转写已加入队列") },
    {
        demo: "Toast · error",
        show: () => toast.error("保存失败 · 请稍后再试"),
    },
];

export function OverlaySections() {
    return (
        <>
            <Section
                columns="wide"
                description="标题栏搜索、范围和分组结果"
                id="search"
                title="SearchPopover"
            >
                <Demo state="default" title="Trigger · collapsed">
                    <TitlebarSearchButton shortcut="⌘K">
                        搜索录音、转写、说话人、标签
                    </TitlebarSearchButton>
                    <TitlebarSearchButton data-pin="hover" shortcut="⌘K">
                        搜索录音、转写、说话人、标签
                    </TitlebarSearchButton>
                    <TitlebarSearchButton data-pin="focus" shortcut="⌘K">
                        搜索录音、转写、说话人、标签
                    </TitlebarSearchButton>
                </Demo>
                <SearchPreview
                    demo="Open · no-query"
                    query=""
                    state="no-query"
                />
                <SearchPreview demo="Open · loading" state="loading" />
                <SearchPreview
                    demo="Open · results"
                    groups={RESULTS}
                    state="results"
                />
                <SearchPreview
                    demo="Open · no-results"
                    query="xyzqq"
                    state="no-results"
                />
                <SearchPreview demo="Open · error" state="error" />
                <SearchPreview
                    demo="Open · indexing"
                    indexing={null}
                    state="indexing"
                />
            </Section>
            <Section
                columns="wide"
                description="转写和同步的动态"
                id="activity"
                title="ActivityItem"
            >
                <Demo
                    state="default / unread / 99+"
                    title="Trigger · badge counts"
                >
                    {[null, "3", "99+"].map((badge) => (
                        <IconButton
                            aria-label="通知"
                            badge={badge}
                            key={badge}
                            size="titlebar"
                        >
                            <BellGlyph />
                        </IconButton>
                    ))}
                </Demo>
                {ACTIVITY.map(({ demo, ...panel }) => (
                    <Demo
                        key={demo}
                        stage="overlay"
                        state={panel.status.tone}
                        title={demo}
                    >
                        <PopoverSurface
                            className={styles.activity}
                            padding="none"
                        >
                            <ActivityPanel
                                {...panel}
                                empty={{
                                    description:
                                        "来源同步与转写任务都在正常运行。",
                                    title: "没有新的动态",
                                }}
                                labels={{ close: "关闭", list: "最近动态" }}
                                onClose={noop}
                                onSync={noop}
                                title="最近动态"
                            />
                        </PopoverSurface>
                    </Demo>
                ))}
            </Section>
            <Section
                columns="wide"
                description="给一条录音加标签"
                id="tagmgr"
                title="TagManagerPopover"
            >
                <TagPreview demo="Default" view="manage" />
                <TagPreview
                    available={[]}
                    demo="Empty · no tags yet"
                    view="manage"
                />
                <TagPreview
                    demo="Saving · busy"
                    pending={{ submitting: false, tagId: TAGS.weekly.id }}
                    view="manage"
                />
                <TagPreview
                    demo="Error"
                    error={{
                        message: "保存失败 · 请稍后再试",
                        onRetry: noop,
                    }}
                    view="manage"
                />
                <TagPreview
                    demo="Create · color + icon picker"
                    name="季度规划"
                    view="edit"
                />
                <TagPreview
                    demo="Toggle · on/off per recording"
                    view="manage"
                />
                <TagPreview
                    demo="Catalogue · editing"
                    editingCatalog
                    view="manage"
                />
                <TagPreview demo="Remove · delete-confirm" view="delete" />
            </Section>
            <Section
                columns="wide"
                description="详情头的标题建议"
                id="airn"
                title="AIRenamePopover"
            >
                {AI.map(({ demo, ...panel }) => (
                    <Demo
                        key={demo}
                        stage="overlay"
                        state={panel.state}
                        title={demo}
                    >
                        <PopoverSurface
                            className={styles.airename}
                            padding="none"
                            surface="card"
                        >
                            <AiRenamePanel
                                apply={{
                                    busy: false,
                                    label: "应用",
                                    onRun: noop,
                                }}
                                cancel={{ label: "取消", onRun: noop }}
                                close={{ label: "关闭预览", onRun: noop }}
                                label="建议标题"
                                regenerate={{
                                    busy: false,
                                    label: "重新生成",
                                    onRun: noop,
                                }}
                                review={{
                                    newLabel: "新标题",
                                    oldLabel: "原标题",
                                    oldTitle: "产品周会 · Q2 priorities review",
                                }}
                                subtitle="仅本次预览，不会写回来源"
                                suggestion="Q2 产品策略对齐 · 产品周会 0422"
                                title="AI 标题预览"
                                {...panel}
                            />
                        </PopoverSurface>
                    </Demo>
                ))}
            </Section>
            <Section
                columns="wide"
                description="会丢东西的操作先确认"
                id="confirm"
                title="ConfirmDialog"
            >
                {[
                    { demo: "Re-transcribe", ...RETRANSCRIBE },
                    {
                        demo: "Delete local · upstream deleted",
                        ...DELETE_LOCAL,
                    },
                    { busy: true, demo: "Delete · busy", ...DELETE_LOCAL },
                    {
                        demo: "Delete · failed",
                        failure: "本地副本删除失败，请稍后重试。",
                        ...DELETE_LOCAL,
                        confirmLabel: "重试删除",
                    },
                ].map(({ demo, ...panel }) => (
                    <Demo
                        key={demo}
                        stage="canvas"
                        state="destructive"
                        title={demo}
                    >
                        <div className={styles.dialog}>
                            <ConfirmDialogPanel {...panel} />
                        </div>
                    </Demo>
                ))}
            </Section>
            <Section
                description="短暂提示，点按钮弹出"
                id="toast"
                title="Toast"
            >
                {TOASTS.map(({ demo, show }) => (
                    <Demo key={demo} state="2.6s" title={demo}>
                        <Button
                            data-toast={demo}
                            onClick={show}
                            size="sm"
                            variant="neutral"
                        >
                            <Info aria-hidden="true" />
                            弹出
                        </Button>
                    </Demo>
                ))}
            </Section>
        </>
    );
}
