import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { FormattedMessage, useIntl } from "react-intl";
import { api, apiGet, formatApiError } from "../lib/api";
import { label } from "../lib/labels";
import { Button } from "../components/Button";
import { Icon } from "../components/Icon";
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

type Gap = { query: string; count: number; last_seen: number };

export function InboxPage() {
  const intl = useIntl();
  const { confirm, promptReason } = useDialog();
  const openEntry = useOpenEntry();
  const [rows, setRows] = useState<ReviewItem[]>([]);
  const [gaps, setGaps] = useState<Gap[]>([]);
  const [busy, setBusy] = useState(true);
  const [err, setErr] = useState("");
  const [toast, setToast] = useState("");

  const load = useCallback(async () => {
    setBusy(true);
    setErr("");
    try {
      const since = Math.floor(Date.now() / 1000) - 30 * 86400;
      const [review, gapOut] = await Promise.all([
        api<ReviewItem[]>("/api/v1/review/list", { trusts: ["proposed", "contested"], limit: 100 }),
        apiGet<{ items: Gap[] }>(`/api/v1/gaps?since=${since}&limit=100`),
      ]);
      setRows(review || []);
      setGaps(gapOut.items || []);
    } catch (ex) {
      setErr(formatApiError(intl, ex));
      setRows([]);
      setGaps([]);
    } finally {
      setBusy(false);
    }
  }, [intl]);

  useEffect(() => {
    void load();
  }, [load]);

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
    setErr("");
    try {
      await api("/api/v1/review/resolve", { uid, note: "web-inbox", ...body });
      setToast(intl.formatMessage({ id: "inbox.resolved" }));
      await load();
    } catch (ex) {
      setErr(formatApiError(intl, ex));
    }
  }

  async function approve(uid: string) {
    setErr("");
    try {
      await api("/api/v1/review/approve", { uid });
      setToast(intl.formatMessage({ id: "review.action.approve" }));
      await load();
    } catch (ex) {
      setErr(formatApiError(intl, ex));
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
    setErr("");
    try {
      await api("/api/v1/review/reject", { uid: row.uid, reason: reason.trim() || "web-reject" });
      setToast(intl.formatMessage({ id: "review.action.reject" }));
      await load();
    } catch (ex) {
      setErr(formatApiError(intl, ex));
    }
  }

  async function approveAll() {
    const approved = await confirm({
      title: intl.formatMessage({ id: "inbox.approveAllConfirm" }, { count: proposed.length }),
      confirmLabel: intl.formatMessage({ id: "inbox.approveAll" }),
    });
    if (!approved) return;
    let ok = 0;
    for (const row of proposed) {
      try {
        await api("/api/v1/review/approve", { uid: row.uid });
        ok += 1;
      } catch {
        /* keep going; report the count at the end */
      }
    }
    setToast(intl.formatMessage({ id: "review.bulkApproved" }, { count: ok }));
    await load();
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="page-title">
            <FormattedMessage id="nav.inbox" />
          </h1>
          <p className="page-sub">
            <FormattedMessage id="inbox.subtitle" />
          </p>
        </div>
        <div className="head-actions">
          <button
            type="button"
            className="icon-btn"
            title={intl.formatMessage({ id: "common.refresh" })}
            aria-label={intl.formatMessage({ id: "common.refresh" })}
            onClick={() => void load()}
          >
            <Icon name="refresh" size={15} />
          </button>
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
                <Button size="sm" onClick={() => void resolve(primary[0].uid, { action: "adopt", keep: primary[0].uid })}>
                  <FormattedMessage id="inbox.keepLeft" />
                </Button>
                <Button size="sm" onClick={() => void resolve(primary[0].uid, { action: "adopt", keep: primary[1]?.uid })}>
                  <FormattedMessage id="inbox.keepRight" />
                </Button>
                <Button size="sm" onClick={() => openEntry(primary[0].uid)}>
                  <FormattedMessage id="inbox.split" />
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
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
                <Button size="sm" variant="ghost" onClick={() => void resolve(primary[0].uid, { action: "defer", review_after_days: 30 })}>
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
              <button type="button" className="link" style={{ marginInlineStart: "auto" }} onClick={() => void approveAll()}>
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
                      row.confidence != null ? `confidence ${row.confidence}` : "",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </div>
                </div>
                <div className="q-meta">{row.applies_when ? "" : intl.formatMessage({ id: "inbox.missingApplies" })}</div>
                <div className="q-actions">
                  <Button size="sm" onClick={() => void approve(row.uid)}>
                    <FormattedMessage id="review.action.approve" />
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => void reject(row)}>
                    <FormattedMessage id="review.action.reject" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {gaps.length > 0 ? (
        <section className="inbox-section" style={{ marginBlockEnd: 0 }}>
          <div className="section-head">
            <h2>
              <FormattedMessage id="inbox.section.gaps" />
            </h2>
            <span className="count">
              <FormattedMessage id="inbox.gapCount" values={{ count: gaps.length }} />
            </span>
            <span className="hint">
              <FormattedMessage id="inbox.gapHint" />
            </span>
          </div>
          <div className="gap-list">
            {gaps.map((g) => (
              <div className="gap-row" key={g.query}>
                <span className="gap-q">{g.query}</span>
                <span className="gap-n">×{g.count}</span>
                <span className="gap-when">{new Date(g.last_seen * 1000).toLocaleDateString(intl.locale)}</span>
                <span className="gap-action">
                  <Link className="link" to={`/?compose=experience&title=${encodeURIComponent(g.query)}`}>
                    <FormattedMessage id="inbox.gap.record" />
                  </Link>
                </span>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {toast ? <Toast message={toast} onDone={() => setToast("")} /> : null}
    </>
  );
}
