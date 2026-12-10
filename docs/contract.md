# Client contract

Any MCP client — Cursor, DeepSeek Harness, Claude Code, Codex, or a custom
agent — reaches the server over the same two surfaces: the REST API and MCP.
This page is the compatibility contract they may rely on. Anything not listed
here is an implementation detail. The current contract generation is **3**;
2 introduced the `provisional` write status below, and 3 tightens the MCP input
schemas and rejects the inert `team` scope.

## Versioning

`GET /api/v1/doctor` returns `contract`. The rules:

| Change | Contract |
|---|---|
| New endpoint, new tool, new optional field, new feature entry | unchanged (additive) |
| New error code | unchanged |
| Removing or renaming an endpoint, tool, or field; changing a field's type or meaning; changing a default that alters behaviour | **+1** |

A client must read `features` rather than infer capability from the release
string. A client that sees a `contract` above what it supports should degrade to
read-only rather than guess.

## Capability list

Every entry below is published in `doctor.features` and is asserted against this
page by a test, so the list cannot drift from the documentation.

| Feature | Surface | Meaning |
|---|---|---|
| `context` | `POST /api/v1/context` | standing memory pack for a working directory |
| `search` | `POST /api/v1/search` | budgeted, provenance-backed context pack |
| `get` | `POST /api/v1/get` | one entry with its evidence chain and neighbours |
| `remember` | `POST /api/v1/remember` | upsert a memory (current value per key) |
| `record` | `POST /api/v1/record` | append an experience claim (evidence required) |
| `feedback` | `POST /api/v1/feedback` | helpful / wrong / stale |
| `rate` | `POST /api/v1/rate` | 0.0–10.0 experience rating, one per agent |
| `browse` | `POST /api/v1/browse` | paginated listing for UIs |
| `review` | `POST /api/v1/review/*` | the provisional/contested review queue |
| `activity` | `GET /api/v1/activity` | append-only audit trail (agent, session, action); `until`/`action`/`agent`/`target_type`/`target_uid`/`q` filters plus `cursor` paging; `exclude_web_views=1` hides legacy web detail reads; search items add `detail_standing` / `detail_omitted` / `detail_truncated` beside matched/returned |
| `gaps` | `GET /api/v1/gaps` | zero-hit search queries for cold-start curation; `status=open\|resolved\|ignored`, `include_resolved=1`, and a `counts` breakdown; `POST /api/v1/gaps/resolve` records a resolve/ignore/reopen ruling with a required note; `resolve` also requires the covering experience `uid` |
| `map` | `GET /api/v1/map` | read-only fact map: entries, projects, tags, evidence counts, conflict pairs; no raw text |
| `analytics` | `GET /api/v1/analytics` | range-scoped aggregates for the statistics page: growth, searches and hit rate, review decisions, gap rulings and trust/tag breakdowns; aggregates only, no bodies or query text |
| `corpus` | `source` / `chunk` storage | long material returned in `## Background` |
| `conflict.resolve` | `POST /api/v1/review/resolve` | adjudicate a contested pair |
| `archive` | `POST /api/v1/archive` | soft-archive a memory or experience: kept in audit, dropped from retrieval |
| `mcp.stdio` | `rockymem mcp` | MCP over stdio |
| `mcp.streamable-http` | `POST /mcp` | MCP over Streamable HTTP, stateless |

## Tools

Seven MCP tools, identical on both transports:
`mem_context`, `mem_search`, `mem_get`, `mem_record`, `mem_remember`,
`mem_rate`, `mem_feedback`. Their names and required parameters are mirrored in
`skills/rocky-mem/tools.json` and checked against `internal/mcpserver` by
`scripts/check-skill-versions.mjs`.

Every tool publishes MCP `annotations`: `readOnlyHint` on `mem_context`,
`mem_search` and `mem_get`; `destructiveHint: false` on the writes;
`idempotentHint` on `mem_record`, `mem_remember` and `mem_rate`. Input schemas are
explicit: enums, ranges, defaults, `minItems` and `additionalProperties: false`
are in `tools/list`, and invalid values are rejected before the handler runs.

`mem_record` returns `status=published`, `provisional`, or `pending_review`.
Provisional means the entry is already indexed and searchable; it needs no
human approval to be used, and can be promoted to active by helpful
feedback from two distinct agents or by adding `applies_when` plus `confidence >= 0.6`.
`pending_review` is reserved for sensitive or evidence-exception cases.

The context pack keeps four fixed English headings — `## Preferences`,
`## Applies`, `## Do not use`, `## Background` — so clients and prompts can rely
on structure. The body stays in the language the entry was written in.

## Error codes

`{code, message, params}` with stable codes from `internal/errs/errs.go`;
`docs/error-codes.md` is the registry. Codes a client may branch on are the ones
listed there, never the message text.

## Auth

`Authorization: Bearer <token>` on every REST route and on `/mcp`. REST clients
that need caller attribution (audit, distinct-agent feedback) send
`X-Rocky-Agent` and optional `X-Rocky-Session`; MCP clients are attributed from
the initialize `clientInfo`. The token is
written next to the database (`<db-stem>.token`, mode 600) or under
`$ROCKYMEM_HOME/pg-<hash>/`. `ROCKYMEM_URL` and `ROCKYMEM_TOKEN` override
discovery for clients that cannot read those files.

## Compatibility notes

- `GET /api/v1/activity` gained `total`, `truncated`, and `next_cursor`
  (additive): `items` keeps its shape and meaning, and an older client that
  ignores the new fields still gets the newest page.
- `GET /api/v1/activity` items gained additive `detail_kind`, `detail_query`,
  `detail_matched` and `detail_returned` for read events. `detail` stays an
  internal payload; clients that need hit counts should read the derived
  fields. One tool call writes one audit row, so a zero-hit search is a
  `detail_kind: "search"` item with `detail_matched: 0`, not a second row.
- `GET /api/v1/analytics` is additive. It accepts `from`/`to` Unix seconds, optional `bucket=day|week|month` and `tz_offset` minutes; it returns a schema-versioned aggregate snapshot, time series and breakdowns. No raw bodies or query strings are returned. Web-view reads are excluded from retrieval metrics, and legacy search rows without hit counts are excluded from the hit-rate denominator.
- `GET /api/v1/activity` search items gained additive `detail_standing`,
  `detail_omitted` and `detail_truncated`. `detail_matched` is the direct query
  hit count; `detail_returned` is the number of items in the final context pack.
  A pack can be larger than hits because it includes standing context, or smaller
  because the token budget omitted items.
- `GET /api/v1/gaps` items gained additive `project`, `project_name`, `status`
  and `note`, plus a `counts` object (`open` / `resolved` / `ignored`) computed
  before filtering. Ruled gaps (`resolved` / `ignored`) are hidden by default;
  pass `include_resolved=1` or `status=…` to see them. A miss after the ruling
  reopens the gap, so the ruling cannot hide new evidence.
- `POST /api/v1/browse` accepts `kinds: ["source"]` (additive). The default kind
  set stays memory + experience, so a request without `kinds` is unchanged.
- `GET /mcp` and `DELETE /mcp` answer `405`: the HTTP transport is stateless and
  has no server-initiated notifications. Clients that probe with `GET` must fall
  back to `POST`.
- `kinds: ["chunk"]` is supported; asking for an unknown kind returns
  `ERR_FIELD_INVALID`.
- `mem_search` includes `proposed` entries by default (`include_proposed: true`)
  at reduced rank. A client that needs authoritative only must pass `false`.
