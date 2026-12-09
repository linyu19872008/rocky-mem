import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { FormattedMessage, useIntl } from "react-intl";
import { apiGet, formatApiError, isAbortError } from "../lib/api";
import { label } from "../lib/labels";
import { Icon } from "./Icon";
import { RefreshButton } from "./RefreshButton";
import { InfoHint } from "./InfoHint";

type MapNode = {
  uid: string;
  kind: "experience" | "memory";
  title: string;
  project?: string;
  project_name?: string;
  exp_type?: string;
  trust?: string;
  outcome?: string;
  mem_type?: string;
  pinned?: boolean;
  confidence?: number;
  evidence: number;
  channels?: Record<string, number>;
  tags?: string[];
  use_count?: number;
  conflict_group?: string;
  conflict_action?: string;
};

type MapTag = { tag: string; count: number };
type MapResponse = {
  nodes: MapNode[];
  tags: MapTag[];
  stats: { entries: number; projects: number; evidence: number; tags: number; conflicts: number; vectors: number; links?: number; corpus?: number };
  truncated: boolean;
};

const CHANNEL_COLOR: Record<string, string> = {
  agent: "#60A5FA",
  file: "#5EEAD4",
  git: "#FBBF24",
  manual: "#A78BFA",
  web: "#F472B6",
  transcript: "#F87171",
};
const TYPE_COLOR: Record<string, string> = {
  howto: "#5EEAD4",
  pitfall: "#F59E0B",
  decision: "#A78BFA",
  postmortem: "#F472B6",
  memory: "#FBBF24",
};

function colorFor(n: MapNode) {
  return TYPE_COLOR[n.kind === "memory" ? "memory" : n.exp_type || ""] || "var(--accent)";
}

export function KnowledgeMap({ onList }: { onList: () => void }) {
  const intl = useIntl();
  const nav = useNavigate();
  const location = useLocation();
  const [data, setData] = useState<MapResponse | null>(null);
  const [busy, setBusy] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const loadSeq = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const [err, setErr] = useState("");
  const [project, setProject] = useState<string | null>(null);
  const [focusUid, setFocusUid] = useState<string | null>(null);
  const urlTag = new URLSearchParams(location.search).get("tag") || "";
  const [tag, setTag] = useState(urlTag);
  const [kind, setKind] = useState("all");
  const [trust, setTrust] = useState("all");
  const [query, setQuery] = useState("");
  const focus = new URLSearchParams(location.search).get("focus");

  const load = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = ++loadSeq.current;
    setBusy(true);
    setErr("");
    try {
      const out = await apiGet<MapResponse>("/api/v1/map?limit=500", controller.signal);
      if (seq !== loadSeq.current) return;
      setData(out);
    } catch (ex) {
      if (seq !== loadSeq.current || isAbortError(ex)) return;
      setErr(formatApiError(intl, ex));
      setData(null);
    } finally {
      if (seq === loadSeq.current) {
        setBusy(false);
        if (abortRef.current === controller) abortRef.current = null;
      }
    }
  }, [intl]);

  async function refresh() {
    setRefreshing(true);
    try {
      await load();
    } finally {
      setRefreshing(false);
    }
  }

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => () => abortRef.current?.abort(), []);

  // The drawer stays mounted over the map, so a tag click that navigates to
  // the same map route with a new ?tag= must update the existing filter.
  useEffect(() => {
    setTag(urlTag);
  }, [urlTag]);

  // `?focus=` is used by EntryDetail's "Open in map". With the inspector gone,
  // the map must navigate to the card itself: select its project, then scroll
  // and briefly ring the card.
  useEffect(() => {
    if (!focus || !data) return;
    const node = data.nodes.find((n) => n.uid === focus);
    if (!node) return;
    setProject(node.project || "unscoped");
    setFocusUid(focus);
  }, [focus, data]);

  const allProjects = useMemo(() => {
    const map = new Map<string, { id: string; name: string; count: number }>();
    for (const n of data?.nodes || []) {
      const id = n.project || "unscoped";
      if (!map.has(id)) map.set(id, { id, name: n.project_name || "unscoped", count: 0 });
      map.get(id)!.count++;
    }
    return [...map.values()].sort((a, b) => {
      if (a.id === "unscoped") return 1;
      if (b.id === "unscoped") return -1;
      return b.count - a.count || a.name.localeCompare(b.name);
    });
  }, [data]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (data?.nodes || []).filter((n) => {
      if (kind !== "all" && n.kind !== kind) return false;
      if (trust !== "all" && n.kind === "experience" && n.trust !== trust) return false;
      if (project && (n.project || "unscoped") !== project) return false;
      if (tag && !(n.tags || []).includes(tag)) return false;
      if (q) {
        const hay = `${n.title} ${n.project_name || ""} ${(n.tags || []).join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data, kind, trust, project, tag, query]);

  const groups = useMemo(() => {
    const map = new Map<string, { id: string; name: string; nodes: MapNode[]; conflict: boolean }>();
    for (const n of filtered) {
      const id = n.project || "unscoped";
      if (!map.has(id)) map.set(id, { id, name: n.project_name || "unscoped", nodes: [], conflict: false });
      map.get(id)!.nodes.push(n);
      if (n.conflict_group) map.get(id)!.conflict = true;
    }
    for (const g of map.values()) {
      g.nodes.sort((a, b) => (b.conflict_group ? 1 : 0) - (a.conflict_group ? 1 : 0) || b.evidence - a.evidence);
    }
    return [...map.values()].sort((a, b) => {
      if (a.id === "unscoped") return 1;
      if (b.id === "unscoped") return -1;
      return b.nodes.length - a.nodes.length || a.name.localeCompare(b.name);
    });
  }, [filtered]);

  const tags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const n of filtered) for (const t of n.tags || []) counts.set(t, (counts.get(t) || 0) + 1);
    return [...counts.entries()]
      .map(([t, count]) => ({ tag: t, count }))
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
      .slice(0, 14);
  }, [filtered]);

  const totalEvidence = filtered.reduce((n, x) => n + (x.evidence || 0), 0);
  const conflictCount = new Set(filtered.filter((n) => n.conflict_group).map((n) => n.conflict_group)).size;
  const visibleTagCount = new Set(filtered.flatMap((n) => n.tags || [])).size;
  const visibleProjects = project ? groups.length : (data?.stats.projects ?? groups.length);

  useEffect(() => {
    if (!focusUid) return;
    const card = document.getElementById(`map-card-${focusUid}`);
    if (!card) return;
    card.scrollIntoView({ block: "center", behavior: "smooth" });
    const timer = window.setTimeout(() => setFocusUid(null), 2800);
    return () => window.clearTimeout(timer);
  }, [focusUid, filtered]);

  function projectName(id: string, name: string) {
    return id === "unscoped" ? intl.formatMessage({ id: "map.unscoped" }) : name;
  }

  function typeName(n: MapNode) {
    return n.kind === "memory"
      ? label(intl, "memType", n.mem_type)
      : label(intl, "expType", n.exp_type);
  }

  function selectProject(id: string | null) {
    setProject(id);
    setFocusUid(null);
  }

  function openEntry(uid: string) {
    nav(`/m/${encodeURIComponent(uid)}`, { state: { background: location } });
  }

  return (
    <>
      <div className="page-head map-head">
        <div>
          <div className="page-title-row">
            <h1 className="page-title"><FormattedMessage id="map.title" /></h1>
            <InfoHint>
              <FormattedMessage id="map.blurb" />
            </InfoHint>
          </div>
        </div>
        <div className="head-actions">
          <div className="segmented" role="tablist" aria-label={intl.formatMessage({ id: "map.view" })}>
            <button type="button" role="tab" aria-selected={true} className="active">
              <FormattedMessage id="map.view.map" />
            </button>
            <button type="button" role="tab" aria-selected={false} onClick={onList}>
              <FormattedMessage id="map.view.list" />
            </button>
          </div>
          <RefreshButton busy={busy} spinning={refreshing} onClick={refresh} />
        </div>
      </div>

      <div className="map-stats">
        <span><b>{filtered.length}</b><FormattedMessage id="map.stats.entries" /></span>
        <span><b>{visibleProjects}</b><FormattedMessage id="map.stats.projects" /></span>
        <span><b>{totalEvidence}</b><FormattedMessage id="map.stats.evidence" /></span>
        <span><b>{visibleTagCount}</b><FormattedMessage id="map.stats.tags" /></span>
        <span className={conflictCount ? "warn" : ""}><b>{conflictCount}</b><FormattedMessage id="map.stats.conflicts" /></span>
        <span className="muted"><b>{data?.stats.vectors ?? 0}</b><FormattedMessage id="map.stats.vectors" /></span>
      </div>

      <div className="map-toolbar">
        <div className="map-chips" role="radiogroup" aria-label={intl.formatMessage({ id: "map.stats.projects" })}>
          <button
            type="button"
            role="radio"
            aria-checked={project === null}
            className={`chip ${project === null ? "on" : ""}`}
            onClick={() => selectProject(null)}
          >
            <FormattedMessage id="map.projects.all" /> · {data?.nodes.length ?? 0}
          </button>
          {allProjects.map((p) => (
            <button
              key={p.id}
              type="button"
              role="radio"
              aria-checked={project === p.id}
              className={`chip ${project === p.id ? "on" : ""}`}
              onClick={() => selectProject(p.id)}
            >
              {projectName(p.id, p.name)} · {p.count}
            </button>
          ))}
        </div>
        <div className="map-filter-row">
          <select className="select" value={kind} onChange={(e) => setKind(e.target.value)} aria-label={intl.formatMessage({ id: "map.filter.type" })}>
            <option value="all">{intl.formatMessage({ id: "map.kind.all" })}</option>
            <option value="experience">{intl.formatMessage({ id: "map.kind.experience" })}</option>
            <option value="memory">{intl.formatMessage({ id: "map.kind.memory" })}</option>
          </select>
          <select className="select" value={trust} onChange={(e) => setTrust(e.target.value)} aria-label={intl.formatMessage({ id: "map.filter.trust" })}>
            <option value="all">{intl.formatMessage({ id: "map.trust.all" })}</option>
            <option value="active">{intl.formatMessage({ id: "map.trust.active" })}</option>
            <option value="proposed">{intl.formatMessage({ id: "map.trust.proposed" })}</option>
            <option value="falsified">{intl.formatMessage({ id: "map.trust.falsified" })}</option>
          </select>
          <label className="inline-field map-search">
            <Icon name="search" size={14} />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={intl.formatMessage({ id: "map.search" })} />
          </label>
        </div>
      </div>

      <div className="map-tagbar">
        <span className="map-taglabel"><FormattedMessage id="map.tags" /></span>
        {tags.map((t) => (
          <button key={t.tag} type="button" className={`chip tagchip ${tag === t.tag ? "on" : ""}`} onClick={() => setTag(tag === t.tag ? "" : t.tag)}>
            #{t.tag} · {t.count}
          </button>
        ))}
      </div>

      {busy ? <div className="map-empty"><FormattedMessage id="map.loading" /></div> : null}
      {err ? <div className="map-empty err">{err}</div> : null}
      {!busy && !err && filtered.length === 0 ? <div className="map-empty"><FormattedMessage id="map.empty" /></div> : null}

      {!busy && !err && filtered.length > 0 ? (
        <div className="map-scroll">
          <div className="map-projects">
            {groups.map((g) => (
              <section key={g.id} className={`map-project ${g.conflict ? "has-conflict" : ""}`}>
                <header>
                  <div>
                    <div className="map-project-name">{projectName(g.id, g.name)}</div>
                    <div className="map-project-meta">{intl.formatMessage({ id: "map.projectMeta" }, { count: g.nodes.length })}</div>
                  </div>
                  {g.conflict ? <span className="map-conflict-badge">{intl.formatMessage({ id: "map.conflictBadge" })}</span> : null}
                </header>
                <div className="map-cards">
                  {g.nodes.map((n) => (
                    <button
                      key={n.uid}
                      id={`map-card-${n.uid}`}
                      type="button"
                      title={n.title}
                      className={`map-card ${focusUid === n.uid ? "focused" : ""} ${n.trust === "falsified" ? "faded" : ""} ${n.conflict_group ? "conflict" : ""}`}
                      onClick={() => openEntry(n.uid)}
                    >
                      <span className="map-card-bar" style={{ background: colorFor(n) }} />
                      <span className="map-card-title">{n.title}</span>
                      <span className="map-card-meta">
                        {n.kind === "memory"
                          ? `${typeName(n)}${n.pinned ? ` · ${intl.formatMessage({ id: "map.pinned" })}` : ""}`
                          : `${typeName(n)} · ${label(intl, "status", n.trust || "active")}`}
                        {" "}×{n.evidence || 0}
                      </span>
                      {(n.tags || []).length ? (
                        <span className="map-card-tags">{(n.tags || []).slice(0, 3).map((t) => <em key={t}>#{t}</em>)}</span>
                      ) : null}
                      <span className="map-card-channel">
                        {Object.entries(n.channels || {}).map(([ch, c]) => (
                          <i key={ch} style={{ width: `${Math.max(6, (c / Math.max(n.evidence || 1, 1)) * 100)}%`, background: CHANNEL_COLOR[ch] || "var(--accent)" }} />
                        ))}
                      </span>
                      {n.conflict_group ? <span className="map-card-dot" title={intl.formatMessage({ id: "map.conflict" })} /> : null}
                    </button>
                  ))}
                </div>
              </section>
            ))}
          </div>
          <p className="map-footnote">
            <FormattedMessage id="map.footnote" values={{ links: data?.stats.links ?? 0, corpus: data?.stats.corpus ?? 0 }} />
          </p>
        </div>
      ) : null}
    </>
  );
}
