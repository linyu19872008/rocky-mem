# Web UI (SPA skeleton)

Solo `rockymem serve` embeds a Vite + React + FormatJS app (ADR-0005).

## Stack

| Piece | Choice |
|---|---|
| App | `web/` — TypeScript, Vite, React Router |
| i18n | `react-intl` + `web/locales/{en,zh-CN}.json` |
| Theme | CSS variables + `data-theme`; System / Light / Dark segmented control |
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
- **Side nav:** Library (`/`) · Inbox (`/inbox`) · Audit (`/audit`) — the three intents from [ADR-0010](../design/adr/0010-web-information-architecture.md). No fourth entry.
- **Page body:** `PageHeader` (title + actions) → optional filters → content.

## Routes

| Path | Status |
|---|---|
| `/` | Library: browse (`POST /api/v1/browse`) + ranked search (`POST /api/v1/search`), master/detail |
| `/m/{uid}` | Entry detail beside the list; deep linkable (evidence, conflict compare, history, archive) |
| `/inbox` | Conflicts + provisional entries + zero-hit gaps (`GET /api/v1/gaps`) |
| `/audit` | Timeline / by session / by entry / misses; `GET /api/v1/activity` with range + filters |
| `/settings` | Preferences / doctor / backup / reindex / L1 export |
| `/?compose=memory\|experience\|source` | Compose sheet; `source` is the two-phase ingest |

Old paths (`/library`, `/review`, `/overview`, `/activity`, `/gaps`, `/entry?uid=`, `/remember`, `/record`, `/ingest`) redirect client-side so bookmarks and terminal hints keep working.

Audit requests accept `since`, `until`, `action`, `agent`, `target_type`, `target_uid`, `q`, `cursor`, `limit`; responses add `total`, `truncated`, `next_cursor`.

## Locale resolution

1. `?lang=`
2. Cookie `rocky_mem_locale`
3. `Accept-Language`
4. `en`

Server injects `window.__ROCKY_BOOT__={locale}` into `index.html` so the first paint matches.

## Theme

`localStorage.rocky_mem_theme` = `system` | `light` | `dark`. A tiny inline script in `index.html` applies the resolved theme before React mounts (no flash).
