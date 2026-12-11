<div align="center">

<img src="assets/brand/icon-512.png" width="120" alt="Rocky, the rocky-mem mascot">

# rocky-mem

**A memory and experience service for coding agents.** Local-first, solo by design.

Memory is state. Experience is a ledger. Both are searchable in one call.

[![ci](https://github.com/linyu19872008/rocky-mem/actions/workflows/ci.yml/badge.svg)](https://github.com/linyu19872008/rocky-mem/actions/workflows/ci.yml)
[![release](https://img.shields.io/github/v/release/linyu19872008/rocky-mem?sort=semver)](https://github.com/linyu19872008/rocky-mem/releases)
[![license](https://img.shields.io/github/license/linyu19872008/rocky-mem)](LICENSE)
[![go](https://img.shields.io/github/go-mod/go-version/linyu19872008/rocky-mem)](go.mod)
[![skill](https://img.shields.io/npm/v/rocky-mem-skill?label=skill)](https://www.npmjs.com/package/rocky-mem-skill)

[Design](design/DESIGN.md) · [MCP tools](docs/mcp-tools.md) · [Docs](docs/README.md) · [中文](README.zh-CN.md)

</div>

---

**v0.17.1 · contract 3 · schema 9.** A local daemon, seven MCP tools, and an
embedded web UI. SQLite solo is supported; PostgreSQL is a single-user
alternative store, not a collaboration backend.

![Library — the embedded web UI](assets/readme/library-en.png)

## Quick start

```bash
# 1. install (pick one)
go install github.com/linyu19872008/rocky-mem/cmd/rockymem@latest
# or download a release binary and put it on PATH

# 2. start the daemon; the store is created on first start
rockymem service install

# 3. connect a host (writes ~/.cursor/mcp.json, keeps other servers)
rockymem connect --host cursor --write

# 4. verify
rockymem env --json          # "reachable": true
```

Open <http://127.0.0.1:7432> for the web UI. On Linux, `service install` writes
a systemd user unit; on macOS, a launchd agent. If you prefer a foreground
process, run `rockymem serve` instead.

macOS source installs should use `make install`, which signs the binary with a
stable identity and keeps runtime paths out of Desktop/Documents. See
[docs/macos-tcc.md](docs/macos-tcc.md) for the TCC prompt that can appear after
replacing an unsigned binary.

DeepSeek Harness users install the
[`rocky-mem-dsh`](https://github.com/linyu19872008/rocky-mem-dsh) bundle: it
registers the MCP server and skill and injects context at session start.

## What it looks like

An agent calls `mem_context` once at session start:

```json
{ "cwd": "/Users/x/repo/service-a" }
```

and `mem_search` before non-trivial work:

```json
{ "query": "config lost after rolling update", "cwd": "/Users/x/repo/service-a" }
```

Both return a budgeted, sectioned pack with provenance:

```markdown
## Preferences
- Use pnpm; never npm (project · pinned · m_01J8Z…)

## Applies
### [pitfall] ConfigMap hot-reload is lost during rolling updates
- Applies when: K8s + file-mounted ConfigMap + rollout faster than 60s
- Do: add a checksum annotation to the pod template to force recreation
- Do not apply when: config is read through the ConfigMap API, not a mounted file
- Evidence: commit abc1234 (L2 · active · confidence 0.85 · e_01J9K…)

## Do not use
- `kubectl rollout restart` alone: still loses config (tried, failed · e_01JA…)
```

The "Do not use" section is the point. Agents rarely fail from not knowing a fix;
they fail from applying it outside its conditions.

## Why

Every agent session starts from zero. Last session's debugging path — the
commands that failed, why the fix worked, when it stops working — is gone. What
survives is a commit, which records *what* changed and nothing about *why*.

rocky-mem keeps the triangle — **action, outcome, reason** — and makes it
retrievable in one call.

## Two kinds of knowledge

| | Memory | Experience |
|---|---|---|
| What | state: preference, fact, constraint | ledger: claim with conditions |
| Write | upsert by `mem_key`; `rev` CAS | append; evidence required |
| Read | `## Preferences` | `## Applies` / `## Do not use` |
| Trust | one current value | `active` / `provisional` / `contested` / `stale` |

Seven MCP tools, identical over stdio and Streamable HTTP:

| Tool | Does | Host hint |
|---|---|---|
| `mem_context` | session-start pack | read-only |
| `mem_search` | budgeted pack with provenance | read-only |
| `mem_get` | one entry, evidence chain, versions | read-only |
| `mem_record` | append an experience (evidence required) | write, idempotent |
| `mem_remember` | upsert a standing memory | write, idempotent |
| `mem_rate` | 0.0–10.0 experience quality score | write, idempotent per agent |
| `mem_feedback` | helpful / wrong / stale | write, not idempotent |

Each tool declares MCP annotations and an explicit input schema, so hosts can
auto-run the read tools and keep writes behind approval. The full contract is in
[docs/mcp-tools.md](docs/mcp-tools.md).

## Scope

0.x supports **one person on one machine**. That is the product scope
([ADR-0007](design/adr/0007-solo-only-scope.md)), not a beta limitation: one
daemon, one SQLite file, one token.

| | Solo (`sqlite://`) — supported | Team — planned, not implemented |
|---|---|---|
| Data | one file on your machine | — |
| Identity | one implicit local user | users / teams / tokens do not exist yet |
| Backup | `VACUUM INTO` snapshot | — |
| Started with | `rockymem serve` | — |

`--dsn postgres://…` works, but it is a **PostgreSQL-backed single-user store**:
no auth, no membership, no concurrent-writer validation, no backup. See
[docs/postgres.md](docs/postgres.md). The `team` scope is rejected with
`ERR_SCOPE_FORBIDDEN` instead of writing an unreadable row.

## Features

**Knowledge model** — versioned memory with stable lineages; an experience ledger
with trust states, conflict detection, falsification, and append-only rulings.

**Retrieval** — FTS5 trigram + short-query LIKE + zh→en term-map expansion;
budgeted packs; corpus passages capped in `## Background` so they never displace
lessons.

**Write governance** — one redaction/dedup/gating funnel for agent writes, human
notes, and file drops; evidence-or-nothing; provisional writes are searchable
immediately; the audit trail records the client and the MCP tool name (`audit.tool`).

**Interfaces** — MCP over stdio and stateless Streamable HTTP (`POST /mcp`,
Bearer); an embedded React UI with a fact-only knowledge map (Library default; `?view=list` for the list),
library, inbox, audit, gaps, settings, and two-phase ingest (docx/xlsx/PDF text
layer); CLI ops (`review`, `reindex`, `purge`, `export`, `backup`/`restore`,
`eval`); `service install` for launchd and systemd.

**PostgreSQL slice (shipped)** — open, migrate, store, `pg_trgm` search,
conformance via `ROCKYMEM_TEST_PG_DSN`.

**Next** — git/WU timeline and vectors ([design/DESIGN.md](design/DESIGN.md)
§16.2); `bench/` latency numbers are targets, not measurements yet.

![Audit — every call is attributable to a client and tool](assets/readme/audit-en.png)

## Architecture

```
MCP clients (Cursor / DSH / Claude Code / Codex / custom) ─┐
REST /api/v1 ─────────────────────────────────────────────┼─▶ daemon ─▶ ingest ─▶ store ─▶ SQLite / PostgreSQL
Web UI ───────────────────────────────────────────────────┘        retrieve ─▶ context pack
```

Only the daemon opens the database. `rockymem mcp` is a strict stdio proxy: it
fails closed when the daemon is down and never takes the store lock. Cursor and
DSH each spawn their own proxy process, and all of them point at the same daemon.

## Install & run

| Option | Command |
|---|---|
| Go (1.26+) | `go install github.com/linyu19872008/rocky-mem/cmd/rockymem@latest` |
| Release binary | darwin / linux / windows × amd64 / arm64, with `checksums.txt`; static, CGO disabled, web UI embedded |
| Background service | `rockymem service install` (launchd / systemd user unit) |
| Foreground | `rockymem serve` |
| Custom state | `ROCKYMEM_HOME=/path rockymem service install --home /path` |
| Custom DB / port | `rockymem serve --dsn sqlite:///path/rocky-mem.db --bind 127.0.0.1:7432` |

`serve` creates and migrates the store on start; `rockymem init` just does the
same explicitly. `rockymem env --json` prints the resolved home, DSN, endpoint,
token file, and MCP URLs.

## Connect your agent

Every MCP client uses the same stdio proxy, so no bearer token is written into
host config files:

| Host | Command |
|---|---|
| Cursor | `rockymem connect --host cursor --write` |
| Claude Code | `rockymem connect --host claude-code --write` |
| Codex | `rockymem connect --host codex --write` |
| DSH | install the [`rocky-mem-dsh`](https://github.com/linyu19872008/rocky-mem-dsh) bundle |
| generic | `rockymem connect --host generic` |

`--write` is opt-in, creates a `.bak-<unix>` backup, and preserves unrelated
servers; without it, `connect` prints the snippet. For a project-scoped Cursor
or Claude Code entry, add `--scope project`. If the daemon is down, `connect`
still writes the entry and tells you to start `rockymem serve`.

## Data, backup, upgrade

| Platform | Default state directory |
|---|---|
| macOS | `~/Library/Application Support/rocky-mem` |
| Linux | `$XDG_DATA_HOME/rocky-mem` or `~/.local/share/rocky-mem` |
| Windows | `%APPDATA%\rocky-mem` |

`rockymem env --json` is the source of truth. Back up with
`rockymem backup --dir <dir> --retain 14` (a `VACUUM INTO` snapshot); restore
replaces the store and requires the daemon to be stopped. Rotate the bearer by
deleting `<state dir>/rocky-mem.token` and restarting the daemon.

**Upgrading to 0.11.0:** back up first, then restart `serve`; the schema migrates
5 → 6 automatically. Contract 3 tightens the MCP input schemas (invalid enum
values are rejected before the handler) and `team` scope now fails. See
[CHANGELOG.md](CHANGELOG.md).

## Troubleshooting

- `rockymem env --json` shows `"reachable": false` — start the daemon with
  `rockymem service status`, then `rockymem service install` or `rockymem serve`.
- MCP returns 401 — the token lives beside the DB; re-run `rockymem connect`.
  Never point two daemons at the same SQLite file.
- `database is locked` — only one `serve` may own the store; MCP clients must be
  proxies, not direct DB openers.
- Empty pack — resolution is by git remote, not path prefix; pass `cwd`, record a
  first lesson, or search a broader term.
- Web UI blank — the daemon was started with `--no-web`; restart without it.
- Port collision — change `--bind`, then re-run `rockymem connect`.

## Design rules

1. Two kinds of knowledge, two tables — state and claims need different writes.
2. Evidence or it did not happen.
3. Retrieval returns a context pack, not a result list.
4. Append-only core, rebuildable indexes.
5. Rules first, LLM last; no LLM in the hot path.
6. Removable: solo mode is one directory.
7. Degradation is announced — if FTS5 or `pg_trgm` is unavailable, `doctor` and
   the UI say so; a failed howto is a first-class entry.

## Non-goals

Screen recording and keystroke capture · hosted SaaS · multi-tenant isolation ·
productivity reporting · translating your notes · a general-purpose note app ·
graph visualizations · MySQL. A store used for surveillance gets routed around,
and a biased sample is worse than no sample.

## Documentation

| | |
|---|---|
| [docs/mcp-tools.md](docs/mcp-tools.md) | Agent-facing contract: tools, schemas, annotations, errors |
| [docs/contract.md](docs/contract.md) | Client compatibility contract |
| [docs/error-codes.md](docs/error-codes.md) | Stable error registry |
| [docs/postgres.md](docs/postgres.md) | PostgreSQL DSN, `pg_trgm`, conformance |
| [docs/quickstart-p0a.md](docs/quickstart-p0a.md) | Runnable repo quickstart |
| [docs/tier0-adoption.md](docs/tier0-adoption.md) · [tier1](docs/tier1.md) · [tier2](docs/tier2.md) · [tier3](docs/tier3.md) | Verification gates |
| [docs/web.md](docs/web.md) | Embedded React SPA |
| [docs/ingest.md](docs/ingest.md) | Two-phase file ingest |
| [docs/backup.md](docs/backup.md) | Backup / restore / retain |
| [docs/i18n.md](docs/i18n.md) | Locale and multilingual content |
| [design/DESIGN.md](design/DESIGN.md) | Design: goals, architecture, trade-offs (Chinese) |
| [design/schema.md](design/schema.md) | Dual-dialect DDL and retrieval contract (Chinese) |
| [design/adr/](design/adr/) | Irreversible decisions (Chinese) |
| [skills/rocky-mem/](skills/rocky-mem/) | Portable agent skill source |

## The agent skill

This repository publishes **`rocky-mem-skill`** (npm, 0.2.0 / contract 3): when
to consult the ledger, how to read a pack, and which writes get rejected. It
ships from the same tag as the server, and CI asserts that
`skills/rocky-mem/SKILL.md` and `npm/skill/package.json` agree on the version.

| Host | Install |
|---|---|
| DeepSeek Harness | the [`rocky-mem-dsh`](https://github.com/linyu19872008/rocky-mem-dsh) bundle |
| Cursor | `npx rocky-mem-skill install --host cursor` |
| Claude Code | `npx rocky-mem-skill install --host claude-code` |
| Codex / any AGENTS.md host | `npx rocky-mem-skill install --host codex` |

## Contributing

```bash
make build
./scripts/seed-demo.sh
make serve
make verify-tier1
```

Read [CONTRIBUTING.md](CONTRIBUTING.md). A schema or query change must land in
both dialect directories in the same pull request. Code, comments, commits, and
contracts are English; design documents are Chinese.

## License

[Apache-2.0](LICENSE). Copyright is retained by contributors.
