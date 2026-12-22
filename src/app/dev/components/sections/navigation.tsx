import { FileText, Mic } from "lucide-react";
import { FavoriteNavItem } from "@/components/business/favorite-nav-item";
import {
    FilterStack,
    type FilterStackNotice,
} from "@/components/business/filter-stack";
import {
    SourceRow,
    type SourceRowAction,
    type SourceRowState,
} from "@/components/business/source-row";
import { TagGlyph } from "@/components/icons/glyphs";
import { Demo, noop, Section } from "../demo";

const retry: SourceRowAction = {
    ariaLabel: "重试同步",
    kind: "retry",
    label: "重试",
    onRun: noop,
};

const SOURCES: {
    action?: SourceRowAction;
    count: number;
    label: string;
    provider: string;
    state: SourceRowState;
    title: string;
}[] = [
    {
        count: 112,
        label: "钉钉",
        provider: "dingtalk-a1",
        state: "connected-active",
        title: "connected-active",
    },
    {
        count: 48,
        label: "TicNote",
        provider: "ticnote",
        state: "connected-idle",
        title: "connected-idle",
    },
    {
        count: 41,
        label: "飞书妙记",
        provider: "feishu-minutes",
        state: "syncing",
        title: "syncing",
    },
    {
        action: retry,
        count: 23,
        label: "Plaud",
        provider: "plaud",
        state: "sync-error",
        title: "sync-error · with retry",
    },
    {
        action: {
            ariaLabel: "前往连接",
            kind: "connect",
            label: "连接",
            onRun: noop,
        },
        count: 0,
        label: "讯飞听见",
        provider: "iflyrec",
        state: "needs-setup",
        title: "needs-setup · with connect",
    },
    {
        count: 0,
        label: "飞书妙记",
        provider: "feishu-minutes",
        state: "no-results",
        title: "no-results",
    },
    {
        action: {
            ariaLabel: "重新登录",
            kind: "reauth",
            label: "重新登录",
            onRun: noop,
        },
        count: 0,
        label: "钉钉",
        provider: "dingtalk-a1",
        state: "expired",
        title: "expired · with re-auth",
    },
    {
        count: 0,
        label: "TicNote",
        provider: "ticnote",
        state: "disabled",
        title: "disabled",
    },
];

const STACKS: {
    label: string;
    notice?: FilterStackNotice;
    provider: string;
    from: string;
    title: string;
    total: number;
    visible: number;
}[] = [
    {
        from: "全部录音",
        label: "钉钉",
        provider: "dingtalk-a1",
        title: "Default · Stacked filter",
        total: 247,
        visible: 112,
    },
    {
        from: "全部录音",
        label: "Plaud",
        notice: {
            actionLabel: "重试同步",
            kind: "sync-error",
            message: "Plaud 同步失败 · 上次更新 2 小时前",
            onAction: noop,
        },
        provider: "plaud",
        title: "Sync-error banner",
        total: 247,
        visible: 23,
    },
    {
        from: "转写记录",
        label: "飞书妙记",
        notice: {
            actionLabel: "放宽筛选",
            kind: "no-results",
            message: "飞书妙记 内当前筛选下没有匹配项 · 共 41 条录音",
            onAction: noop,
        },
        provider: "feishu-minutes",
        title: "No-results banner",
        total: 41,
        visible: 0,
    },
    {
        from: "全部录音",
        label: "讯飞听见",
        notice: {
            actionLabel: "前往设置",
            kind: "needs-setup",
            message: "讯飞听见 尚未连接 · 完成设置后这里会出现你的录音",
            onAction: noop,
        },
        provider: "iflyrec",
        title: "Needs-setup banner",
        total: 0,
        visible: 0,
    },
];

export function NavigationSections() {
    return (
        <>
            <Section
                description="侧栏的收藏"
                id="favnav"
                title="FavoriteNavItem"
            >
                <Demo stage="sidebar" state="default" title="Default">
                    <FavoriteNavItem
                        count={112}
                        icon={<Mic />}
                        label="全部录音"
                        selected={false}
                    />
                </Demo>
                <Demo stage="sidebar" state="selected" title="Selected">
                    <FavoriteNavItem
                        count={112}
                        icon={<Mic />}
                        label="全部录音"
                        selected
                    />
                </Demo>
                <Demo stage="sidebar" state="hover" title="Hover">
                    <FavoriteNavItem
                        count={98}
                        data-pin="hover"
                        icon={<FileText />}
                        label="转写记录"
                        selected={false}
                    />
                </Demo>
                <Demo stage="sidebar" state="focus" title="Focus">
                    <FavoriteNavItem
                        count={5}
                        data-pin="focus"
                        icon={<TagGlyph />}
                        label="标签"
                        selected={false}
                    />
                </Demo>
                <Demo stage="sidebar" state="disabled" title="Disabled · empty">
                    <FavoriteNavItem
                        count={0}
                        disabled
                        icon={<TagGlyph />}
                        label="标签"
                        selected={false}
                    />
                </Demo>
            </Section>

            <Section
                description="侧栏的来源，八种状态"
                id="srcrow"
                title="SourceRow"
            >
                {SOURCES.map(({ state, title, ...source }) => (
                    <Demo
                        key={title}
                        stage="sidebar"
                        state={state}
                        title={title}
                    >
                        <SourceRow
                            {...source}
                            disabled={state === "disabled"}
                            selected={state === "connected-active"}
                            state={state}
                        />
                    </Demo>
                ))}
                <Demo
                    stage="sidebar"
                    state="hover · focus"
                    title="Hover / Focus"
                >
                    <SourceRow
                        count={48}
                        data-pin="hover"
                        label="TicNote"
                        provider="ticnote"
                        selected={false}
                        state="connected-idle"
                    />
                    <SourceRow
                        count={48}
                        data-pin="focus"
                        label="TicNote"
                        provider="ticnote"
                        selected={false}
                        state="connected-idle"
                    />
                </Demo>
                <Demo
                    stage="sidebar"
                    state="hover"
                    title="sync-error · retry revealed"
                >
                    <SourceRow
                        action={retry}
                        count={23}
                        data-pin="hover"
                        label="Plaud"
                        provider="plaud"
                        selected={false}
                        state="sync-error"
                    />
                </Demo>
            </Section>

            <Section
                columns="full"
                description="叠加筛选与来源提示"
                id="stack"
                title="FilterStack"
            >
                {STACKS.map(
                    ({
                        from,
                        label,
                        notice,
                        provider,
                        title,
                        total,
                        visible,
                    }) => (
                        <Demo
                            key={title}
                            stage="canvas"
                            state={notice?.kind ?? "default"}
                            title={title}
                        >
                            <FilterStack
                                clearLabel="清除来源筛选"
                                filterLabel="筛选"
                                from={from}
                                notice={notice}
                                onClear={noop}
                                shown={{ label: "显示", total, visible }}
                                value={{ label, provider }}
                            />
                        </Demo>
                    ),
                )}
            </Section>
        </>
    );
}
