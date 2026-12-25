# src/components/ui 分层指南

## 目录职责
基础 UI 原语，服务所有页面，必须保持无业务语义。

## 真实文件
- `alert.tsx`
- `badge.tsx`
- `banner.tsx`
- `button.tsx`
- `card.tsx`
- `choice-card.tsx`
- `confirm-dialog-panel.tsx`
- `confirm-dialog.tsx`
- `count-badge.tsx`
- `dialog.tsx`
- `dropdown-menu.tsx`
- `empty-state.tsx`
- `field-row.tsx`
- `field.tsx`
- `filter-chip.tsx`
- `icon-button.tsx`
- `input.tsx`
- `kbd.tsx`
- `label.tsx`
- `option-list.tsx`
- `option-row.tsx`
- `panel.tsx`
- `picker-group.tsx`
- `popover-dismissal.ts`
- `popover-footer.tsx`
- `popover-header.tsx`
- `popover.tsx`
- `progress.tsx`
- `round-button.tsx`
- `scrim.tsx`
- `segmented-control.tsx`
- `segmented-tabs.tsx`
- `select.tsx`
- `separator.tsx`
- `skeleton.tsx`
- `slider.tsx`
- `sonner.tsx`
- `spinner.tsx`
- `step-progress.tsx`
- `switch.tsx`
- `textarea.tsx`
- `use-held-value.ts`

## 下级入口
- 本层没有更深的已跟踪源码目录。

## 外观规则
- 颜色、圆角、阴影、字号、内边距只写在组件同名的 `*.module.css` 里，取值来自 `src/app/globals.css` 的 token。
- 需要不同样子时加有名字的 `variant` 或 `size`；页面只传排列、间距和宽度，不用 `className` 改外观。
- 每种状态都能由 props 渲染，并列在开发模式的 `/dev/components` 预览页。
- `src/tests/component-appearance-boundary.test.ts` 检查页面层；还没还原的文件列在其中的 `PENDING`，还原后移除。

## 可改范围
- 可以调整本目录真实文件和同级测试所覆盖的行为。
- 跨目录移动、公共类型变化、数据库结构变化、路由响应变化必须同步更新调用方和测试。
- 新增文件时优先放在最具体的叶子目录，并补充对应 AGENTS.md 指针或规则。

## 禁止事项
- 禁止提交真实 token、Cookie、HAR、私有录音、私有转写、数据库内容和未脱敏来源标识。
- 禁止把敏感或未脱敏材料写入公开 UI、公开文档、测试快照或注释。
- 禁止绕过认证、归属校验、公开错误映射和 provider 中立文案。

## 依赖方向
依赖方向必须遵守 src 根规则；更近目录的 AGENTS.md 可以收紧实现细节。

## 状态和数据流
状态和数据流应在本目录内保持单向、可追踪，并由测试覆盖关键分支。

## 测试要求
- 首选验证：就近运行相关 src/tests/*.test.ts；跨类型或跨模块时补跑 bun run type-check。
- 修改类型边界、路由响应或跨模块契约时，加跑 `bun run type-check`。
- 涉及公开文档、发布卫生或路径重排时，加跑公开残留和 secret 扫描。

## 内层覆盖条件
- 本文件只在 `src/components/ui/` 及其子目录内生效，子目录 AGENTS.md 可以收紧规则。
- 如果子目录需要放宽外层规则，必须写明目录范围、被放宽的规则、原因、验证命令和不外溢边界。
- 任何内层规则都不得放宽 secrets、私人录音、私人转写、破坏性 git 操作和公开泄漏红线。
