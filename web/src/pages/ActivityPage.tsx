import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { FormattedMessage, useIntl } from "react-intl";
import { apiGet, ApiRequestError } from "../lib/api";
import { activityDetail, label } from "../lib/labels";
import {
  actorClass,
  actorLabel,
  relativeTime,
  targetHref,
  targetLabel,
  targetTypeLabel,
  summaryHref,
  type ActivityItem,
} from "../lib/activity";
import { ActivityDrawer } from "../components/ActivityDrawer";
import { PageHeader } from "../components/PageHeader";
import { Button } from "../components/Button";
import { EmptyState } from "../components/EmptyState";

type ActivityResult = {
  items: ActivityItem[];
};

const WINDOWS = [
  { hours: 1, label: "activity.window.1h" },
  { hours: 24, label: "activity.window.24h" },
  { hours: 168, label: "activity.window.7d" },
];
const ACTIONS = ["read", "write", "verify", "reject", "resolve", "backup"];
const TARGET_TYPES = ["memory", "experience", "source", "pack"];
const PAGE_SIZE = 50;

function dayKey(intl: ReturnType<typeof useIntl>, ts: number): string {
  return new Intl.DateTimeFormat(intl.locale, {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(new Date(ts * 1000));
}

export function ActivityPage() {
  const intl = useIntl();
  const [hours, setHours] = useState(24);
  const [items, setItems] = useState<ActivityItem[]>([]);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [actionFilter, setActionFilter] = useState("all");
  const [clientFilter, setClientFilter] = useState("all");
  const [targetFilter, setTargetFilter] = useState("all");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<ActivityItem | null>(null);
  const [autoRefresh, setAutoRefresh] = useState(false);

  const load = useCallback(async () => {
    setBusy(true);
    setErr("");
    try {
      const since = Math.floor(Date.now() / 1000) - hours * 3600;
      const out = await apiGet<ActivityResult>(`/api/v1/activity?since=${since}&limit=1000`);
      setItems(out.items || []);
      setLoaded(true);
    } catch (ex) {
      const code = ex instanceof ApiRequestError ? ex.code : "ERR_INTERNAL";
      setErr(
        intl.formatMessage({
          id: `error.${code}`,
          defaultMessage: intl.formatMessage({ id: "error.generic" }),
        }),
      );
    } finally {
      setBusy(false);
    }
  }, [hours, intl]);

  useEffect(() => {
    setLoaded(false);
    void load();
  }, [load]);

  useEffect(() => {
    if (!autoRefresh) return;
    const id = window.setInterval(() => void load(), 30000);
    return () => window.clearInterval(id);
  }, [autoRefresh, load]);

  useEffect(() => {
    setPage(0);
  }, [hours, actionFilter, clientFilter, targetFilter, q]);

  const clients = useMemo(() => {
    const seen = new Set<string>();
    for (const item of items) {
      if (item.agent) seen.add(item.agent);
    }
    return [...seen].sort();
  }, [items]);

  const filtered = useMemo(() => {
    const query = q.trim().toLowerCase();
    return items.filter((item) => {
      if (actionFilter !== "all" && item.action !== actionFilter) return false;
      if (clientFilter !== "all" && (item.agent || "") !== clientFilter) return false;
      if (targetFilter !== "all" && item.target_type !== targetFilter) return false;
      if (!query) return true;
      return [item.target_uid, item.target_type, item.session_id, item.detail, item.agent, item.action]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(query));
    });
  }, [items, actionFilter, clientFilter, targetFilter, q]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  useEffect(() => {
    if (page > 0 && page >= pageCount) setPage(pageCount - 1);
  }, [page, pageCount]);

  const paged = useMemo(
    () => filtered.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE),
    [filtered, page],
  );

  const groups = useMemo(() => {
    const map = new Map<string, ActivityItem[]>();
    for (const item of paged) {
      const key = dayKey(intl, item.ts);
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(item);
    }
    return [...map.entries()];
  }, [paged, intl]);

  const hasFilters =
    actionFilter !== "all" || clientFilter !== "all" || targetFilter !== "all" || q.trim() !== "";

  function clearFilters() {
    setActionFilter("all");
    setClientFilter("all");
    setTargetFilter("all");
    setQ("");
  }

  function renderTarget(item: ActivityItem, onNavigate?: () => void) {
    const href = targetHref(item);
    if (href) {
      return (
        <Link to={href} className="mono activity-target" onClick={onNavigate}>
          {targetLabel(intl, item)}
        </Link>
      );
    }
    return <span className="mono activity-target">{targetLabel(intl, item)}</span>;
  }

  return (
    <>
      <PageHeader
        title={<FormattedMessage id="activity.title" />}
        actions={
          <Button className="ghost" onClick={() => void load()} disabled={busy}>
            <FormattedMessage id={busy ? "activity.refreshing" : "activity.refresh"} />
          </Button>
        }
      />
      <p className="meta activity-lead">
        <FormattedMessage id="activity.subtitle" />
      </p>

      <div className="activity-filter-panel">
        <div className="activity-toolbar">
          <div className="activity-segments">
            {WINDOWS.map((w) => (
              <Button
                key={w.hours}
                className={hours === w.hours ? undefined : "ghost"}
                onClick={() => setHours(w.hours)}
              >
                <FormattedMessage id={w.label} />
              </Button>
            ))}
          </div>
          <div className="activity-filters">
            <select
              className="activity-select"
              aria-label={intl.formatMessage({ id: "activity.filter.action" })}
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
            >
              <option value="all">{intl.formatMessage({ id: "activity.filter.allActions" })}</option>
              {ACTIONS.map((action) => (
                <option key={action} value={action}>
                  {label(intl, "activityAction", action)}
                </option>
              ))}
            </select>
            <select
              className="activity-select"
              aria-label={intl.formatMessage({ id: "activity.filter.client" })}
              value={clientFilter}
              onChange={(e) => setClientFilter(e.target.value)}
            >
              <option value="all">{intl.formatMessage({ id: "activity.filter.allClients" })}</option>
              {clients.map((client) => (
                <option key={client} value={client}>
                  {actorLabel(intl, client)}
                </option>
              ))}
            </select>
            <select
              className="activity-select"
              aria-label={intl.formatMessage({ id: "activity.filter.target" })}
              value={targetFilter}
              onChange={(e) => setTargetFilter(e.target.value)}
            >
              <option value="all">{intl.formatMessage({ id: "activity.filter.allTargets" })}</option>
              {TARGET_TYPES.map((type) => (
                <option key={type} value={type}>
                  {intl.formatMessage({ id: `activity.target.${type}`, defaultMessage: type })}
                </option>
              ))}
            </select>
          </div>
          <input
            className="activity-search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={intl.formatMessage({ id: "activity.filter.placeholder" })}
          />
          <label className="activity-auto">
            <input
              type="checkbox"
              checked={autoRefresh}
              onChange={(e) => setAutoRefresh(e.target.checked)}
            />
            <FormattedMessage id="activity.autoRefresh" />
          </label>
          {hasFilters ? (
            <Button className="ghost sm" onClick={clearFilters}>
              <FormattedMessage id="activity.filter.clear" />
            </Button>
          ) : null}
        </div>
      </div>

      <div className="activity-panel">
        <div className="activity-panel-head">
          <h2>
            <FormattedMessage id="activity.recent" />
          </h2>
          <span className="meta">
            <FormattedMessage
              id="activity.resultCount"
              values={{ shown: filtered.length, total: items.length }}
            />
          </span>
        </div>

        {err ? (
          <p className="err">
            {err}{" "}
            <button type="button" className="link-button" onClick={() => void load()}>
              <FormattedMessage id="activity.retry" />
            </button>
          </p>
        ) : null}

        {!loaded && busy ? (
          <div className="activity-skeleton" aria-label={intl.formatMessage({ id: "common.loading" })}>
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="activity-skeleton-row" />
            ))}
          </div>
        ) : !filtered.length ? (
          <div className="activity-empty">
            <EmptyState>
              {hasFilters ? (
                <>
                  <FormattedMessage id="activity.emptyFiltered" />{" "}
                  <button type="button" className="link-button" onClick={clearFilters}>
                    <FormattedMessage id="activity.filter.clear" />
                  </button>
                </>
              ) : (
                <>
                  <FormattedMessage id="activity.empty" />{" "}
                  <button type="button" className="link-button" onClick={() => setHours(168)}>
                    <FormattedMessage id="activity.widen" />
                  </button>
                </>
              )}
            </EmptyState>
          </div>
        ) : (
          <>
            <div className="desktop-table activity-table-wrap">
              <table className="activity-table">
                <thead>
                  <tr>
                    <th>
                      <FormattedMessage id="activity.col.time" />
                    </th>
                    <th>
                      <FormattedMessage id="activity.col.agent" />
                    </th>
                    <th>
                      <FormattedMessage id="activity.col.event" />
                    </th>
                    <th aria-label={intl.formatMessage({ id: "activity.col.open" })} />
                  </tr>
                </thead>
                <tbody>
                  {groups.map(([day, rows]) => (
                    <Fragment key={day}>
                      <tr className="activity-day-row">
                        <td colSpan={4}>{day}</td>
                      </tr>
                      {rows.map((item) => (
                        <tr
                          key={item.id}
                          className="activity-row"
                          onClick={() => setSelected(item)}
                        >
                          <td className="activity-time">
                            <span>{relativeTime(intl, item.ts)}</span>
                            <span className="meta">
                              {new Date(item.ts * 1000).toLocaleTimeString(intl.locale)}
                            </span>
                          </td>
                          <td>
                            <span className="activity-actor" title={item.agent || undefined}>
                              <span className={`activity-actor-dot ${actorClass(item.agent)}`} aria-hidden />
                              {actorLabel(intl, item.agent)}
                            </span>
                          </td>
                          <td>
                            <div className="activity-event">
                              <span className={`activity-action ${item.action}`}>
                                {label(intl, "activityAction", item.action)}
                              </span>
                              {targetTypeLabel(intl, item) ? (
                                <span className="activity-target-type">
                                  {targetTypeLabel(intl, item)}
                                </span>
                              ) : null}
                              <span
                                className="activity-target-wrap"
                                onClick={(e) => e.stopPropagation()}
                              >
                                {renderTarget(item)}
                              </span>
                              {item.detail && item.detail !== "mem_get" ? (
                                <span
                                  className="activity-summary"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  {summaryHref(item) ? (
                                    <Link to={summaryHref(item)!}>{activityDetail(intl, item.detail)}</Link>
                                  ) : (
                                    activityDetail(intl, item.detail)
                                  )}
                                </span>
                              ) : null}
                            </div>
                          </td>
                          <td>
                            <button
                              type="button"
                              className="activity-chevron"
                              title={intl.formatMessage({ id: "activity.openDetail" })}
                              aria-label={intl.formatMessage({ id: "activity.openDetail" })}
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelected(item);
                              }}
                            >
                              ›
                            </button>
                          </td>
                        </tr>
                      ))}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mobile-cards">
              {groups.map(([day, rows]) => (
                <Fragment key={day}>
                  <div className="activity-day-label">{day}</div>
                  {rows.map((item) => (
                    <article
                      className="mobile-card activity-mobile-card"
                      key={item.id}
                      onClick={() => setSelected(item)}
                    >
                      <div className="activity-mobile-top">
                        <span className="meta">
                          {relativeTime(intl, item.ts)} ·{" "}
                          {new Date(item.ts * 1000).toLocaleTimeString(intl.locale)}
                        </span>
                        <span className="activity-actor" title={item.agent || undefined}>
                          <span className={`activity-actor-dot ${actorClass(item.agent)}`} aria-hidden />
                          {actorLabel(intl, item.agent)}
                        </span>
                      </div>
                      <div className="activity-event">
                        <span className={`activity-action ${item.action}`}>
                          {label(intl, "activityAction", item.action)}
                        </span>
                        {targetTypeLabel(intl, item) ? (
                          <span className="activity-target-type">{targetTypeLabel(intl, item)}</span>
                        ) : null}
                        <span
                          className="activity-target-wrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {renderTarget(item)}
                        </span>
                      </div>
                      {item.detail && item.detail !== "mem_get" ? (
                        <p className="activity-mobile-summary" onClick={(e) => e.stopPropagation()}>
                          {summaryHref(item) ? (
                            <Link to={summaryHref(item)!}>{activityDetail(intl, item.detail)}</Link>
                          ) : (
                            activityDetail(intl, item.detail)
                          )}
                        </p>
                      ) : null}
                      <button
                        type="button"
                        className="activity-chevron activity-mobile-open"
                        aria-label={intl.formatMessage({ id: "activity.openDetail" })}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelected(item);
                        }}
                      >
                        ›
                      </button>
                    </article>
                  ))}
                </Fragment>
              ))}
            </div>

            <div className="activity-pager">
              <Button
                className="ghost"
                disabled={page === 0}
                onClick={() => setPage((current) => Math.max(0, current - 1))}
              >
                <FormattedMessage id="activity.prev" />
              </Button>
              <span className="meta">
                <FormattedMessage id="activity.page" values={{ page: page + 1, pages: pageCount }} />
              </span>
              <Button
                className="ghost"
                disabled={page + 1 >= pageCount}
                onClick={() => setPage((current) => Math.min(pageCount - 1, current + 1))}
              >
                <FormattedMessage id="activity.next" />
              </Button>
            </div>
          </>
        )}
      </div>

      {selected ? <ActivityDrawer item={selected} onClose={() => setSelected(null)} /> : null}
    </>
  );
}
