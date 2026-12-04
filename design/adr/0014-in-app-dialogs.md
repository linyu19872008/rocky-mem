# ADR-0014：应用内 Dialog，禁止原生 confirm/prompt

- 状态：已采纳（2026-12-04）
- 相关：[ComposeSheet](../../web/src/components/ComposeSheet.tsx)、[DialogProvider](../../web/src/components/dialog/DialogProvider.tsx)、[docs/web.md](../../docs/web.md)

## 背景

关闭未保存的编辑、拒绝/归档、重建索引等流程曾直接使用 `window.confirm` / `window.prompt`。原生弹窗无法跟随明暗主题、不可键盘定制、不支持必填校验，并且在 Compose/Drawer 之上会破坏层级和焦点。

## 决策

1. 在 `App` 根部提供 `DialogProvider`，统一渲染 Portal、焦点陷阱、ESC、滚动锁和焦点恢复。
2. 业务侧只通过 `useDialog().confirm()` / `promptReason()` 调用，不直接使用浏览器弹窗。
3. 丢弃/拒绝/归档使用 `danger` 语义和红色确认；普通确认沿用蓝色操作按钮。
4. 未保存的 Compose 草稿写入 `sessionStorage`，导航/刷新后可恢复；不再使用 `beforeunload`。
5. CI 的 `check:dialogs` 扫描 `window.confirm/prompt/alert/beforeunload`，出现即失败。

## 后果

- 所有确认/理由输入有统一的可访问性与视觉语言。
- 硬关闭 tab 的浏览器提示由草稿恢复替代；不会出现原生弹窗。
- 新增确认流程必须复用 DialogProvider，不允许页面自建 modal。
