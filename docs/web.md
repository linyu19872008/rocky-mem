# Web UI (SPA skeleton)

Solo `rockymem serve` embeds a Vite + React + FormatJS app (ADR-0005).

## Stack

| Piece | Choice |
|---|---|
| App | `web/` — TypeScript, Vite, React Router |
| i18n | `react-intl` + `web/locales/{en,zh-CN}.json` |
| Theme | CSS variables + `data-theme`; System / Light / Dark segmented control |
| Charts | Recharts in a lazy-loaded `/analytics` chunk; CSS tokens for all series colors |
| Shell | Left sidebar (grouped) + top bar (version, locale, theme, Local badge) |
| Embed | Build output → `internal/web/dist` via `go:embed` |
| Auth | HttpOnly cookie `rocky_mem_session` (same token as Bearer) |

UI strings are localized. **Stored entry bodies are never translated** (see [i18n.md](i18n.md)).

## Commands

```bash
make web      # pnpm install + i18n:check + vite build
make build    # make web && go build
make serve    # rebuild + exclusive writer; open logged URLs
```

Dev against a running serve:

```bash
make serve          # terminal 1
pnpm --dir web dev  # terminal 2 — proxies /api to :7432
```

## Layout

- **Top bar:** brand, **＋ New** (compose sheet), settings.
- **Side nav:** Analytics (`/analytics`) · Library (`/`) · Inbox (`/inbox`) · Audit (`/audit`) · Settings (`/settings`) — the three work intents from ADR-0010 plus a read-only metrics entry and a utility entry; the map is the Library default (`?view=list` for the list).
- **Page body:** `PageHeader` (title + actions) → optional filters → content.

## Routes

| Path | Status |
|---|---|
| `/` | Library, default **map** mode: one project per row, single-select project chips, card click opens the drawer. `?view=list` opens browse (`POST /api/v1/browse`) + ranked search (`POST /api/v1/search`) with master/detail. |
| `/m/{uid}` | Entry detail beside the list; deep linkable (evidence, conflict compare, history, archive) |
| `/inbox` | Conflicts + single contested entries + provisional entries + zero-hit gaps with status tabs (open/resolved/no-action); each open gap has a primary “record experience” action plus a menu for resolved/no-action, and recording from a gap closes it |
| `/audit` | Timeline / by session / by entry / misses; `GET /api/v1/activity` with range + filters |
| `/analytics` | Read-only aggregates: 7/30/90/custom range, knowledge growth, search quality, review throughput, gap flow, trust mix and top tags; `GET /api/v1/analytics` |
| `/settings` | Preferences / doctor / backup / reindex / L1 export |
| `/?compose=memory\|experience\|source` | Compose sheet; `source` is the two-phase ingest |

Old paths (`/library`, `/review`, `/overview`, `/activity`, `/gaps`, `/entry?uid=`, `/remember`, `/record`, `/ingest`) redirect client-side so bookmarks and terminal hints keep working.

Audit requests accept `since`, `until`, `action`, `agent`, `target_type`, `target_uid`, `q`, `cursor`, `limit`; responses add `total`, `truncated`, `next_cursor`. Read events also carry additive `detail_kind` / `detail_query` / `detail_matched` / `detail_returned` / `detail_standing` / `detail_omitted` / `detail_truncated` fields: one audit row per call, and a zero-hit search is `detail_matched === 0` rather than a second row. The list labels the pack size as “上下文包”, not “返回”, because a pack includes standing context and may be budget-truncated.

Analytics uses `GET /api/v1/analytics?from=&to=&bucket=&tz_offset=`. It returns only aggregates (no bodies or query text). The hit-rate denominator excludes legacy search rows without hit counts; those rows are reported in `meta.legacy_search_rows`. Web-view reads are excluded from retrieval metrics. The page is lazy-loaded so Recharts does not enter the Library bundle.

## Locale resolution

**Enum values are not data.** Trust, status, action, surface and review enums
must go through `intl.formatMessage` or `label()`. UIDs, queries, tags, project
names, paths and raw JSON are data and stay verbatim. A static
`check:enums` guard rejects raw `active/proposed/contested/stale/falsified/archived`
JSX text, hardcoded `confidence ${...}` and raw `... chunks` labels.

1. `?lang=`
2. Cookie `rocky_mem_locale`
3. `Accept-Language`
4. `en`

Server injects `window.__ROCKY_BOOT__={locale}` into `index.html` so the first paint matches.

## Theme

`localStorage.rocky_mem_theme` = `system` | `light` | `dark`. A tiny inline script in `index.html` applies the resolved theme before React mounts (no flash).

- **Dialogs:** never use native `window.confirm` / `window.prompt` / `window.alert`. Use `useDialog()` from `components/dialog/DialogProvider`; the CI `check:dialogs` guard enforces this.

- **Entry map link:** the drawer shows “Open in map” only when it is not already on the map (list, inbox, audit); a direct `/m/:uid` or a map-card drawer hides it.

- **Audit noise:** Web detail opens (`mem_get` from `agent=web`) are no longer written as read audit rows; legacy rows are hidden by default in Audit and can be shown with “Include web views”. Agent/MCP reads remain audited.
