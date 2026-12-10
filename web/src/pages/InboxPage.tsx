import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { FormattedMessage, useIntl } from "react-intl";
import { api, apiGet, formatApiError, isAbortError } from "../lib/api";
import { label } from "../lib/labels";
import { Button } from "../components/Button";
import { Icon } from "../components/Icon";
import { RefreshButton } from "../components/RefreshButton";
import { LinkButton } from "../components/LinkButton";
import { InfoHint } from "../components/InfoHint";
import { Toast } from "../components/Toast";
import { useOpenEntry } from "../lib/navigation";
import { useDialog } from "../components/dialog/DialogProvider";

type ReviewItem = {
  uid: string;
  title: string;
  trust: string;
  exp_type?: string;
  confidence?: number;
  symptom?: string;
  fix_md?: string;
  applies_when?: string;
  invalid_when?: string;
  conflict_group?: string;
};

type Gap = {
  query: string;
  count: number;
  last_seen: number;
  project?: number;
  project_name?: string;
  status?: string;
  note?: string;
};

type GapStatus = "open" | "resolved" | "ignored";
type GapCounts = { open: number; resolved: number; ignored: number };
const EMPTY_COUNTS: GapCounts = { open: 0, resolved: 0, ignored: 0 };

function shortUid(uid: string): string {
  if (uid.length <= 18) return uid;
  return `${uid.slice(0, 8)}…${uid.slice(-8)}`;
}

export function InboxPage() {
  const intl = useIntl();
  const { confirm, promptReason } = useDialog();
  const openEntry = useOpenEntry();
  const [rows, setRows] = useState<ReviewItem[]>([]);
  const [gaps, setGaps] = useState<Gap[]>([]);
  const [searchParams, setSearchParams] = useSearchParams();
  const gapParam = searchParams.get("gap");
  // URL is the source of truth so a processed view is shareable and survives
  // a refresh; an unknown value falls back to the actionable queue.
  const gapStatus: GapStatus = gapParam === "resolved" || gapParam === "ignored" ? gapParam : "open";
  const setGapStatus = (next: GapStatus) => {
    const params = new URLSearchParams(searchParams);
    params.set("gap", next);
    setSearchParams(params, { replace: true });
  };
  const [gapCounts, setGapCounts] = useState<GapCounts>(EMPTY_COUNTS);
  const [busy, setBusy] = useState(true);
  const [pending, setPending] = useState(false);
  const actionLock = useRef(false);
  const [err, setErr] = useState("");
  const [toast, setToast] = useState<{ message: string; undo?: () => void } | null>(null);
  const notify = (message: string, undo?: () => void) => setToast({ message, undo });

  const loadSeq = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const load = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = ++loadSeq.current;
    setBusy(true);
    setErr("");
    try {
      const since = Math.floor(Date.now() / 1000) - 30 * 86400;
      const [review, gapOut] = await Promise.all([
        api<ReviewItem[]>("/api/v1/review/list", { trusts: ["proposed", "contested"], limit: 100 }, "POST", 15000, controller.signal),
        apiGet<{ items: Gap[]; counts?: GapCounts }>(
          `/api/v1/gaps?since=${since}&limit=100&status=${gapStatus}`,
          controller.signal,
        ),
      ]);
      if (seq !== loadSeq.current) return;
      setRows(review || []);
      setGaps(gapOut.items || []);
      setGapCounts(gapOut.counts || EMPTY_COUNTS);
    } catch (ex) {
      if (seq !== loadSeq.current || isAbortError(ex)) return;
      setErr(formatApiError(intl, ex));
      setRows([]);
      setGaps([]);
      setGapCounts(EMPTY_COUNTS);
    } finally {
      if (seq === loadSeq.current) {
        setBusy(false);
        if (abortRef.current === controller) abortRef.current = null;
      }
    }
  }, [intl, gapStatus]);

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

  // <details> does not close on outside click; keep only one gap menu open and
  // dismiss it when the user clicks elsewhere or presses Escape.
  useEffect(() => {
    function closeOpenMenus() {
      document.querySelectorAll<HTMLDetailsElement>("details.gap-menu[open]").forEach((menu) => {
        menu.open = false;
      });
    }
    function onPointer(event: MouseEvent) {
      const target = event.target as Node | null;
      if (!target) return;
      document.querySelectorAll<HTMLDetailsElement>("details.gap-menu[open]").forEach((menu) => {
        if (!menu.contains(target)) menu.open = false;
      });
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") closeOpenMenus();
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  function startAction() {
    if (actionLock.current) return false;
    actionLock.current = true;
    setPending(true);
    return true;
  }

  function endAction() {
    actionLock.current = false;
    setPending(false);
  }

  const groups = useMemo(() => {
    const map = new Map<string, ReviewItem[]>();
    for (const row of rows) {
      if (row.trust !== "contested") continue;
      const key = row.conflict_group || `_${row.uid}`;
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(row);
    }
    return [...map.values()].filter((g) => g.length >= 2);
  }, [rows]);

  const proposed = useMemo(() => rows.filter((r) => r.trust === "proposed"), [rows]);
  const groupsUids = useMemo(() => new Set(groups.flat().map((r) => r.uid)), [groups]);
  // Contested entries without a conflict group used to be fetched but never
  // rendered: they had no peer to compare and no action. They are exactly the
  // entries that need a human ruling, so give them their own queue.
  const orphans = useMemo(
    () => rows.filter((r) => r.trust === "contested" && !groupsUids.has(r.uid)),
    [rows, groupsUids],
  );
  const primary = groups[0];
  const extras = Math.max(0, groups.length - 1);

  async function resolve(uid: string, body: Record<string, unknown>, confirmText?: string) {
    if (confirmText) {
      const ok = await confirm({
        title: confirmText,
        confirmLabel: intl.formatMessage({ id: "inbox.rejectBoth" }),
        tone: "danger",
      });
      if (!ok) return;
    }
    if (!startAction()) return;
    setErr("");
    try {
      await api("/api/v1/review/resolve", { uid, note: "web-inbox", ...body });
      notify(intl.formatMessage({ id: "inbox.resolved" }));
      await load();
    } catch (ex) {
      setErr(formatApiError(intl, ex));
    } finally {
      endAction();
    }
  }

  async function approve(uid: string) {
    if (!startAction()) return;
    setErr("");
    try {
      await api("/api/v1/review/approve", { uid });
      notify(intl.formatMessage({ id: "review.action.approve" }));
      await load();
    } catch (ex) {
      setErr(formatApiError(intl, ex));
    } finally {
      endAction();
    }
  }

  async function reject(row: ReviewItem) {
    const reason = await promptReason({
      title: intl.formatMessage({ id: "review.rejectTitle" }),
      body: intl.formatMessage({ id: "review.rejectConfirm" }, { title: row.title }),
      label: intl.formatMessage({ id: "inbox.rejectReason" }),
      confirmLabel: intl.formatMessage({ id: "review.action.reject" }),
      required: true,
      tone: "danger",
    });
    if (reason === null) return;
    if (!startAction()) return;
    setErr("");
    try {
      await api("/api/v1/review/reject", { uid: row.uid, reason: reason.trim() || "web-reject" });
      notify(intl.formatMessage({ id: "review.action.reject" }));
      await load();
    } catch (ex) {
      setErr(formatApiError(intl, ex));
    } finally {
      endAction();
    }
  }

  async function approveAll() {
    const approved = await confirm({
      title: intl.formatMessage({ id: "inbox.approveAllConfirm" }, { count: proposed.length }),
      confirmLabel: intl.formatMessage({ id: "inbox.approveAll" }),
    });
    if (!approved) return;
    if (!startAction()) return;
    let ok = 0;
    try {
      for (const row of proposed) {
        try {
          await api("/api/v1/review/approve", { uid: row.uid });
          ok += 1;
        } catch {
          /* keep going; report the count at the end */
        }
      }
      notify(intl.formatMessage({ id: "review.bulkApproved" }, { count: ok }));
      await load();
    } finally {
      endAction();
    }
  }

  function closeGapMenu(target: HTMLElement) {
    const details = target.closest("details");
    if (details) details.open = false;
  }

  async function reopenSilently(query: string, note: string) {
    if (!startAction()) return;
    try {
      await api("/api/v1/gaps/resolve", { query, action: "reopen", note });
      await load();
    } catch (ex) {
      setErr(formatApiError(intl, ex));
    } finally {
      endAction();
    }
  }

  // A resolved gap is only trustworthy if it points at the entry that covers
  // it. Suggest the best search hit, but let the user paste any existing UID;
  // the API rejects an empty/unknown/archived covering entry.
  async function markResolved(g: Gap) {
    let suggestion: { uid: string; title: string } | undefined;
    try {
      // Browse, not search: suggesting a covering entry must not write a new
      // search audit event (which would inflate the gap it is trying to close).
      const found = await api<{ items?: { uid: string; title: string }[] }>("/api/v1/browse", {
        kinds: ["experience"],
        trusts: ["active", "proposed", "contested"],
        q: g.query,
        limit: 5,
      });
      suggestion = found.items?.[0];
    } catch {
      /* suggestion is best-effort; manual UID still works */
    }
    const uid = await promptReason({
      title: intl.formatMessage({ id: "inbox.gap.resolveTitle" }),
      body: suggestion
        ? intl.formatMessage(
            { id: "inbox.gap.resolveBody" },
            { title: suggestion.title, uid: suggestion.uid },
          )
        : intl.formatMessage({ id: "inbox.gap.resolveNoHit" }),
      label: intl.formatMessage({ id: "inbox.gap.resolveUidLabel" }),
      placeholder: "e_...",
      defaultValue: suggestion?.uid || "",
      required: true,
      confirmLabel: intl.formatMessage({ id: "inbox.gap.resolve" }),
    });
    if (uid === null) return;
    const covering = uid.trim();
    if (!startAction()) return;
    setErr("");
    try {
      await api("/api/v1/gaps/resolve", {
        query: g.query,
        action: "resolve",
        uid: covering,
        note: `covered by ${covering}`,
      });
      notify(intl.formatMessage({ id: "inbox.gap.resolvedToast" }), () => {
        void reopenSilently(g.query, "undo resolve");
      });
      await load();
    } catch (ex) {
      setErr(formatApiError(intl, ex));
    } finally {
      endAction();
    }
  }

  async function ignoreGap(query: string, reason: string) {
    if (!startAction()) return;
    setErr("");
    try {
      await api("/api/v1/gaps/resolve", { query, action: "ignore", note: reason });
      notify(intl.formatMessage({ id: "inbox.gap.ignoredToast" }), () => {
        void reopenSilently(query, `undo ignore: ${reason}`);
      });
      await load();
    } catch (ex) {
      setErr(formatApiError(intl, ex));
    } finally {
      endAction();
    }
  }

  async function ignoreOther(query: string) {
    const reason = await promptReason({
      title: intl.formatMessage({ id: "inbox.gap.otherTitle" }),
      body: query,
      label: intl.formatMessage({ id: "inbox.gap.otherLabel" }),
      confirmLabel: intl.formatMessage({ id: "inbox.gap.ignore" }),
      required: true,
    });
    if (reason === null) return;
    await ignoreGap(query, reason.trim());
  }

  async function reopenGap(query: string) {
    const note = await promptReason({
      title: intl.formatMessage({ id: "inbox.gap.reopenTitle" }),
      body: query,
      label: intl.formatMessage({ id: "inbox.gap.noteLabel" }),
      confirmLabel: intl.formatMessage({ id: "inbox.gap.reopen" }),
      required: true,
    });
    if (note === null) return;
    if (!startAction()) return;
    setErr("");
    try {
      await api("/api/v1/gaps/resolve", { query, action: "reopen", note: note.trim() });
      notify(intl.formatMessage({ id: "inbox.gap.reopenedToast" }));
      await load();
    } catch (ex) {
      setErr(formatApiError(intl, ex));
    } finally {
      endAction();
    }
  }

  return (
    <>
      <div className="page-head">
        <div>
          <div className="page-title-row">
            <h1 className="page-title">
              <FormattedMessage id="nav.inbox" />
            </h1>
            <InfoHint>
              <FormattedMessage id="inbox.subtitle" />
            </InfoHint>
          </div>
        </div>
        <div className="head-actions">
          <RefreshButton busy={busy} spinning={refreshing} disabled={pending} onClick={refresh} />
        </div>
      </div>

      {err ? <p className="err">{err}</p> : null}

      {!busy && rows.length === 0 && gaps.length === 0 ? (
        <div className="empty-state">
          <Icon name="inbox" size={20} />
          <p>
            <FormattedMessage id="inbox.empty" />
          </p>
        </div>
      ) : null}

      {groups.length > 0 ? (
        <section className="inbox-section">
          <div className="section-head">
            <h2>
              <FormattedMessage id="inbox.section.conflicts" />
            </h2>
            <span className="count">
              <FormattedMessage id="inbox.groupCount" values={{ groups: groups.length, rows: groups.reduce((n, g) => n + g.length, 0) }} />
            </span>
            {extras > 0 ? <span className="hint">+{extras}</span> : null}
          </div>

          {primary ? (
            <div className="conflict">
              {primary.slice(0, 2).map((row) => (
                <div className="conflict-col" key={row.uid}>
                  <div className="conflict-title">
                    {row.title}
                    <span className="uid">{row.uid}</span>
                  </div>
                  <div className="conflict-sym">
                    <FormattedMessage id="entry.field.symptom" />：{row.symptom || "—"}
                  </div>
                  <div className="conflict-sym">
                    <FormattedMessage id="entry.field.fix" />：{row.fix_md || "—"}
                  </div>
                  <div className="conflict-sym">
                    <FormattedMessage id="entry.field.appliesWhen" />：{row.applies_when || "—"}
                  </div>
                </div>
              ))}

              <div className="conflict-actions">
                <Button size="sm" disabled={pending} onClick={() => void resolve(primary[0].uid, { action: "adopt", keep: primary[0].uid })}>
                  <FormattedMessage id="inbox.keepLeft" />
                </Button>
                <Button size="sm" disabled={pending} onClick={() => void resolve(primary[0].uid, { action: "adopt", keep: primary[1]?.uid })}>
                  <FormattedMessage id="inbox.keepRight" />
                </Button>
                <Button size="sm" onClick={() => openEntry(primary[0].uid)}>
                  <FormattedMessage id="inbox.split" />
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={pending}
                  onClick={() =>
                    void resolve(
                      primary[0].uid,
                      { action: "reject_both" },
                      intl.formatMessage({ id: "inbox.rejectBothConfirm" }),
                    )
                  }
                >
                  <FormattedMessage id="inbox.rejectBoth" />
                </Button>
                <Button size="sm" variant="ghost" disabled={pending} onClick={() => void resolve(primary[0].uid, { action: "defer", review_after_days: 30 })}>
                  <FormattedMessage id="inbox.defer" />
                </Button>
                <span className="spacer" />
                <button type="button" className="link" onClick={() => openEntry(primary[0].uid)}>
                  <FormattedMessage id="inbox.compare" /> →
                </button>
              </div>
            </div>
          ) : null}
        </section>
      ) : null}

      {orphans.length > 0 ? (
        <section className="inbox-section">
          <div className="section-head">
            <h2>
              <FormattedMessage id="inbox.section.orphans" />
            </h2>
            <span className="count">
              <FormattedMessage id="inbox.orphanCount" values={{ count: orphans.length }} />
            </span>
          </div>
          <div className="queue">
            {orphans.map((row) => (
              <div className="queue-row" key={row.uid}>
                <span className="rail" />
                <div className="q-main">
                  <div className="q-title">
                    <button type="button" className="q-title-link" onClick={() => openEntry(row.uid)}>
                      {row.title}
                    </button>
                  </div>
                  <div className="q-sub">
                    {[
                      row.symptom,
                      row.exp_type ? label(intl, "expType", row.exp_type) : "",
                      row.confidence != null ? intl.formatMessage({ id: "inbox.confidence" }, { value: row.confidence }) : "",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </div>
                </div>
                <div className="q-meta q-uid" title={row.uid}>{shortUid(row.uid)}</div>
                <div className="q-actions">
                  <Button size="sm" disabled={pending} onClick={() => void approve(row.uid)}>
                    <FormattedMessage id="review.action.approve" />
                  </Button>
                  <Button size="sm" variant="ghost" disabled={pending} onClick={() => void reject(row)}>
                    <FormattedMessage id="review.action.reject" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {proposed.length > 0 ? (
        <section className="inbox-section">
          <div className="section-head">
            <h2>
              <FormattedMessage id="inbox.section.proposed" />
            </h2>
            <span className="count">
              <FormattedMessage id="inbox.proposedCount" values={{ count: proposed.length }} />
            </span>
            {proposed.length > 1 ? (
              <button type="button" className="link" style={{ marginInlineStart: "auto" }} disabled={pending} onClick={() => void approveAll()}>
                <FormattedMessage id="inbox.approveAll" />
              </button>
            ) : null}
          </div>
          <div className="queue">
            {proposed.map((row) => (
              <div className="queue-row" key={row.uid}>
                <span className="rail" />
                <div className="q-main">
                  <div className="q-title">
                    <button type="button" className="q-title-link" onClick={() => openEntry(row.uid)}>
                      {row.title}
                    </button>
                  </div>
                  <div className="q-sub">
                    {[
                      row.symptom,
                      row.exp_type ? label(intl, "expType", row.exp_type) : "",
                      row.confidence != null ? intl.formatMessage({ id: "inbox.confidence" }, { value: row.confidence }) : "",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </div>
                </div>
                <div className="q-meta">{row.applies_when ? "" : intl.formatMessage({ id: "inbox.missingApplies" })}</div>
                <div className="q-actions">
                  <Button size="sm" disabled={pending} onClick={() => void approve(row.uid)}>
                    <FormattedMessage id="review.action.approve" />
                  </Button>
                  <Button size="sm" variant="ghost" disabled={pending} onClick={() => void reject(row)}>
                    <FormattedMessage id="review.action.reject" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {gapCounts.open + gapCounts.resolved + gapCounts.ignored > 0 ? (
        <section className="inbox-section" style={{ marginBlockEnd: 0 }}>
          <div className="section-head">
            <h2>
              <FormattedMessage id="inbox.section.gaps" />
              <InfoHint>
                <FormattedMessage id="inbox.gap.windowNote" />
              </InfoHint>
            </h2>
            <div className="gap-tabs" role="tablist" aria-label={intl.formatMessage({ id: "inbox.gap.tabsLabel" })}>
              {(["open", "resolved", "ignored"] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  role="tab"
                  aria-selected={gapStatus === s}
                  className={`gap-tab ${gapStatus === s ? "active" : ""}`}
                  onClick={() => setGapStatus(s)}
                >
                  <FormattedMessage id={`inbox.gap.tab.${s}`} /> <b>{gapCounts[s]}</b>
                </button>
              ))}
            </div>
          </div>
          <div className="gap-list">
            {gaps.length === 0 ? (
              <div className="gap-empty">
                <FormattedMessage id="inbox.gap.empty" />
              </div>
            ) : (
              gaps.map((g) => (
                <div className="gap-row" key={g.query}>
                  <span className="gap-q">
                    <span className="gap-query-text">{g.query}</span>
                    {g.note ? (
                      <span className="gap-note" title={g.note}>
                        {g.note}
                      </span>
                    ) : null}
                  </span>
                  <span className="gap-n">×{g.count}</span>
                  <span className="gap-when">
                    {new Date(g.last_seen * 1000).toLocaleDateString(intl.locale)}
                    {g.project_name ? ` · ${g.project_name}` : ""}
                  </span>
                  <div className="gap-action">
                    {gapStatus === "open" ? (
                      <>
                        <LinkButton
                          variant="ghost"
                          to={`/?compose=experience&title=${encodeURIComponent(g.query)}&gap=${encodeURIComponent(g.query)}`}
                        >
                          <Icon name="plus" size={12} />
                          <FormattedMessage id="inbox.gap.record" />
                        </LinkButton>
                        <details className="gap-menu">
                          <summary
                            className="gap-menu-trigger"
                            aria-label={intl.formatMessage({ id: "inbox.gap.more" })}
                          >
                            ⋯
                          </summary>
                          <div className="gap-menu-panel">
                            <button
                              type="button"
                              className="gap-menu-item"
                              disabled={pending}
                              onClick={(e) => {
                                closeGapMenu(e.currentTarget);
                                void markResolved(g);
                              }}
                            >
                              <FormattedMessage id="inbox.gap.resolveMenu" />
                            </button>
                            <div className="gap-menu-label">
                              <FormattedMessage id="inbox.gap.ignoreMenu" />
                            </div>
                            <div className="gap-reasons">
                              {(["test", "tool", "cross_project", "duplicate", "wording"] as const).map((key) => (
                                <button
                                  key={key}
                                  type="button"
                                  className="gap-reason"
                                  disabled={pending}
                                  onClick={(e) => {
                                    closeGapMenu(e.currentTarget);
                                    void ignoreGap(g.query, intl.formatMessage({ id: `inbox.gap.reason.${key}` }));
                                  }}
                                >
                                  <FormattedMessage id={`inbox.gap.reason.${key}`} />
                                </button>
                              ))}
                              <button
                                type="button"
                                className="gap-reason"
                                disabled={pending}
                                onClick={(e) => {
                                  closeGapMenu(e.currentTarget);
                                  void ignoreOther(g.query);
                                }}
                              >
                                <FormattedMessage id="inbox.gap.reason.other" />
                              </button>
                            </div>
                          </div>
                        </details>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="link"
                        title={intl.formatMessage({ id: "inbox.gap.reopenHint" })}
                        disabled={pending}
                        onClick={() => void reopenGap(g.query)}
                      >
                        <FormattedMessage id="inbox.gap.reopen" />
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      ) : null}

      {toast ? (
        <Toast
          message={toast.message}
          onDone={() => setToast(null)}
          actionLabel={toast.undo ? intl.formatMessage({ id: "common.undo" }) : undefined}
          onAction={toast.undo}
          duration={toast.undo ? 5000 : 2200}
        />
      ) : null}
    </>
  );
}
