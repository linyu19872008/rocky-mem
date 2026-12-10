import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { FormattedMessage, useIntl } from "react-intl";
import { api, formatApiError, isAbortError } from "../lib/api";
import { labelAny, label } from "../lib/labels";
import { relativeTime } from "../lib/activity";
import { Icon } from "../components/Icon";
import { RefreshButton } from "../components/RefreshButton";
import { LinkButton } from "../components/LinkButton";
import { KnowledgeMap } from "../components/KnowledgeMap";

type EntryItem = {
  uid: string;
  kind: string;
  title: string;
  trust?: string;
  subtype?: string;
  preview?: string;
  updated_at?: number;
  pinned?: boolean;
  rating_avg?: number;
  rating_count?: number;
};

type BrowseResult = { items: EntryItem[]; total: number };
type PackResult = { pack?: string; uids?: string[]; hits?: EntryItem[] };

type Kind = "all" | "memory" | "experience" | "source";
type Trust = "active" | "proposed" | "all";
const PAGE_SIZE = 20;

const KIND_IDS: Kind[] = ["all", "memory", "experience", "source"];

function kindsFor(kind: Kind): string[] {
  return kind === "all" ? ["memory", "experience", "source"] : [kind];
}

function trustsFor(trust: Trust): string[] {
  if (trust === "all") return ["active", "proposed", "contested"];
  if (trust === "proposed") return ["proposed", "contested"];
  return ["active"];
}

function statusClass(trust?: string): string {
  if (trust === "proposed") return "proposed";
  if (trust === "contested" || trust === "falsified") return "contested";
  return "active";
}

export function LibraryPage() {
  const intl = useIntl();
  const location = useLocation();
  const { pathname } = location;
  const [params, setParams] = useSearchParams();
  // Map is the default Library mode; the list is the explicit alternative.
  const view = params.get("view") === "list" ? "list" : "map";
  const initialKind = params.get("kind");
  const initialTrust = params.get("trust");

  const [kind, setKind] = useState<Kind>(KIND_IDS.includes(initialKind as Kind) ? (initialKind as Kind) : "all");
  const [trust, setTrust] = useState<Trust>(
    initialTrust === "proposed" || initialTrust === "all" ? (initialTrust as Trust) : "active",
  );
  const [sort, setSort] = useState<"updated" | "title">("updated");
  const [page, setPage] = useState(0);
  const [draft, setDraft] = useState(params.get("q") || "");
  const [q, setQ] = useState(params.get("q") || "");
  const [ranked, setRanked] = useState(false);
  const submitted = useRef("");

  const [items, setItems] = useState<EntryItem[]>([]);
  const [hits, setHits] = useState<EntryItem[]>([]);
  const [total, setTotal] = useState(0);
  const [pack, setPack] = useState("");
  const [busy, setBusy] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const reqSeq = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const next = draft.trim();
      if (next === submitted.current) return;
      setRanked(false);
      setQ(next);
      setPage(0);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [draft]);

  const loadBrowse = useCallback(async () => {
    if (ranked) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = ++reqSeq.current;
    setBusy(true);
    setErr("");
    try {
      const out = await api<BrowseResult>("/api/v1/browse", {
        kinds: kindsFor(kind),
        trusts: trustsFor(trust),
        q: q || undefined,
        sort,
        limit: PAGE_SIZE,
        offset: page * PAGE_SIZE,
      }, "POST", 60000, controller.signal);
      if (seq !== reqSeq.current) return;
      setItems(out.items || []);
      setTotal(out.total || 0);
    } catch (ex) {
      if (seq !== reqSeq.current || isAbortError(ex)) return;
      setErr(formatApiError(intl, ex));
      setItems([]);
      setTotal(0);
    } finally {
      if (seq === reqSeq.current) {
        setBusy(false);
        if (abortRef.current === controller) abortRef.current = null;
      }
    }
  }, [intl, kind, trust, q, sort, page, ranked]);

  useEffect(() => {
    void loadBrowse();
  }, [loadBrowse]);

  async function runSearch() {
    const query = draft.trim();
    if (!query) {
      setRanked(false);
      return;
    }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = ++reqSeq.current;
    submitted.current = query;
    setRanked(true);
    setQ(query);
    setPage(0);
    setBusy(true);
    setErr("");
    try {
      const data = await api<PackResult>("/api/v1/search", {
        query,
        include_proposed: true,
        budget_tokens: 1200,
      }, "POST", 60000, controller.signal);
      if (seq !== reqSeq.current) return;
      const cards = data.hits?.length
        ? data.hits
        : (data.uids || []).map((uid) => ({ uid, kind: "unknown", title: uid }));
      setHits(cards);
      setPack(data.pack || "");
    } catch (ex) {
      if (seq !== reqSeq.current || isAbortError(ex)) return;
      setErr(formatApiError(intl, ex));
      setHits([]);
      setPack("");
    } finally {
      if (seq === reqSeq.current) {
        setBusy(false);
        if (abortRef.current === controller) abortRef.current = null;
      }
    }
  }

  async function refresh() {
    setRefreshing(true);
    try {
      if (ranked) await runSearch();
      else await loadBrowse();
    } finally {
      setRefreshing(false);
    }
  }

  useEffect(() => () => abortRef.current?.abort(), []);

  function clearSearch() {
    setDraft("");
    setQ("");
    setRanked(false);
    submitted.current = "";
    setPage(0);
  }

  const visible = ranked
    ? hits.filter((h) => (kind === "all" || h.kind === kind) && (trust === "all" || !h.trust || h.trust === trust))
    : items;

  const from = total === 0 ? 0 : page * PAGE_SIZE + 1;
  const to = Math.min(total, (page + 1) * PAGE_SIZE);

  if (view === "map") {
    return (
      <KnowledgeMap
        onList={() => {
          const next = new URLSearchParams(params);
          next.set("view", "list");
          setParams(next);
        }}
      />
    );
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="page-title">
            <FormattedMessage id="library.title" />
          </h1>
        </div>
        <div className="head-actions">
          <div className="segmented" role="tablist" aria-label={intl.formatMessage({ id: "map.view" })}>
            <button
              type="button"
              role="tab"
              aria-selected={false}
              onClick={() => {
                const next = new URLSearchParams(params);
                next.set("view", "map");
                if (q) next.set("q", q);
                if (kind !== "all") next.set("kind", kind);
                if (trust !== "active") next.set("trust", trust);
                setParams(next);
              }}
            >
              <FormattedMessage id="map.view.map" />
            </button>
            <button type="button" role="tab" aria-selected={true} className="active"><FormattedMessage id="map.view.list" /></button>
          </div>
          <RefreshButton busy={busy} spinning={refreshing} onClick={refresh} />
        </div>
      </div>

      <div className="toolbar">
        <div className="inline-field field-search">
          <Icon name="search" size={15} />
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void runSearch();
              }
            }}
            placeholder={intl.formatMessage({ id: "library.filterPlaceholder" })}
            aria-label={intl.formatMessage({ id: "library.filterPlaceholder" })}
          />
          {draft ? (
            <button type="button" className="clear" onClick={clearSearch} aria-label={intl.formatMessage({ id: "library.clear" })}>
              <Icon name="x" size={12} />
            </button>
          ) : null}
        </div>

        <div className="segmented" role="tablist" aria-label={intl.formatMessage({ id: "library.title" })}>
          {KIND_IDS.map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={kind === id}
              className={kind === id ? "active" : ""}
              onClick={() => {
                setKind(id);
                setPage(0);
              }}
            >
              <FormattedMessage id={`library.kind.${id}`} />
            </button>
          ))}
        </div>

        <label className="select-wrap">
          <select
            className="select"
            value={trust}
            aria-label={intl.formatMessage({ id: "library.trust.active" })}
            onChange={(e) => {
              setTrust(e.target.value as Trust);
              setPage(0);
            }}
          >
            <option value="active">{intl.formatMessage({ id: "library.trust.active" })}</option>
            <option value="proposed">{intl.formatMessage({ id: "library.trust.proposed" })}</option>
            <option value="all">{intl.formatMessage({ id: "library.trust.all" })}</option>
          </select>
          <Icon name="chevronDown" size={13} />
        </label>

        <label className="select-wrap">
          <select
            className="select"
            value={sort}
            aria-label={intl.formatMessage({ id: "library.sort.label" })}
            onChange={(e) => setSort(e.target.value as "updated" | "title")}
          >
            <option value="updated">{intl.formatMessage({ id: "library.sort.updated" })}</option>
            <option value="title">{intl.formatMessage({ id: "library.sort.title" })}</option>
          </select>
          <Icon name="chevronDown" size={13} />
        </label>
      </div>

      <div className="meta-line">
        {ranked ? (
          <>
            <FormattedMessage id="library.mode.ranked" />
            <span className="meta-sep">·</span>
            <FormattedMessage id="search.hits" values={{ count: visible.length }} />
          </>
        ) : (
          <>
            <FormattedMessage id="library.countLine" values={{ total, from, to }} />
          </>
        )}
      </div>

      {err ? <p className="err">{err}</p> : null}

      <div className="list-shell">
        <section className="list-panel list-full">
          <div className="list-head">
            <span></span>
            <span>
              <FormattedMessage id="library.col.entry" />
            </span>
            <span>
              <FormattedMessage id="library.col.status" />
            </span>
            <span>
              <FormattedMessage id="library.col.updated" />
            </span>
            <span></span>
          </div>

          <div className="list-body">
            {!busy && visible.length === 0 ? (
              <div className="empty-state">
                <Icon name="book" size={20} />
                <p>
                  <FormattedMessage id="library.empty" />
                </p>
                <LinkButton variant="primary" to="/?compose=experience">
                  <FormattedMessage id="library.emptyCreate" />
                </LinkButton>
              </div>
            ) : (
              visible.map((it) => {
                const trustText = label(intl, "status", it.trust || "active");
                const isSelected = pathname === `/m/${it.uid}`;
                return (
                  <Link
                    key={it.uid}
                    to={`/m/${encodeURIComponent(it.uid)}`}
                    state={{ background: location }}
                    className={`entry-row ${isSelected ? "selected" : ""}`}
                  >
                    <span
                      className={`type-icon ${
                        it.kind === "experience" ? "exp" : it.kind === "source" ? "src" : ""
                      }`}
                    >
                      <Icon
                        name={it.kind === "source" ? "database" : it.kind === "memory" ? "book" : "file"}
                        size={14}
                      />
                    </span>
                    <span className="entry-main">
                      <span className="entry-title">
                        {it.title || it.uid}
                        {it.pinned ? (
                          <span className="pin" title={intl.formatMessage({ id: "library.pinned" })}>
                            <Icon name="bookmark" size={12} />
                          </span>
                        ) : null}
                      </span>
                      <span className="entry-sub">
                        {it.kind === "source" && it.preview
                          ? it.preview.replace(/(\d+)\s+chunks?/i, "$1 片段")
                          : it.preview || it.uid}
                      </span>
                    </span>
                    <span className="entry-meta">
                      <span className={`status ${statusClass(it.trust)}`}>
                        <span className="dot" />
                        {trustText}
                      </span>
                      {it.subtype ? (
                        <span className="chip">{labelAny(intl, ["expType", "memType"], it.subtype)}</span>
                      ) : null}
                      {it.kind === "experience" && it.rating_count ? (
                        <span className="rating-badge" title={intl.formatMessage({ id: "entry.rating" })}>
                          ★ {Number(it.rating_avg || 0).toFixed(1)} ({it.rating_count})
                        </span>
                      ) : null}
                    </span>
                    <span className="entry-time">{it.updated_at ? relativeTime(intl, it.updated_at) : "—"}</span>
                    <span className="row-chev">
                      <Icon name="chevronRight" size={14} />
                    </span>
                  </Link>
                );
              })
            )}
          </div>

          <div className="list-foot">
            <span>
              {ranked ? (
                <FormattedMessage id="search.hits" values={{ count: visible.length }} />
              ) : (
                <FormattedMessage id="library.pageOf" values={{ from, to, total }} />
              )}
            </span>
            {!ranked && total > PAGE_SIZE ? (
              <>
                <span className="spacer" />
                <div className="pager">
                  <button
                    type="button"
                    disabled={busy || page === 0}
                    onClick={() => setPage(page - 1)}
                    aria-label={intl.formatMessage({ id: "library.prev" })}
                  >
                    <Icon name="chevronLeft" size={12} />
                  </button>
                  <button
                    type="button"
                    disabled={busy || (page + 1) * PAGE_SIZE >= total}
                    onClick={() => setPage(page + 1)}
                    aria-label={intl.formatMessage({ id: "library.next" })}
                  >
                    <Icon name="chevronRight" size={12} />
                  </button>
                </div>
              </>
            ) : null}
          </div>
        </section>
      </div>

      {ranked && pack ? (
        <details className="meta pack-debug">
          <summary>
            <FormattedMessage id="search.technical" />
          </summary>
          <pre className="mono">{pack}</pre>
        </details>
      ) : null}
    </>
  );
}
