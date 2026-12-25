# src/features/dashboard 分层指南

## 目录职责
仪表盘工作台、搜索、列表和转写轮询。

## 真实文件
- `activity-actions.ts`
- `activity-dismissals.ts`
- `filter-state.ts`
- `recording-list-controller.ts`
- `recording-list-url-state.ts`
- `recording-list-view.ts`
- `response-error.ts`
- `retranscription-dismissals.ts`
- `retranscription-runs.ts`
- `retranscription-state.ts`
- `source-filter-state.ts`
- `source-report-data.ts`
- `sync-status.ts`
- `transcript-data.ts`
- `transcription-activity.ts`
- `translator.ts`
- `use-activity-dismissals.ts`
- `use-activity-focus.ts`
- `use-activity-notices.ts`
- `use-ai-rename.ts`
- `use-copy-actions.ts`
- `use-dashboard-data-sources.ts`
- `use-dashboard-overlays.ts`
- `use-dashboard-sync.ts`
- `use-detail-sheet.ts`
- `use-list-filters.ts`
- `use-list-reload.ts`
- `use-recording-address.ts`
- `use-recording-change.ts`
- `use-recording-list.ts`
- `use-recording-query.ts`
- `use-recording-rows.ts`
- `use-recording-tags.ts`
- `use-rename-title.ts`
- `use-sidebar-layout.ts`
- `use-source-report.ts`
- `use-source-rows.ts`
- `use-tag-filter-options.ts`
- `use-transcript-content.ts`
- `use-transcription-activity.ts`
- `use-transcription-jobs.ts`
- `workstation.tsx`

## 下级入口
- `src/features/dashboard/components/`

## 组织方式
- `workstation.tsx` 只做组合：取数据、接回调、排布。
- `use-*.ts` 各自管自己的状态和 effect，返回别人要用的数据和回调，按读者分组；不交出记账用的 ref，别的模块的数据通过有名字的方法写入（开关状态和 DOM ref 除外）；不做装下全部状态的 hook 或 context。
- 其余 `.ts` 是纯函数和类型，按主题放置，配单元测试。例外：`retranscription-runs.ts` 里同时有读它的 hook `useReplacedTranscript`。
- 组件自己声明需要的数据和回调类型，不用某个 hook 的返回类型当属性类型。
- effect 的先后由 hook 的调用顺序决定：同步状态要在录音列表之前，换录音的复位要在依赖它的加载之前。

## 可改范围
- 可以调整本目录真实文件和同级测试所覆盖的行为。
- 跨目录移动、公共类型变化、数据库结构变化、路由响应变化必须同步更新调用方和测试。
- 新增文件时优先放在最具体的叶子目录，并补充对应 AGENTS.md 指针或规则。

## 禁止事项
- 禁止提交真实 token、Cookie、HAR、私有录音、私有转写、数据库内容和未脱敏来源标识。
- 禁止把敏感或未脱敏材料写入公开 UI、公开文档、测试快照或注释。
- 禁止绕过认证、归属校验、公开错误映射和 provider 中立文案。

## 依赖方向
依赖方向是 feature 组件调用 src/services、src/lib 的公开客户端工具和 src/components/ui；禁止直接导入 src/server 或 src/db。

## 状态和数据流
状态和数据流从页面 props、store、hook 或 service 响应进入组件；本地交互状态留在组件或对应 store，不写入全局单例。

## 测试要求
- 首选验证：src/tests/dashboard-search-ui-regression.test.ts、src/tests/dashboard-transcription-polling.test.ts
- 修改类型边界、路由响应或跨模块契约时，加跑 `bun run type-check`。
- 涉及公开文档、发布卫生或路径重排时，加跑公开残留和 secret 扫描。

## 内层覆盖条件
- 本文件只在 `src/features/dashboard/` 及其子目录内生效，子目录 AGENTS.md 可以收紧规则。
- 如果子目录需要放宽外层规则，必须写明目录范围、被放宽的规则、原因、验证命令和不外溢边界。
- 任何内层规则都不得放宽 secrets、私人录音、私人转写、破坏性 git 操作和公开泄漏红线。
