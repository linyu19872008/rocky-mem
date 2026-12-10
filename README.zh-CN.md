<div align="center">

<img src="assets/brand/icon-512.png" width="120" alt="Rocky，rocky-mem 吉祥物">

# rocky-mem

**面向编码 agent 的记忆与经验服务。** 本地优先，只做单人模式。

记忆是状态，经验是台账。一次调用，两者都能检索。

[![ci](https://github.com/linyu19872008/rocky-mem/actions/workflows/ci.yml/badge.svg)](https://github.com/linyu19872008/rocky-mem/actions/workflows/ci.yml)
[![release](https://img.shields.io/github/v/release/linyu19872008/rocky-mem?sort=semver)](https://github.com/linyu19872008/rocky-mem/releases)
[![license](https://img.shields.io/github/license/linyu19872008/rocky-mem)](LICENSE)
[![go](https://img.shields.io/github/go-mod/go-version/linyu19872008/rocky-mem)](go.mod)
[![skill](https://img.shields.io/npm/v/rocky-mem-skill?label=skill)](https://www.npmjs.com/package/rocky-mem-skill)

[设计文档](design/DESIGN.md) · [MCP 工具](docs/mcp-tools.md) · [文档索引](docs/README.md) · [English](README.md)

</div>

---

**v0.17.0 · contract 3 · schema 9。** 一个本地守护进程、七个 MCP 工具、内嵌 Web UI。
支持 SQLite 单人模式；PostgreSQL 是单用户替代存储，不是协作后端。

![知识库 — 内嵌 Web UI](assets/readme/library.png)

## 快速开始

```bash
# 1. 安装（二选一）
go install github.com/linyu19872008/rocky-mem/cmd/rockymem@latest
# 或下载 release 二进制并放进 PATH

# 2. 启动守护进程；首次启动会创建数据库
rockymem service install

# 3. 接入宿主（写入 ~/.cursor/mcp.json，保留其他 server）
rockymem connect --host cursor --write

# 4. 验证
rockymem env --json          # "reachable": true
```

浏览器打开 <http://127.0.0.1:7432>。Linux 下 `service install` 写 systemd user unit，
macOS 下写 launchd agent；想前台运行就直接用 `rockymem serve`。

macOS 从源码安装请用 `make install`：它会用稳定身份签名，并把运行目录移出
Desktop/Documents。替换未签名二进制后反复出现的 TCC 弹窗见
[docs/macos-tcc.md](docs/macos-tcc.md)。

DeepSeek Harness 用户安装
[`rocky-mem-dsh`](https://github.com/linyu19872008/rocky-mem-dsh) 插件：它注册
MCP server 与技能，并在会话启动时注入上下文。

## 用起来是什么样

agent 在会话开始时调用一次 `mem_context`：

```json
{ "cwd": "/Users/x/repo/service-a" }
```

在开始非平凡工作前调用 `mem_search`：

```json
{ "query": "滚动更新后配置丢失", "cwd": "/Users/x/repo/service-a" }
```

两者都返回有预算、分好段、带出处的上下文包：

```markdown
## Preferences
- Use pnpm; never npm (project · pinned · m_01J8Z…)

## Applies
### [pitfall] 滚动更新期间 ConfigMap 热更新会丢失
- Applies when: K8s + 文件挂载的 ConfigMap + 滚动窗口短于 60s
- Do: 给 Pod 模板加 checksum annotation 强制重建
- Do not apply when: 配置通过 ConfigMap API 直读，而非文件挂载
- Evidence: commit abc1234 (L2 · active · confidence 0.85 · e_01J9K…)

## Do not use
- 只跑 `kubectl rollout restart`：配置照样丢（试过，不行 · e_01JA…）
```

**「Do not use」这一段才是重点。** agent 很少因为不知道解法而失败，更多是因为在不适用的条件下用了它。

## 为什么做这个

每一次 agent 会话都从零开始。上一次的排查路径——试过哪些命令、为什么最后修好了、什么条件下又会失效——全部消失。留下来的只有一个 commit，记录**改了什么**，不记录**为什么**。

rocky-mem 保留**动作、结果、原因**这个三角，并让它一次调用就能被检索到。

## 两种知识

| | 记忆（memory） | 经验（experience） |
|---|---|---|
| 是什么 | 状态：偏好、事实、约束 | 台账：带适用条件的陈述 |
| 写入 | 按 `mem_key` upsert；`rev` CAS | 追加；证据必填 |
| 读取 | `## Preferences` | `## Applies` / `## Do not use` |
| 可信度 | 只有一个当前值 | `active` / `provisional` / `contested` / `stale` |

七个 MCP 工具，stdio 与 Streamable HTTP 完全一致：

| 工具 | 作用 | 宿主提示 |
|---|---|---|
| `mem_context` | 会话启动包 | 只读 |
| `mem_search` | 带出处的预算检索包 | 只读 |
| `mem_get` | 单条记录、证据链、版本 | 只读 |
| `mem_record` | 追加经验（证据必填） | 写，幂等 |
| `mem_remember` | upsert 常驻记忆 | 写，幂等 |
| `mem_rate` | 经验质量评分 0.0–10.0 | 写，按 agent 幂等 |
| `mem_feedback` | helpful / wrong / stale | 写，非幂等 |

每个工具都声明了 MCP 注解和显式输入 schema，宿主可以让只读工具自动执行、把写工具留在审批之后。完整契约见 [docs/mcp-tools.md](docs/mcp-tools.md)。

## 范围

0.x 支持**一台机器、一个人**。这是产品范围（[ADR-0007](design/adr/0007-solo-only-scope.md)），不是测试版的临时限制：一个守护进程、一个 SQLite 文件、一枚 token。

| | 单人（`sqlite://`）—— 支持 | 团队 —— 规划中，未实现 |
|---|---|---|
| 数据 | 本机一个文件 | — |
| 身份 | 一个隐式本地用户 | 用户 / 团队 / token 都还没有 |
| 备份 | `VACUUM INTO` 快照 | — |
| 启动 | `rockymem serve` | — |

`--dsn postgres://…` 能用，但它给你的是**用 PostgreSQL 存的单用户库**：没有鉴权、没有成员关系、没有并发写验证、没有备份。见 [docs/postgres.md](docs/postgres.md)。`team` scope 现在会返回 `ERR_SCOPE_FORBIDDEN`，而不是写一条读不回来的记录。

## 特性

**知识模型** —— 带稳定版本链的记忆；带可信度、冲突检测、证伪和只追加裁定的经验台账。

**检索** —— FTS5 trigram + 短查询 LIKE + zh→en 术语扩展；有预算的上下文包；语料片段硬上限放进 `## Background`，绝不挤掉经验。

**写入治理** —— agent 写入、人手写、文件投喂走同一条脱敏 / 去重 / 闸门管道；没有证据就不算发生；暂定条目立即可检索；审计记录客户端与 MCP 工具名（`audit.tool`）。

**接口** —— MCP（stdio + 无状态 Streamable HTTP `POST /mcp`，Bearer）；内嵌 React UI（知识地图为知识库默认视图、`?view=list` 查看列表；收件箱、审计、知识缺口、设置、两阶段投喂 docx/xlsx/PDF 文本层）；CLI 运维（`review`、`reindex`、`purge`、`export`、`backup`/`restore`、`eval`）；`service install` 支持 launchd 与 systemd。

**PostgreSQL 切片（已交付）** —— open、migrate、store、`pg_trgm` 检索；conformance 用 `ROCKYMEM_TEST_PG_DSN`。

**下一步** —— git/WU 时间线与向量（[design/DESIGN.md](design/DESIGN.md) §16.2）；`bench/` 的延迟数字目前仍是目标，不是测量值。

![审计 — 每次调用都能归因到客户端与工具](assets/readme/audit.png)

## 架构

```
MCP 客户端（Cursor / DSH / Claude Code / Codex / 自定义） ─┐
REST /api/v1 ─────────────────────────────────────────────┼─▶ daemon ─▶ ingest ─▶ store ─▶ SQLite / PostgreSQL
Web UI ───────────────────────────────────────────────────┘        retrieve ─▶ context pack
```

只有守护进程打开数据库。`rockymem mcp` 是严格 stdio 代理：守护进程不可达时直接失败，绝不自己拿库锁。Cursor 与 DSH 各自拉起自己的代理进程，但都指向同一个守护进程。

## 安装与运行

| 方式 | 命令 |
|---|---|
| Go（1.26+） | `go install github.com/linyu19872008/rocky-mem/cmd/rockymem@latest` |
| Release 二进制 | darwin / linux / windows × amd64 / arm64，附 `checksums.txt`；静态、CGO 关闭、内嵌 Web UI |
| 后台服务 | `rockymem service install`（launchd / systemd user unit） |
| 前台运行 | `rockymem serve` |
| 自定义状态目录 | `ROCKYMEM_HOME=/path rockymem service install --home /path` |
| 自定义 DB / 端口 | `rockymem serve --dsn sqlite:///path/rocky-mem.db --bind 127.0.0.1:7432` |

`serve` 启动时会创建并迁移数据库；`rockymem init` 只是把这件事显式做一遍。`rockymem env --json` 会打印解析后的 home、DSN、endpoint、token 文件与 MCP URL。

## 接入 agent

所有 MCP 客户端都走同一个 stdio 代理，因此不会把 bearer token 写进宿主配置：

| 宿主 | 命令 |
|---|---|
| Cursor | `rockymem connect --host cursor --write` |
| Claude Code | `rockymem connect --host claude-code --write` |
| Codex | `rockymem connect --host codex --write` |
| DSH | 安装 [`rocky-mem-dsh`](https://github.com/linyu19872008/rocky-mem-dsh) 插件 |
| 通用 | `rockymem connect --host generic` |

`--write` 是显式 opt-in，会创建 `.bak-<unix>` 备份并保留无关 server；不加 `--write` 只打印片段。Cursor / Claude Code 要项目级配置就加 `--scope project`。守护进程没起来时，`connect` 仍会写入配置，并提示你先 `rockymem serve`。

## 数据、备份、升级

| 平台 | 默认状态目录 |
|---|---|
| macOS | `~/Library/Application Support/rocky-mem` |
| Linux | `$XDG_DATA_HOME/rocky-mem` 或 `~/.local/share/rocky-mem` |
| Windows | `%APPDATA%\rocky-mem` |

以 `rockymem env --json` 为准。备份用 `rockymem backup --dir <dir> --retain 14`（`VACUUM INTO` 快照）；`restore` 会替换整个库，必须先停掉守护进程。轮换 bearer：删掉 `<state dir>/rocky-mem.token` 后重启守护进程。

**升级到 0.11.0：** 先备份，再重启 `serve`；schema 会自动从 5 迁到 6。contract 3 收紧了 MCP 输入 schema（非法枚举值在 handler 之前就被拒绝），`team` scope 现在会失败。见 [CHANGELOG.md](CHANGELOG.md)。

## 排障

- `rockymem env --json` 显示 `"reachable": false` —— 先看 `rockymem service status`，再 `rockymem service install` 或 `rockymem serve`。
- MCP 返回 401 —— token 在数据库旁边；重新跑 `rockymem connect`。绝不要让两个守护进程打开同一个 SQLite 文件。
- `database is locked` —— 一个库只能有一个 `serve`；MCP 客户端必须是代理，不能直接开库。
- pack 为空 —— 项目按 git remote 解析，不按路径前缀；传 `cwd`、先记一条经验，或换更宽的查询词。
- Web UI 空白 —— 守护进程启动时带了 `--no-web`，去掉后重启。
- 端口冲突 —— 改 `--bind`，然后重跑 `rockymem connect`。

## 设计规则

1. 两种知识、两张表——状态和陈述需要不同的写语义。
2. 没有证据就不算发生。
3. 检索返回上下文包，不是结果列表。
4. 核心只追加，索引可重建。
5. 规则优先，LLM 靠后；热路径里没有 LLM。
6. 可随时删除：单人模式就是一个目录。
7. 降级必须声明——FTS5 或 `pg_trgm` 不可用时 `doctor` 与界面会说；失败的 howto 也是一等条目。

## 明确不做

不做录屏与键鼠记录 · 不做托管 SaaS · 不做多租户隔离 · 不做生产力报表 · 不翻译你写的内容 · 不做通用笔记应用 · 不做图谱可视化 · 不支持 MySQL。被用于监控的系统一定会被绕过，而有偏的样本比没有数据更危险。

## 文档

| | |
|---|---|
| [docs/mcp-tools.md](docs/mcp-tools.md) | agent 侧契约：工具、schema、注解、错误 |
| [docs/contract.md](docs/contract.md) | 客户端兼容契约 |
| [docs/error-codes.md](docs/error-codes.md) | 稳定错误码表 |
| [docs/postgres.md](docs/postgres.md) | PostgreSQL DSN、`pg_trgm`、conformance |
| [docs/quickstart-p0a.md](docs/quickstart-p0a.md) | 可运行的仓库内快速开始 |
| [docs/tier0-adoption.md](docs/tier0-adoption.md) · [tier1](docs/tier1.md) · [tier2](docs/tier2.md) · [tier3](docs/tier3.md) | 验收门禁 |
| [docs/web.md](docs/web.md) | 内嵌 React SPA |
| [docs/ingest.md](docs/ingest.md) | 两阶段文件投喂 |
| [docs/backup.md](docs/backup.md) | 备份 / 恢复 / 保留 |
| [docs/i18n.md](docs/i18n.md) | 本地化与内容多语言 |
| [design/DESIGN.md](design/DESIGN.md) | 设计：目标、架构、取舍（中文） |
| [design/schema.md](design/schema.md) | 双方言 DDL 与检索契约（中文） |
| [design/adr/](design/adr/) | 不可逆决策记录（中文） |
| [skills/rocky-mem/](skills/rocky-mem/) | agent 技能规范源 |

## 给 agent 的技能包

本仓库同时发布 **`rocky-mem-skill`**（npm，0.2.0 / contract 3）：何时查台账、怎么读上下文包、什么写法会被拒绝。技能包与服务器同一个 tag 发布，CI 断言 `skills/rocky-mem/SKILL.md` 与 `npm/skill/package.json` 版本一致。

| 宿主 | 安装 |
|---|---|
| DeepSeek Harness | [`rocky-mem-dsh`](https://github.com/linyu19872008/rocky-mem-dsh) 插件 |
| Cursor | `npx rocky-mem-skill install --host cursor` |
| Claude Code | `npx rocky-mem-skill install --host claude-code` |
| Codex / 任意 AGENTS.md 宿主 | `npx rocky-mem-skill install --host codex` |

## 参与贡献

```bash
make build
./scripts/seed-demo.sh
make serve
make verify-tier1
```

请先读 [CONTRIBUTING.md](CONTRIBUTING.md)。schema 或查询的改动必须在同一个 PR 里同时落到两个方言目录。代码、注释、commit 与契约一律英文；设计文档中文。

## 许可

[Apache-2.0](LICENSE)，版权归各贡献者。
