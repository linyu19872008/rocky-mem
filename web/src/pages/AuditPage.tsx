import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { FormattedMessage, useIntl } from "react-intl";
import { apiGet, formatApiError, isAbortError } from "../lib/api";
import { activityDetail, label } from "../lib/labels";
import {
  actorFamily,
  actorFamilyLabel,
  relativeTime,
  surfaceLabel,
  targetLabel,
  targetTypeLabel,
  type ActivityItem,
} from "../lib/activity";
import { ActivityDrawer } from "../components/ActivityDrawer";
import { useOpenEntry } from "../lib/navigation";
import { Button } from "../components/Button";
import { Icon } from "../components/Icon";
import { RefreshButton } from "../components/RefreshButton";
import { InfoHint } from "../components/InfoHint";

type ActivityResp = {
  items: ActivityItem[];
  total?: number;
  truncated?: boolean;
  next_cursor?: string;
};

type Gap = {
  query: string;
  count: number;
  last_seen: number;
  status?: string;
  note?: string;
  project_name?: string;
};
type View = "timeline" | "sessions" | "objects" | "gaps";
type Range = 1 | 7 | 30 | 90;

const RANGES: { days: Range; key: string }[] = [
  { days: 1, key: "audit.range.today" },
  { days: 7, key: "audit.range.7d" },
  { days: 30, key: "audit.range.30d" },
  { days: 90, key: "audit.range.90d" },
];

const ACTIONS = ["read", "write", "update", "verify", "reject", "resolve", "archive", "backup", "export", "purge"];
const TARGETS = ["memory", "experience", "source", "chunk", "pack", "store", "meta"];

function dayKey(intl: ReturnType<typeof useIntl>, ts: number): string {
  const d = new Date(ts * 1000);
  const date = new Intl.DateTimeFormat(intl.locale, { month: "long", day: "numeric" }).format(d);
  const weekday = new Intl.DateTimeFormat(intl.locale, { weekday: "short" }).format(d);
  return `${date} · ${weekday}`;
}

function actorIcon(family?: string | null): "user" | "bot" | "globe" {
  if (family === "web") return "user";
  if (family === "dsh" || family === "mcp" || family === "system") return "bot";
  return "globe";
}

function SearchSummary({ item }: { item: ActivityItem }) {
  const intl = useIntl();
  const matched = item.detail_matched;
  const returned = item.detail_returned;
  if (item.detail_kind !== "search" || typeof matched !== "number" || typeof returned !== "number") {
    return <span className="a-summary">{activityDetail(intl, item)}</span>;
  }
  const query = item.detail_query || "";
  return (
    <span className="a-summary search-summary">
      <span className="a-query">
        <span className="a-query-prefix">
          {intl.formatMessage({ id: matched === 0 ? "activity.summary.zero" : "activity.summary.search" })}
        </span>
        {query ? ` ${query}` : null}
      </span>
      <span className="a-counts">
        {matched > 0 ? (
          <>
            <span className="a-count-hit">
              {intl.formatMessage({ id: "activity.summary.hit" }, { count: matched })}
            </span>
            <span className="a-count-sep" aria-hidden="true">·</span>
          </>
        ) : null}
        <span className="a-count-pack">
          {intl.formatMessage({ id: "activity.summary.pack" }, { count: returned })}
        </span>
      </span>
    </span>
  );
}

export function AuditPage() {
  const intl = useIntl();
  const [params] = useSearchParams();
  const initialView = params.get("view");
  const [view, setView] = useState<View>(
    initialView === "gaps" || initialView === "sessions" || initialView === "objects" ? initialView : "timeline",
  );
  const [days, setDays] = useState<Range>(30);
  const [custom, setCustom] = useState(false);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [action, setAction] = useState("all");
  const [actor, setActor] = useState("");
  const [surface, setSurface] = useState("");
  const [target, setTarget] = useState("all");
  const [text, setText] = useState("");
  const [appliedText, setAppliedText] = useState("");
  const [showWebViews, setShowWebViews] = useState(false);

  const [items, setItems] = useState<ActivityItem[]>([]);
  const [total, setTotal] = useState(0);
  const [nextCursor, setNextCursor] = useState("");
  const [truncated, setTruncated] = useState(false);
  const [busy, setBusy] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [err, setErr] = useState("");
  const [selected, setSelected] = useState<ActivityItem | null>(null);
  const [gaps, setGaps] = useState<Gap[]>([]);
  const [reloadKey, setReloadKey] = useState(0);
  const openEntry = useOpenEntry();

  useEffect(() => {
    const timer = window.setTimeout(() => setAppliedText(text.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [text]);

  const since = useMemo(() => {
    if (custom && from) {
      const t = new Date(`${from}T00:00:00`).getTime();
      if (!Number.isNaN(t)) return Math.floor(t / 1000);
    }
    return Math.floor(Date.now() / 1000) - days * 86400;
  }, [custom, from, days]);

  const until = useMemo(() => {
    if (custom && to) {
      const t = new Date(`${to}T23:59:59`).getTime();
      if (!Number.isNaN(t)) return Math.floor(t / 1000);
    }
    return 0;
  }, [custom, to]);

  function buildQuery(cursor?: string) {
    const p = new URLSearchParams({ since: String(since), limit: "100" });
    if (until) p.set("until", String(until));
    if (action !== "all") p.set("action", action);
    if (actor) {
      const agents = actorFamilies.get(actor);
      p.set("agents", agents && agents.size ? [...agents].join(",") : actor);
    }
    if (surface) p.set("surfaces", surface);
    if (target !== "all") p.set("target_type", target);
    if (appliedText) p.set("q", appliedText);
    if (!showWebViews) p.set("exclude_web_views", "1");
    if (cursor) p.set("cursor", cursor);
    return p.toString();
  }

  useEffect(() => {
    let alive = true;
    const controller = new AbortController();
    setBusy(true);
    setErr("");
    apiGet<ActivityResp>(`/api/v1/activity?${buildQuery()}`, controller.signal)
      .then((data) => {
        if (!alive) return;
        const list = data.items || [];
        setItems(list);
        setTotal(typeof data.total === "number" ? data.total : list.length);
        setNextCursor(data.next_cursor || "");
        setTruncated(Boolean(data.truncated));
      })
      .catch((ex) => {
        if (!alive || isAbortError(ex)) return;
        setErr(formatApiError(intl, ex));
        setItems([]);
        setTotal(0);
        setNextCursor("");
      })
      .finally(() => {
        if (alive) {
          setBusy(false);
          setRefreshing(false);
        }
      });
    return () => {
      alive = false;
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [since, until, action, actor, target, appliedText, showWebViews, reloadKey, intl]);

  useEffect(() => {
    if (view !== "gaps") return;
    let alive = true;
    const controller = new AbortController();
    apiGet<{ items: Gap[] }>(`/api/v1/gaps?since=${since}&limit=100&include_resolved=1`, controller.signal)
      .then((out) => {
        if (alive) setGaps(out.items || []);
      })
      .catch((ex) => {
        if (alive && !isAbortError(ex)) setGaps([]);
      });
    return () => {
      alive = false;
      controller.abort();
    };
  }, [view, since]);

  const loadMore = useCallback(async () => {
    if (!nextCursor || busy) return;
    setBusy(true);
    try {
      const data = await apiGet<ActivityResp>(`/api/v1/activity?${buildQuery(nextCursor)}`);
      setItems((prev) => [...prev, ...(data.items || [])]);
      setNextCursor(data.next_cursor || "");
      setTruncated(Boolean(data.truncated));
    } catch (ex) {
      setErr(formatApiError(intl, ex));
    } finally {
      setBusy(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nextCursor, busy, since, until, action, actor, target, appliedText, showWebViews, intl]);

  const summary = useMemo(() => {
    const out = { reads: 0, writes: 0, reviews: 0, imports: 0, searches: 0, misses: 0 };
    for (const item of items) {
      if (item.action === "read") out.reads += 1;
      if (item.action === "write" || item.action === "update") out.writes += 1;
      if (item.action === "verify" || item.action === "reject" || item.action === "resolve") out.reviews += 1;
      if (item.target_type === "source" && item.action === "write") out.imports += 1;
      // Zero-hit is a property of a search, not a separate event: count the
      // search once and the miss as a subset of it.
      const detail = item.detail || "";
      const isSearch =
        item.detail_kind === "search" ||
        detail.startsWith("mem_search:") ||
        detail.startsWith("search_miss:");
      if (isSearch) {
        out.searches += 1;
        const miss =
          item.detail_kind === "search" || detail.startsWith("mem_search:")
            ? item.detail_matched === 0
            : detail.startsWith("search_miss:");
        if (miss) out.misses += 1;
      }
    }
    return out;
  }, [items]);

  const actorFamilies = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const item of items) {
      const family = actorFamily(item.agent);
      if (!map.has(family)) map.set(family, new Set());
      if (item.agent) map.get(family)!.add(item.agent);
    }
    return map;
  }, [items]);

  const surfaces = useMemo(() => {
    const seen = new Set<string>();
    for (const item of items) if (item.surface) seen.add(item.surface);
    return [...seen].sort();
  }, [items]);

  const timeline = useMemo(() => {
    const map = new Map<string, ActivityItem[]>();
    for (const item of items) {
      const key = dayKey(intl, item.ts);
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(item);
    }
    return [...map.entries()];
  }, [items, intl]);

  const sessions = useMemo(() => {
    const map = new Map<string, { agent: string; start: number; end: number; items: ActivityItem[] }>();
    for (const item of items) {
      const key = item.session_id || `${item.agent || "?"}#${Math.floor(item.ts / 1800)}`;
      const cur = map.get(key) || { agent: item.agent || "", start: item.ts, end: item.ts, items: [] };
      cur.start = Math.min(cur.start, item.ts);
      cur.end = Math.max(cur.end, item.ts);
      cur.items.push(item);
      map.set(key, cur);
    }
    return [...map.entries()].sort((a, b) => b[1].end - a[1].end);
  }, [items]);

  const objects = useMemo(() => {
    const map = new Map<string, ActivityItem[]>();
    for (const item of items) {
      const uid = (item.target_uid || "").trim();
      if (!uid) continue;
      if (!map.has(uid)) map.set(uid, []);
      map.get(uid)!.push(item);
    }
    return [...map.entries()].sort((a, b) => (b[1][0]?.ts || 0) - (a[1][0]?.ts || 0));
  }, [items]);

  const hasFilters = action !== "all" || actor !== "" || target !== "all" || appliedText !== "" || custom || showWebViews;

  function reset() {
    setAction("all");
    setActor("");
    setTarget("all");
    setText("");
    setAppliedText("");
    setCustom(false);
    setFrom("");
    setTo("");
    setDays(30);
    setShowWebViews(false);
  }

  function renderTarget(item: ActivityItem) {
    const labelText = targetLabel(intl, item);
    const typeText = targetTypeLabel(intl, item);
    const uid = (item.target_uid || "").trim();
    if (item.target_type === "pack" || !uid) {
      return <span className="kind">{labelText}</span>;
    }
    return (
      <>
        {typeText ? <span className="kind">{typeText}</span> : null}
        <button
          type="button"
          className="a-target-link"
          title={`${intl.formatMessage({ id: "audit.openEntry" })}: ${labelText}`}
          aria-label={`${intl.formatMessage({ id: "audit.openEntry" })}: ${labelText}`}
          onClick={(e) => {
            e.stopPropagation();
            openEntry(uid);
          }}
        >
          <span className="a-target-uid mono">{labelText}</span>
          <span className="a-target-open"><FormattedMessage id="audit.openEntry" /></span>
        </button>
      </>
    );
  }

  function renderRow(item: ActivityItem) {
    return (
      <div
        className="audit-row"
        key={item.id}
        role="button"
        tabIndex={0}
        onClick={() => setSelected(item)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            setSelected(item);
          }
        }}
      >
        <span className="a-time">
          <span>
            {new Date(item.ts * 1000).toLocaleTimeString(intl.locale, { hour12: false })}
          </span>
          <span>{relativeTime(intl, item.ts)}</span>
        </span>
        <span className="a-actor">
          <Icon name={actorIcon(actorFamily(item.agent))} size={14} />
          <span>{actorFamilyLabel(intl, actorFamily(item.agent))}</span>
        </span>
        <span className={`a-action ${item.action}`}>
          <span className="dot" />
          {label(intl, "activityAction", item.action)}
        </span>
        <span className="a-target">{renderTarget(item)}</span>
        <SearchSummary item={item} />
        <span className="a-open">
          <Icon name="chevronRight" size={14} />
        </span>
      </div>
    );
  }

  return (
    <>
      <div className="page-head">
        <div>
          <div className="page-title-row">
            <h1 className="page-title">
              <FormattedMessage id="nav.audit" />
            </h1>
            <InfoHint>
              <p><FormattedMessage id="audit.subtitle" /></p>
              <p><FormattedMessage id="gaps.auditNote" /></p>
            </InfoHint>
          </div>
        </div>
        <div className="head-actions">
          <RefreshButton
            busy={busy}
            spinning={refreshing}
            label={intl.formatMessage({ id: "activity.refresh" })}
            onClick={() => {
              setRefreshing(true);
              setReloadKey((k) => k + 1);
            }}
          />
        </div>
      </div>

      <div className="audit-filters">
        <div className="segmented" role="tablist">
          {RANGES.map((r) => (
            <button
              key={r.days}
              type="button"
              role="tab"
              aria-selected={!custom && days === r.days}
              className={!custom && days === r.days ? "active" : ""}
              onClick={() => {
                setCustom(false);
                setDays(r.days);
              }}
            >
              <FormattedMessage id={r.key} />
            </button>
          ))}
          <button
            type="button"
            role="tab"
            aria-selected={custom}
            className={custom ? "active" : ""}
            onClick={() => setCustom(true)}
          >
            <FormattedMessage id="audit.range.custom" />
          </button>
        </div>
        {custom ? (
          <div className="audit-dates">
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label={intl.formatMessage({ id: "audit.range.from" })} />
            <span className="faint">→</span>
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label={intl.formatMessage({ id: "audit.range.to" })} />
          </div>
        ) : null}

        <label className="select-wrap">
          <select className="select" value={action} onChange={(e) => setAction(e.target.value)} aria-label={intl.formatMessage({ id: "activity.filter.action" })}>
            <option value="all">{intl.formatMessage({ id: "activity.filter.allActions" })}</option>
            {ACTIONS.map((a) => (
              <option key={a} value={a}>
                {label(intl, "activityAction", a)}
              </option>
            ))}
          </select>
          <Icon name="chevronDown" size={13} />
        </label>
        <label className="select-wrap">
          <select className="select" value={target} onChange={(e) => setTarget(e.target.value)} aria-label={intl.formatMessage({ id: "activity.filter.target" })}>
            <option value="all">{intl.formatMessage({ id: "activity.filter.allTargets" })}</option>
            {TARGETS.map((t) => (
              <option key={t} value={t}>
                {label(intl, "kind", t)}
              </option>
            ))}
          </select>
          <Icon name="chevronDown" size={13} />
        </label>
        <label className="select-wrap">
          <select className="select" value={actor} onChange={(e) => setActor(e.target.value)} aria-label={intl.formatMessage({ id: "audit.filter.actor" })}>
            <option value="">{intl.formatMessage({ id: "activity.filter.allClients" })}</option>
            {[...actorFamilies.keys()].sort().map((family) => (
              <option key={family} value={family}>
                {actorFamilyLabel(intl, family)}
              </option>
            ))}
          </select>
          <Icon name="chevronDown" size={13} />
        </label>
        <label className="select-wrap">
          <select className="select" value={surface} onChange={(e) => setSurface(e.target.value)} aria-label={intl.formatMessage({ id: "activity.surface" })}>
            <option value="">{intl.formatMessage({ id: "audit.filter.surface" })}</option>
            {surfaces.map((s) => (
              <option key={s} value={s}>
                {surfaceLabel(intl, s)}
              </option>
            ))}
          </select>
          <Icon name="chevronDown" size={13} />
        </label>

        <div className="inline-field" style={{ width: 240 }}>
          <Icon name="search" size={15} />
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={intl.formatMessage({ id: "activity.filter.placeholder" })}
            aria-label={intl.formatMessage({ id: "activity.filter.placeholder" })}
          />
        </div>
        <label className="audit-web-toggle">
          <input type="checkbox" checked={showWebViews} onChange={(e) => setShowWebViews(e.target.checked)} />
          <FormattedMessage id="audit.filter.webViews" />
        </label>
        {hasFilters ? (
          <button type="button" className="btn btn-ghost sm" style={{ marginInlineStart: "auto" }} onClick={reset}>
            <FormattedMessage id="activity.filter.clear" />
          </button>
        ) : null}
      </div>

      <div className="stats">
        <span className="stat">
          <FormattedMessage id="audit.stat.reads" /> <b>{summary.reads}</b>
        </span>
        <span className="stat">
          <FormattedMessage id="audit.stat.writes" /> <b>{summary.writes}</b>
        </span>
        <span className="stat">
          <FormattedMessage id="audit.stat.reviews" /> <b>{summary.reviews}</b>
        </span>
        <span className="stat">
          <FormattedMessage id="audit.stat.imports" /> <b>{summary.imports}</b>
        </span>
        <span className="stat">
          <FormattedMessage id="audit.stat.searches" /> <b>{summary.searches}</b>
        </span>
        <span className={`stat ${summary.misses > 0 ? "miss" : ""}`}>
          <FormattedMessage id="audit.stat.misses" /> <b>{summary.misses}</b>
        </span>
        <span className="scope">
          <FormattedMessage id="audit.loaded" values={{ shown: items.length, total }} />
        </span>
      </div>

      <div className="views" role="tablist">
        {(["timeline", "sessions", "objects", "gaps"] as const).map((v) => (
          <button
            key={v}
            type="button"
            role="tab"
            aria-selected={view === v}
            className={`view-tab ${view === v ? "active" : ""}`}
            onClick={() => setView(v)}
          >
            <FormattedMessage id={`audit.view.${v}`} />
          </button>
        ))}
      </div>

      {err ? <p className="err">{err}</p> : null}

      {view === "timeline" || view === "sessions" || view === "objects" ? (
        <div className="audit-table">
          <div className="table-head">
            <span>
              <FormattedMessage id="audit.col.time" />
            </span>
            <span>
              <FormattedMessage id="audit.col.actor" />
            </span>
            <span>
              <FormattedMessage id="audit.col.action" />
            </span>
            <span>
              <FormattedMessage id="audit.col.target" />
            </span>
            <span className="col-with-info">
              <FormattedMessage id="audit.col.summary" />
              <InfoHint>
                <FormattedMessage id="audit.legend" />
              </InfoHint>
            </span>
            <span />
          </div>

          {view === "timeline"
            ? timeline.map(([day, rows]) => (
                <div key={day}>
                  <div className="day">{day}</div>
                  {rows.map(renderRow)}
                </div>
              ))
            : null}

          {view === "sessions"
            ? sessions.map(([key, group]) => (
                <div key={key}>
                  <div className="day">
                    {key} · {actorFamilyLabel(intl, actorFamily(group.agent))} · {new Date(group.start * 1000).toLocaleString(intl.locale)} →{" "}
                    {new Date(group.end * 1000).toLocaleTimeString(intl.locale)}
                  </div>
                  {group.items.slice(0, 12).map(renderRow)}
                </div>
              ))
            : null}

          {view === "objects"
            ? objects.map(([uid, rows]) => (
                <div key={uid}>
                  <div className="day">
                    {uid} · {intl.formatMessage({ id: "audit.object.events" }, { count: rows.length })}
                  </div>
                  {rows.slice(0, 12).map(renderRow)}
                </div>
              ))
            : null}

          {!busy && items.length === 0 ? (
            <div className="empty-state">
              <Icon name="activity" size={20} />
              <p>
                <FormattedMessage id="audit.empty" />
              </p>
            </div>
          ) : null}

          {nextCursor ? (
            <div className="audit-foot">
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => void loadMore()}>
                <FormattedMessage id={busy ? "common.loading" : "audit.loadMore"} />
              </Button>
              {truncated ? <span className="faint">· {intl.formatMessage({ id: "audit.truncated" })}</span> : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {view === "gaps" ? (
        <>
          <div className="gap-list">
          {gaps.length === 0 ? (
            <div className="empty-state">
              <Icon name="search" size={20} />
              <p>
                <FormattedMessage id="gaps.empty" />
              </p>
            </div>
          ) : (
            gaps.map((g) => (
              <div className="gap-row" key={g.query}>
                <span className="gap-q">{g.query}</span>
                <span className="gap-n">×{g.count}</span>
                <span className="gap-when" title={g.note || undefined}>
                  {new Date(g.last_seen * 1000).toLocaleDateString(intl.locale)}
                  {g.status ? ` · ${intl.formatMessage({ id: `gap.status.${g.status}` })}` : ""}
                </span>
                <span className="gap-action">
                  {!g.status || g.status === "open" ? (
                    <Link className="link" to={`/?compose=experience&title=${encodeURIComponent(g.query)}`}>
                      <FormattedMessage id="inbox.gap.record" />
                    </Link>
                  ) : null}
                </span>
              </div>
            ))
          )}
          </div>
        </>
      ) : null}

      {selected ? (
        <ActivityDrawer
          item={selected}
          onClose={() => setSelected(null)}
          onOpenEntry={(uid) => {
            setSelected(null);
            openEntry(uid);
          }}
        />
      ) : null}
    </>
  );
}
