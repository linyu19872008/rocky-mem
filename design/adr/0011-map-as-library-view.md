# ADR-0011：知识地图是 Library 的视图，不是第四个导航项

- 状态：已采纳（2026-12-04）
- 相关：[ADR-0010](0010-web-information-architecture.md)、[docs/web.md](../../docs/web.md)、[docs/contract.md](../../docs/contract.md)

## 背景

关系图能直观展示“经验—证据—标签—冲突”的结构。直觉方案是新增第四个侧边栏入口，但 ADR-0010 已明确“三个导航是上限；后续需求一律进页内切法或设置”。

## 决策

1. 地图作为 Library 的 `List | Map` 模式：`/?view=map`，Library 导航保持高亮。
2. Map 页右侧保留摘要 inspector；完整记录仍通过现有 `/m/:uid` 抽屉打开，避免第二套详情。
3. EntryDetail 增加 `Relations` 局部图，并提供 `Open in map`（`?view=map&focus=<uid>`）。
4. 新增只读 `GET /api/v1/map`：返回节点、标签、事实边、统计；不含 raw 原文与相似边。
5. 导航仍为 Library / Inbox / Audit 三项。

## 后果

- 不破坏三支柱 IA；地图可深链、可分享。
- 地图是探索模式，列表仍是默认模式。
- 后续若地图成为主意图，再以新 ADR 讨论第四入口。
