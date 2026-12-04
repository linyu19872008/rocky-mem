# ADR-0015：网页详情读取不进入主审计

- 状态：已采纳（2026-12-04）
- 相关：[get.go](../../internal/core/get.go)、[AuditPage.tsx](../../web/src/pages/AuditPage.tsx)、[docs/contract.md](../../docs/contract.md)

## 背景

`get` 曾对所有 caller 写 `read / mem_get`。Web 打开详情抽屉因此每次产生一条审计，
把 `write / verify / resolve` 等高价值事件挤出默认时间线；截图中的 100 条读取几乎
全部是同一用户反复查看条目。

Agent/MCP 的读取不同：`mem_context` / `mem_search` / `mem_get` 反映记忆是否被
实际检索/使用，是留存与效果评估的重要信号。

## 决策

1. `caller.Agent == "web"` 时，`get` 不写 `read / mem_get` audit；Agent、CLI、
   HTTP 非 Web caller 保持记录。
2. 历史 Web `get` 行不删除；`GET /api/v1/activity` 支持
   `exclude_web_views=1`，Audit 默认使用，并提供“包含网页浏览”开关。
3. Web 搜索/上下文仍按原策略记录；它们是明确检索行为，且 gaps 依赖搜索数据。
4. 不修改 `use_count` 语义；`get` 本来不 bump，Web 浏览不应影响使用排名。

## 后果

- Audit 默认恢复写/审/导入等信号；取证时仍可查看历史 Web 浏览。
- Agent/MCP 的读取审计契约不变。
- 若未来需要完整页面访问日志，应另建低噪声访问日志或聚合方案，而不是回退到
  主审计时间线。
