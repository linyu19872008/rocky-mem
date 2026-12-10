import { useCallback, useEffect, useMemo, useState } from "react";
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
import { RelationsMini } from "./RelationsMini";
import { CopyButton } from "./CopyButton";
import { useDialog } from "./dialog/DialogProvider";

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
  tags?: string[];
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
  const { promptReason } = useDialog();
  const nav = useNavigate();
  const { uid = "" } = useParams();
  const [data, setData] = useState<GetResult | null>(null);
  const [err, setErr] = useState("");
  const [actionErr, setActionErr] = useState("");
  const [note, setNote] = useState("");
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [showAllHistory, setShowAllHistory] = useState(false);
  const [copiedEntry, setCopiedEntry] = useState(false);
  const [busy, setBusy] = useState(false);
  const [ratingDraft, setRatingDraft] = useState("8.0");
  const [ratingNote, setRatingNote] = useState("");
  const [ratingBusy, setRatingBusy] = useState(false);
  const [ratingMsg, setRatingMsg] = useState("");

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
  const typeKey = data?.type === "memory" ? "memory" : String(e.exp_type || "unknown");
  const projectName = typeof e.project_name === "string" ? e.project_name : "";
  const scope = String(e.scope || "");
  const scopeRef = String(e.scope_ref || "");
  const projectValue = projectName || (scope === "project" && scopeRef ? `${label(intl, "scope", scope)} #${scopeRef}` : label(intl, "scope", scope));
  const ratingAvg = Number(e.rating_avg || 0);
  const ratingCount = Number(e.rating_count || 0);
  const hasRatings = ratingCount > 0;
  const confidence = Number(e.confidence);
  const hasConfidence = e.confidence != null && Number.isFinite(confidence);
  const confidencePct = Math.round(confidence * 100);
  const confidenceTone = confidence >= 0.8 ? "high" : confidence >= 0.5 ? "mid" : "low";
  const outcome = String(e.outcome || "");
  const outcomeTone = outcome === "success" ? "success" : outcome === "failed" ? "failed" : "unknown";

  async function copyEntryMarkdown() {
    if (!data) return;
    const lines = [
      `# ${title}`,
      "",
      `UID: ${data.uid}`,
      `${intl.formatMessage({ id: "entry.field.status" })}: ${label(intl, "status", trust)}`,
      `${intl.formatMessage({ id: "entry.field.type" })}: ${typeLabel}`,
      `${intl.formatMessage({ id: "entry.field.project" })}: ${projectValue}`,
      "",
      `## ${intl.formatMessage({ id: "entry.summary" })}`,
      String(e.symptom || e.body_md || "—"),
      "",
      `## ${intl.formatMessage({ id: "entry.solution" })}`,
      String(e.fix_md || "—"),
      "",
      `## ${intl.formatMessage({ id: "entry.boundary" })}`,
      String(e.applies_when || "—"),
      String(e.invalid_when || "—"),
      "",
      `## ${intl.formatMessage({ id: "map.tags" })}`,
      (data.tags || []).map((tag) => `#${tag}`).join(" ") || "—",
      "",
      `## ${intl.formatMessage({ id: "entry.evidence" })}`,
      (data.evidence || []).map((ev) => `- ${String(ev.quote || ev.excerpt || "—")}`).join("\n") || "—",
    ];
    if (!navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopiedEntry(true);
      window.setTimeout(() => setCopiedEntry(false), 1500);
    } catch {
      setCopiedEntry(false);
    }
  }

  const historyGroups = useMemo(() => {
    const groups: { key: number; action: string; detail?: string; ts: number; count: number }[] = [];
    for (const row of history) {
      const last = groups[groups.length - 1];
      if (last && last.action === row.action && last.detail === row.detail) {
        last.count += 1;
        last.ts = Math.max(last.ts, row.ts);
      } else {
        groups.push({ key: row.id, action: row.action, detail: row.detail, ts: row.ts, count: 1 });
      }
    }
    return groups;
  }, [history]);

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

  async function reject() {
    if (!data) return;
    const reason = await promptReason({
      title: intl.formatMessage({ id: "review.rejectTitle" }),
      body: intl.formatMessage({ id: "review.rejectConfirm" }, { title }),
      label: intl.formatMessage({ id: "entry.rejectReason" }),
      confirmLabel: intl.formatMessage({ id: "review.action.reject" }),
      required: true,
      tone: "danger",
    });
    if (reason === null) return;
    await runAction(() => api("/api/v1/review/reject", { uid: data.uid, reason }));
  }

  async function archive() {
    if (!data) return;
    const reason = await promptReason({
      title: intl.formatMessage({ id: "entry.archiveTitle" }),
      body: intl.formatMessage({ id: "entry.archiveConfirm" }, { title }),
      label: intl.formatMessage({ id: "entry.archiveReason" }),
      confirmLabel: intl.formatMessage({ id: "entry.archive" }),
      required: true,
      tone: "danger",
    });
    if (reason === null) return;
    await runAction(() => api("/api/v1/archive", { uid: data.uid, reason }), close);
  }

  const location = useLocation();
  const background = (location.state as { background?: { pathname?: string; search?: string } } | null)?.background;
  // The drawer is already sitting on top of the map when opened from a map
  // card (or a direct /m/:uid URL). In that context "Open in map" would only
  // reset filters and close the drawer, so keep it out of the relations block.
  const inMapContext =
    !background ||
    (background.pathname === "/" && new URLSearchParams(background.search || "").get("view") !== "list");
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
    <Drawer label={title} onClose={close} className={`entry-drawer tone-${statusClass(trust)}`}>
        <div className="inspector-head">
          <div className="inspector-top">
            <h2 className="inspector-title" lang={lang}>
              {title}
            </h2>
            <div className="inspector-actions">
              {canArchive ? (
                <details className="entry-more">
                  <summary className="icon-btn" title={intl.formatMessage({ id: "entry.more" })} aria-label={intl.formatMessage({ id: "entry.more" })}>
                    <Icon name="more" size={16} />
                  </summary>
                  <div className="entry-more-menu">
                    <button type="button" className="entry-more-copy" onClick={() => void copyEntryMarkdown()}>
                      <Icon name={copiedEntry ? "check" : "copy"} size={14} />
                      <FormattedMessage id={copiedEntry ? "entry.copied" : "entry.copyMarkdown"} />
                    </button>
                    <button type="button" className="danger-text" onClick={archive}>
                      <Icon name="archive" size={14} />
                      <FormattedMessage id="entry.archive" />
                    </button>
                  </div>
                </details>
              ) : null}
              <button type="button" className="icon-btn" onClick={close} title={intl.formatMessage({ id: "common.close" })} aria-label={intl.formatMessage({ id: "common.close" })}>
                <Icon name="x" size={16} />
              </button>
            </div>
          </div>
          <div className="inspector-sub">
            <span className={`status status-pill ${statusClass(trust)}`}>
              <span className="dot" />
              {label(intl, "status", trust)}
            </span>
            <span className={`type-chip type-${typeKey}`}>{typeLabel}</span>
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
          <div className="uid-row">
            <span className="uid-label">UID</span>
            <code className="uid-value" title={data.uid}>{data.uid}</code>
            <CopyButton
              value={data.uid}
              label={intl.formatMessage({ id: "entry.copyUid" })}
              copiedLabel={intl.formatMessage({ id: "entry.copiedUid" })}
              showStatus
              className="uid-copy"
            />
          </div>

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

          <div className="entry-stats">
            <div className="entry-stat">
              <span><FormattedMessage id="entry.field.project" /></span>
              <b>{projectValue}</b>
            </div>
            {hasConfidence ? (
              <div className={`entry-stat confidence-${confidenceTone}`}>
                <span><FormattedMessage id="entry.field.confidence" /></span>
                <b>{confidencePct}% · <FormattedMessage id={`entry.confidence.${confidenceTone}`} /></b>
                <i className="confidence-bar"><b style={{ width: `${Math.max(4, Math.min(100, confidencePct))}%` }} /></i>
              </div>
            ) : null}
            {outcome ? (
              <div className={`entry-stat outcome-${outcomeTone}`}>
                <span><FormattedMessage id="entry.field.outcome" /></span>
                <b>{label(intl, "outcome", outcome)}</b>
              </div>
            ) : null}
          </div>
          {e.conflict_group ? (
            <div className="conflict-group-row">
              <span><FormattedMessage id="entry.field.conflictGroup" /></span>
              <code>{String(e.conflict_group)}</code>
              <CopyButton
                value={String(e.conflict_group)}
                label={intl.formatMessage({ id: "entry.copyConflictGroup" })}
                copiedLabel={intl.formatMessage({ id: "entry.copied" })}
              />
            </div>
          ) : null}

          {e.symptom || e.body_md ? (
            <div className="section section-summary">
              <div className="section-title">
                <FormattedMessage id="entry.summary" />
              </div>
              <div className="copy-text">{String(e.symptom || e.body_md)}</div>
            </div>
          ) : null}

          {e.fix_md ? (
            <div className="section section-solution">
              <div className="section-title-row">
                <div className="section-title">
                  <FormattedMessage id="entry.solution" />
                </div>
                <CopyButton
                  value={String(e.fix_md)}
                  label={intl.formatMessage({ id: "entry.copySolution" })}
                  copiedLabel={intl.formatMessage({ id: "entry.copied" })}
                />
              </div>
              <pre className="code" lang={lang}>
                {String(e.fix_md)}
              </pre>
            </div>
          ) : null}

          {e.applies_when || e.invalid_when ? (
            <div className="section section-boundary">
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

          <div className="section section-relations">
            <div className="section-title">
              <FormattedMessage id="entry.relations" />
            </div>
            <RelationsMini
              uid={data.uid}
              title={title}
              tags={data.tags || []}
              evidence={data.evidence || []}
              related={data.related || []}
              onTag={(tag) => nav(`/?view=map&tag=${encodeURIComponent(tag)}`)}
              onRelated={(relatedUid) => nav(`/m/${encodeURIComponent(relatedUid)}`, { state: location.state })}
            />
            {!inMapContext ? (
              <Link className="button-like" to={`/?view=map&focus=${encodeURIComponent(data.uid)}`} style={{ marginTop: 8 }}>
                <FormattedMessage id="entry.openMap" />
              </Link>
            ) : null}
          </div>

          {data.evidence && data.evidence.length > 0 ? (
            <div className="section section-evidence">
              <div className="section-title">
                <FormattedMessage id="entry.evidence" />
              </div>
              {data.evidence.map((ev, i) => {
                const channel = String(ev.channel || "agent");
                const quote = String(ev.quote || ev.excerpt || "");
                return (
                  <div className={`evidence evidence-${channel}`} key={i}>
                    <div className="evidence-head">
                      <span>{label(intl, "evidenceRole", String(ev.role || "support"))}</span>
                      <span>{label(intl, "channel", channel)}</span>
                      {quote ? (
                        <CopyButton
                          value={quote}
                          label={intl.formatMessage({ id: "entry.copyQuote" })}
                          copiedLabel={intl.formatMessage({ id: "entry.copied" })}
                        />
                      ) : null}
                    </div>
                    {quote ? <span>{quote}</span> : null}
                  </div>
                );
              })}
            </div>
          ) : null}

          <div className="section">
            <div className="section-title">
              <FormattedMessage id="entry.history" />
            </div>
            {history.length ? (
              <>
                <ul className="history">
                  {historyGroups.slice(0, showAllHistory ? historyGroups.length : 6).map((h) => (
                    <li key={h.key}>
                      <time>{new Date(h.ts * 1000).toLocaleString(intl.locale, { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })}</time>
                      <span className={`dot ${h.action === "reject" ? "warn" : h.action === "verify" || h.action === "archive" ? "ok" : ""}`} />
                      <span>
                        {label(intl, "activityAction", h.action)}
                        {h.count > 1 ? <span className="history-count"> ×{h.count}</span> : null}
                        <span className="faint"> · {activityDetail(intl, h.detail)}</span>
                      </span>
                    </li>
                  ))}
                </ul>
                {historyGroups.length > 6 ? (
                  <button type="button" className="link history-more" onClick={() => setShowAllHistory((value) => !value)}>
                    <FormattedMessage id={showAllHistory ? "entry.historyLess" : "entry.historyMore"} values={{ count: historyGroups.length }} />
                  </button>
                ) : null}
              </>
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

          {data.type === "experience" ? (
            <div className="section section-rating">
              <div className="section-title">
                <FormattedMessage id="entry.rating" />
              </div>
              <div className="rating-summary">
                <b>{hasRatings ? ratingAvg.toFixed(1) : "—"}</b>
                <span>/10</span>
                <small>
                  {hasRatings
                    ? intl.formatMessage({ id: "entry.rating.count" }, { count: ratingCount })
                    : intl.formatMessage({ id: "entry.rating.none" })}
                </small>
              </div>
              <p className="meta rating-hint"><FormattedMessage id="entry.rating.hint" /></p>
              <div className="rating-editor">
                <input
                  className="field-control rating-score"
                  type="number"
                  min="0"
                  max="10"
                  step="0.1"
                  value={ratingDraft}
                  onChange={(ev) => setRatingDraft(ev.target.value)}
                  aria-label={intl.formatMessage({ id: "entry.rating.placeholder" })}
                  placeholder={intl.formatMessage({ id: "entry.rating.placeholder" })}
                />
                <input
                  className="field-control"
                  value={ratingNote}
                  onChange={(ev) => setRatingNote(ev.target.value)}
                  placeholder={intl.formatMessage({ id: "entry.rating.note" })}
                  aria-label={intl.formatMessage({ id: "entry.rating.note" })}
                />
                <Button
                  size="sm"
                  disabled={ratingBusy}
                  onClick={() => {
                    const score = Number(ratingDraft);
                    if (!Number.isFinite(score) || score < 0 || score > 10) {
                      setRatingMsg(intl.formatMessage({ id: "entry.rating.invalid" }));
                      return;
                    }
                    setRatingBusy(true);
                    setRatingMsg("");
                    void api<{ rating_avg: number; rating_count: number; rating_smoothed: number }>("/api/v1/rate", {
                      uid: data.uid,
                      score,
                      note: ratingNote,
                    })
                      .then((out) => {
                        setData((prev) =>
                          prev
                            ? {
                                ...prev,
                                entry: {
                                  ...prev.entry,
                                  rating_avg: out.rating_avg,
                                  rating_count: out.rating_count,
                                  rating_smoothed: out.rating_smoothed,
                                },
                              }
                            : prev,
                        );
                        setRatingMsg(intl.formatMessage({ id: "entry.rating.saved" }, { score: score.toFixed(1) }));
                        setRatingNote("");
                      })
                      .catch((ex) => setRatingMsg(formatApiError(intl, ex)))
                      .finally(() => setRatingBusy(false));
                  }}
                >
                  {ratingBusy ? <FormattedMessage id="common.saving" /> : <FormattedMessage id="entry.rating.submit" />}
                </Button>
              </div>
              {ratingMsg ? <p className="meta rating-message">{ratingMsg}</p> : null}
            </div>
          ) : null}

          {data.type === "memory" || data.type === "experience" ? (
            <div className="section section-feedback">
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
                    className={`feedback-btn feedback-${outcome}`}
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
