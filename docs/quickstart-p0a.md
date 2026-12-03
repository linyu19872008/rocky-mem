# Quickstart (SQLite solo + daemon)

Proves the agent loop: **record, retrieve, inspect, and correct a lesson with
provenance**, with one exclusive writer when multiple agent windows are open.

## Build

```bash
make build
./bin/rockymem version   # 0.11.0
```

## Initialise and seed

```bash
export ROCKYMEM_HOME="$PWD/.local"
./scripts/seed-demo.sh
DSN="sqlite://$PWD/.local/rocky-mem.db"
./bin/rockymem --dsn "$DSN" search "ConfigMap rollout" --cwd "$PWD"
```

Demo experiences are written with `--scope global` so they stay visible regardless
of how `cwd` resolves `project_id`. Project rows that share the same git root are
coalesced on upsert (`local/…` → `github.com/…`).

## Prefer `serve` (multi-window)

```bash
make serve
# discovery files appear next to the DB:
#   .local/rocky-mem.addr
#   .local/rocky-mem.token   # stable across restarts (minted only if missing/empty)
#   .local/rocky-mem.lock
```

MCP and CLI with the same `--dsn` detect a healthy daemon and proxy over HTTP;
they do **not** open SQLite directly while serve holds the lock. To invalidate the
bearer: stop `serve`, restart it with `--rotate-token`, then reload the client.
If the daemon is down, `rockymem mcp` fails closed instead of taking the lock.

## Cursor MCP

With `ROCKYMEM_HOME="$PWD/.local"` exported, write a project-scoped entry:

```bash
./bin/rockymem connect --host cursor --scope project --write
# writes .cursor/mcp.json and keeps unrelated servers
```

1. `make build` and `./scripts/seed-demo.sh`.
2. `make serve` (leave it running).
3. Reload MCP: **Cursor Settings → MCP** → refresh `rocky-mem`.
4. Tools: `mem_context`, `mem_search`, `mem_get`, `mem_record`, `mem_remember`,
   `mem_feedback`.
5. Optional smoke without the Cursor UI: `make mcp-smoke`.

## Ops CLI

```bash
./bin/rockymem --dsn "$DSN" review list
./bin/rockymem --dsn "$DSN" reindex
./bin/rockymem --dsn "$DSN" export --format md
./bin/rockymem --dsn "$DSN" eval --min-recall 0.8
make verify-tier1
```

## Acceptance

1. `mem_record` with evidence returns `status=published` when quality gates pass.
2. `mem_search` returns a pack with `## Applies` / `## Do not use` and uids.
3. `mem_get` returns evidence; `feedback <uid> --outcome wrong --note "…"` demotes
   trust to `contested`.
4. With `make serve` up, a second `rockymem mcp` / CLI call does not take the DB
   lock.
5. `make verify-tier1` exits 0 (see `docs/tier1.md`).

PostgreSQL and team auth remain out of scope. The web SPA is available via
`make serve` (see `docs/web.md`).
