import { useCallback, useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { FormattedMessage, useIntl } from "react-intl";
import { api, apiGet, formatApiError } from "../lib/api";
import { activityDetail, label } from "../lib/labels";
import { relativeTime } from "../lib/activity";
import { Button } from "./Button";
import { Drawer } from "./Drawer";
import { Icon } from "./Icon";
import { Banner } from "./Banner";
import { ResolvePanel } from "./ResolvePanel";

type Related = {
  uid: string;
  relation?: string;
  title?: string;
  trust?: string;
  symptom?: string;
  fix_md?: string;
  applies_when?: string;
  invalid_when?: string;
  outcome?: string;
  confidence?: number;
};

type Resolution = { action: string; note: string; created_at: number };
type Chunk = { uid: string; ord: number; heading?: string; char_count: number; preview?: string };

type GetResult = {
  type: string;
  uid: string;
  entry: Record<string, unknown>;
  evidence?: Record<string, unknown>[];
  related?: Related[];
  resolutions?: Resolution[];
  chunks?: Chunk[];
};

type HistoryRow = {
  id: number;
  ts: number;
  agent?: string;
  action: string;
  target_type?: string;
  target_uid?: string;
  detail?: string;
};

function statusClass(trust: string): string {
  if (trust === "proposed") return "proposed";
  if (trust === "contested" || trust === "falsified") return "contested";
  return "active";
}

export function EntryDetail() {
  const intl = useIntl();
  const nav = useNavigate();
  const { uid = "" } = useParams();
  const [data, setData] = useState<GetResult | null>(null);
  const [err, setErr] = useState("");
  const [actionErr, setActionErr] = useState("");
  const [note, setNote] = useState("");
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    if (!uid) return;
    setErr("");
    try {
      const got = await api<GetResult>("/api/v1/get", { uid, include_raw: true });
      setData(got);
    } catch (ex) {
      setErr(formatApiError(intl, ex));
      setData(null);
    }
  }, [uid, intl]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    let alive = true;
    if (!uid) return;
    apiGet<{ items: HistoryRow[] }>(`/api/v1/activity?target_uid=${encodeURIComponent(uid)}&since=1&limit=50`)
      .then((out) => {
        if (alive) setHistory(out.items || []);
      })
      .catch(() => {
        if (alive) setHistory([]);
      });
    return () => {
      alive = false;
    };
  }, [uid]);

  const e = data?.entry || {};
  const trust = String(e.trust || e.status || "");
  const title = String(e.title || data?.uid || intl.formatMessage({ id: "entry.title" }));
  const lang = typeof e.lang === "string" ? e.lang : undefined;
  const canReview = data?.type === "experience" && (trust === "proposed" || trust === "contested");
  const canResolve =
    data?.type === "experience" && trust === "contested" && (data?.related?.length || 0) > 0 && Boolean(e.conflict_group);
  const canArchive = data?.type === "memory" || data?.type === "experience";
  const typeLabel = e.exp_type
    ? label(intl, "expType", String(e.exp_type))
    : e.mem_type
      ? label(intl, "memType", String(e.mem_type))
      : label(intl, "kind", data?.type || "unknown");
  const updated = Number(e.t_last_used || e.t_created || e.created_at || 0);
  const readCount = Number(e.use_count || 0);

  async function copyUid() {
    if (!data?.uid) return;
    try {
      await navigator.clipboard.writeText(data.uid);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard unavailable; the UID stays selectable.
    }
  }

  async function runAction(fn: () => Promise<unknown>, after?: () => void) {
    setBusy(true);
    setActionErr("");
    try {
      await fn();
      if (after) {
        after();
        return;
      }
      await load();
    } catch (ex) {
      setActionErr(formatApiError(intl, ex));
    } finally {
      setBusy(false);
    }
  }

  function approve() {
    if (!data) return;
    void runAction(() => api("/api/v1/review/approve", { uid: data.uid }));
  }

  function reject() {
    if (!data) return;
    const reason = window.prompt(intl.formatMessage({ id: "entry.rejectReason" }));
    if (reason === null) return;
    if (!window.confirm(intl.formatMessage({ id: "review.rejectConfirm" }, { title }))) return;
    void runAction(() => api("/api/v1/review/reject", { uid: data.uid, reason: reason.trim() || "web-reject" }));
  }

  function archive() {
    if (!data) return;
    const reason = window.prompt(intl.formatMessage({ id: "entry.archiveReason" }));
    if (reason === null) return;
    if (!window.confirm(intl.formatMessage({ id: "entry.archiveConfirm" }, { title }))) return;
    void runAction(() => api("/api/v1/archive", { uid: data.uid, reason: reason.trim() }), close);
  }

  const location = useLocation();
  const close = useCallback(() => {
    const background = (location.state as { background?: unknown } | null)?.background;
    if (background) nav(-1);
    else nav("/");
  }, [location, nav]);

  if (!data) {
    return (
      <Drawer label={intl.formatMessage({ id: "entry.title" })} onClose={close}>
        <div className="drawer-head">
          <div className="drawer-title-row">
            <span className="spacer" />
            <button type="button" className="icon-btn" onClick={close} aria-label={intl.formatMessage({ id: "common.close" })}>
              <Icon name="x" size={16} />
            </button>
          </div>
          <div className="drawer-sub">
            {err ? <span className="err">{err}</span> : <span>{intl.formatMessage({ id: "common.loading" })}</span>}
          </div>
        </div>
        <div className="drawer-body" />
      </Drawer>
    );
  }

  return (
    <Drawer label={title} onClose={close}>
        <div className="inspector-head">
          <div className="inspector-top">
            <h2 className="inspector-title" lang={lang}>
              {title}
            </h2>
            <div className="inspector-actions">
              <button type="button" className="icon-btn" onClick={() => void copyUid()} title={data.uid} aria-label={intl.formatMessage({ id: "entry.copyUid" })}>
                <Icon name="copy" size={15} />
              </button>
              {canArchive ? (
                <button type="button" className="icon-btn" onClick={archive} title={intl.formatMessage({ id: "entry.archive" })} aria-label={intl.formatMessage({ id: "entry.archive" })}>
                  <Icon name="archive" size={15} />
                </button>
              ) : null}
              <button type="button" className="icon-btn" onClick={close} title={intl.formatMessage({ id: "common.close" })} aria-label={intl.formatMessage({ id: "common.close" })}>
                <Icon name="x" size={16} />
              </button>
            </div>
          </div>
          <div className="inspector-sub">
            <span className={`status ${statusClass(trust)}`}>
              <span className="dot" />
              {label(intl, "status", trust)}
            </span>
            <span className="meta-sep">·</span>
            <span>{typeLabel}</span>
            {updated ? (
              <>
                <span className="meta-sep">·</span>
                <span>{relativeTime(intl, updated)}</span>
              </>
            ) : null}
            {readCount > 0 ? (
              <>
                <span className="meta-sep">·</span>
                <span>
                  <FormattedMessage id="entry.readCount" values={{ count: readCount }} />
                </span>
              </>
            ) : null}
          </div>
          {canReview ? (
            <div className="drawer-actions">
              <Button size="sm" onClick={approve} disabled={busy}>
                <FormattedMessage id="review.action.approve" />
              </Button>
              <Button size="sm" variant="ghost" onClick={reject} disabled={busy}>
                <FormattedMessage id="review.action.reject" />
              </Button>
            </div>
          ) : null}
        </div>

        <div className="inspector-body">
          {err ? <p className="err">{err}</p> : null}
          {actionErr ? <p className="err">{actionErr}</p> : null}
          <p className="meta mono" style={{ marginBlock: "0 10px" }}>
            {data.uid}
            {copied ? <span className="meta"> · {intl.formatMessage({ id: "entry.copiedUid" })}</span> : null}
          </p>

          {trust === "contested" ? (
            <Banner kind="contested">
              <FormattedMessage id="entry.banner.contested" />
            </Banner>
          ) : null}
          {trust === "proposed" ? (
            <Banner kind="proposed">
              <FormattedMessage id="entry.banner.proposed" />
            </Banner>
          ) : null}

          <div className="section">
            <dl className="kv">
              <dt>
                <FormattedMessage id="entry.field.scope" />
              </dt>
              <dd>
                {label(intl, "scope", String(e.scope))}
                {e.scope_ref ? `/${String(e.scope_ref)}` : ""}
              </dd>
              {e.confidence != null ? (
                <>
                  <dt>
                    <FormattedMessage id="entry.field.confidence" />
                  </dt>
                  <dd className="tnum">{String(e.confidence)}</dd>
                </>
              ) : null}
              {e.outcome ? (
                <>
                  <dt>
                    <FormattedMessage id="entry.field.outcome" />
                  </dt>
                  <dd>{label(intl, "outcome", String(e.outcome))}</dd>
                </>
              ) : null}
              {e.conflict_group ? (
                <>
                  <dt>
                    <FormattedMessage id="entry.field.conflictGroup" />
                  </dt>
                  <dd className="mono">{String(e.conflict_group)}</dd>
                </>
              ) : null}
            </dl>
          </div>

          {e.symptom || e.body_md ? (
            <div className="section">
              <div className="section-title">
                <FormattedMessage id="entry.summary" />
              </div>
              <div className="copy-text">{String(e.symptom || e.body_md)}</div>
            </div>
          ) : null}

          {e.fix_md ? (
            <div className="section">
              <div className="section-title">
                <FormattedMessage id="entry.solution" />
              </div>
              <pre className="code" lang={lang}>
                {String(e.fix_md)}
              </pre>
            </div>
          ) : null}

          {e.applies_when || e.invalid_when ? (
            <div className="section">
              <div className="section-title">
                <FormattedMessage id="entry.boundary" />
              </div>
              <dl className="kv">
                {e.applies_when ? (
                  <>
                    <dt>
                      <FormattedMessage id="entry.field.appliesWhen" />
                    </dt>
                    <dd>{String(e.applies_when)}</dd>
                  </>
                ) : null}
                {e.invalid_when ? (
                  <>
                    <dt>
                      <FormattedMessage id="entry.field.invalidWhen" />
                    </dt>
                    <dd>{String(e.invalid_when)}</dd>
                  </>
                ) : null}
              </dl>
            </div>
          ) : null}

          {data.type === "chunk" && e.text ? (
            <div className="section">
              <div className="section-title">
                <FormattedMessage id="entry.chunk.text" />
              </div>
              <pre className="code" lang={lang}>
                {String(e.text)}
              </pre>
            </div>
          ) : null}

          {data.type === "source" ? (
            <div className="section">
              <div className="section-title">
                <FormattedMessage id="entry.source.meta" />
              </div>
              <dl className="kv">
                <dt>
                  <FormattedMessage id="entry.source.format" />
                </dt>
                <dd>{String(e.format || "—")}</dd>
                <dt>
                  <FormattedMessage id="entry.source.chars" />
                </dt>
                <dd className="tnum">{String(e.char_count || 0)}</dd>
                <dt>
                  <FormattedMessage id="entry.source.chunks" />
                </dt>
                <dd className="tnum">{String(e.chunk_count || 0)}</dd>
              </dl>
              {data.chunks && data.chunks.length > 0 ? (
                <ul className="chunk-list">
                  {data.chunks.slice(0, 6).map((c) => (
                    <li key={c.uid}>
                      <Link to={`/m/${encodeURIComponent(c.uid)}`} className="mono">
                        {c.heading || `#${c.ord}`}
                      </Link>
                      <span className="faint"> · {c.char_count}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}

          {canResolve ? <ResolvePanel uid={data.uid} entry={e} peer={data.related?.[0]} onDone={load} /> : null}

          {data.evidence && data.evidence.length > 0 ? (
            <div className="section">
              <div className="section-title">
                <FormattedMessage id="entry.evidence" />
              </div>
              {data.evidence.map((ev, i) => (
                <div className="evidence" key={i}>
                  {ev.quote || ev.excerpt ? <span>{String(ev.quote || ev.excerpt)}</span> : null}
                  <div className="who">
                    {label(intl, "evidenceRole", String(ev.role || "support"))}
                    {ev.channel ? ` · ${label(intl, "channel", String(ev.channel))}` : ""}
                  </div>
                </div>
              ))}
            </div>
          ) : null}

          <div className="section">
            <div className="section-title">
              <FormattedMessage id="entry.history" />
            </div>
            {history.length ? (
              <ul className="history">
                {history.slice(0, 6).map((h) => (
                  <li key={h.id}>
                    <time>{new Date(h.ts * 1000).toLocaleString(intl.locale, { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })}</time>
                    <span className={`dot ${h.action === "reject" ? "warn" : h.action === "verify" || h.action === "archive" ? "ok" : ""}`} />
                    <span>
                      {label(intl, "activityAction", h.action)} <span className="faint">· {activityDetail(intl, h.detail)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="meta">
                <FormattedMessage id="entry.historyEmpty" />
              </p>
            )}
          </div>

          {data.related && data.related.length > 0 ? (
            <div className="section">
              <div className="section-title">
                <FormattedMessage id="entry.related" />
              </div>
              <ul className="related">
                {data.related.map((r) => (
                  <li key={r.uid}>
                    <Link to={`/m/${encodeURIComponent(r.uid)}`}>{r.title || r.uid}</Link>
                    <span className="faint">{label(intl, "status", r.trust || "active")}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {data.type === "memory" || data.type === "experience" ? (
            <div className="section">
              <div className="section-title">
                <FormattedMessage id="entry.feedback" />
              </div>
              <textarea
                className="field-control"
                value={note}
                onChange={(ev) => setNote(ev.target.value)}
                placeholder={intl.formatMessage({ id: "entry.feedbackNote" })}
                style={{ minHeight: "3.5rem" }}
              />
              <div className="row-actions" style={{ marginBlockStart: "6px" }}>
                {(["helpful", "wrong", "stale"] as const).map((outcome) => (
                  <Button
                    key={outcome}
                    size="sm"
                    variant="ghost"
                    className={outcome === "wrong" ? "danger-text" : ""}
                    disabled={busy}
                    onClick={() =>
                      void runAction(async () => {
                        await api("/api/v1/feedback", { uid: data.uid, outcome, note });
                        setNote("");
                      })
                    }
                  >
                    <FormattedMessage id={`entry.feedback.${outcome}`} />
                  </Button>
                ))}
              </div>
            </div>
          ) : null}

          <details className="meta">
            <summary>{intl.formatMessage({ id: "entry.technical" })}</summary>
            <pre className="code" style={{ maxHeight: "16rem", overflow: "auto", marginBlockStart: "6px" }}>
              {JSON.stringify(data, null, 2)}
            </pre>
          </details>
        </div>
    </Drawer>
  );
}
