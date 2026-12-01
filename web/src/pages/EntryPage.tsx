import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { FormattedMessage, useIntl } from "react-intl";
import { api, formatApiError } from "../lib/api";
import { label } from "../lib/labels";
import { Button } from "../components/Button";
import { TrustBadge } from "../components/Badge";
import { Banner } from "../components/Banner";
import { DataCard } from "../components/DataCard";
import { PageHeader } from "../components/PageHeader";
import { ResolvePanel } from "../components/ResolvePanel";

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

type GetResult = {
  type: string;
  uid: string;
  entry: Record<string, unknown>;
  evidence?: Record<string, unknown>[];
  related?: Related[];
  resolutions?: Resolution[];
};

function field(label: string, val: unknown) {
  if (val === undefined || val === null || val === "") return null;
  return (
    <div className="field">
      <b>{label}:</b> {String(val)}
    </div>
  );
}

function Col({
  title,
  href,
  trust,
  fields,
  cls,
}: {
  title: string;
  href?: string;
  trust?: string;
  fields: [string, unknown][];
  cls: string;
}) {
  return (
    <div className={`col ${cls}`}>
      <h3>
        {href ? <Link to={href}>{title}</Link> : title} <TrustBadge trust={trust} />
      </h3>
      {fields.map(([label, val]) =>
        val === undefined || val === null || val === "" ? null : (
          <div key={label}>
            <div className="label">{label}</div>
            <pre>{String(val)}</pre>
          </div>
        ),
      )}
    </div>
  );
}

export function EntryPage() {
  const intl = useIntl();
  const [params, setParams] = useSearchParams();
  const uid = (params.get("uid") || "").trim();
  const [status, setStatus] = useState("");
  const [err, setErr] = useState("");
  const [data, setData] = useState<GetResult | null>(null);
  const [note, setNote] = useState("");
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    if (!uid) {
      setData(null);
      setStatus(intl.formatMessage({ id: "entry.openPrompt" }));
      return;
    }
    setErr("");
    setStatus(intl.formatMessage({ id: "entry.loading" }, { uid }));
    try {
      const got = await api<GetResult>("/api/v1/get", { uid, include_raw: true });
      setData(got);
      setStatus(`${label(intl, "kind", got.type)} · ${got.uid}`);
    } catch (ex) {
      setErr(formatApiError(intl, ex));
      setData(null);
    }
  }, [uid, intl]);

  useEffect(() => {
    void load();
  }, [load]);

  function onOpen(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const v = new FormData(e.currentTarget).get("uid");
    if (typeof v === "string" && v.trim()) setParams({ uid: v.trim() });
  }

  const e = data?.entry || {};
  const trust = String(e.trust || e.status || "");
  const title = String(e.title || data?.uid || intl.formatMessage({ id: "entry.title" }));
  const lang = typeof e.lang === "string" ? e.lang : undefined;
  const canReview = data?.type === "experience" && (trust === "proposed" || trust === "contested");
  const hasPeer = (data?.related?.length || 0) > 0;
  const canResolve =
    data?.type === "experience" &&
    trust === "contested" &&
    hasPeer &&
    Boolean(e.conflict_group);

  async function copyUid() {
    if (!data?.uid) return;
    try {
      await navigator.clipboard.writeText(data.uid);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard is unavailable in some embedded browsers; leave the UID visible.
    }
  }

  const headerActions = (
    <>
      {data ? (
        <Button className="ghost" onClick={() => void copyUid()} title={data.uid}>
          <FormattedMessage id={copied ? "entry.copiedUid" : "entry.copyUid"} />
        </Button>
      ) : null}
      {canReview ? (
        <>
          <Button
            variant="ok"
            onClick={async () => {
              await api("/api/v1/review/approve", { uid: data!.uid });
              await load();
            }}
          >
            <FormattedMessage id="review.action.approve" />
          </Button>
          <Button
            variant="bad"
            onClick={async () => {
              if (!window.confirm(intl.formatMessage({ id: "review.rejectConfirm" }, { title }))) return;
              await api("/api/v1/review/reject", { uid: data!.uid, reason: "web-reject" });
              await load();
            }}
          >
            <FormattedMessage id="review.action.reject" />
          </Button>
        </>
      ) : null}
    </>
  );

  if (!uid) {
    return (
      <>
        <PageHeader title={<FormattedMessage id="entry.title" />} />
        <p className="meta">{status}</p>
        <form className="search-field" onSubmit={onOpen}>
          <input name="uid" placeholder={intl.formatMessage({ id: "entry.openPlaceholder" })} />
          <Button type="submit" variant="primary">
            <FormattedMessage id="entry.openSubmit" />
          </Button>
        </form>
      </>
    );
  }

  return (
    <>
      <PageHeader
        className="sticky-page-header"
        title={
          <span style={{ display: "inline-flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
            <span lang={lang}>{title}</span>
            {data ? <TrustBadge trust={trust} /> : null}
          </span>
        }
        actions={headerActions}
      />
      {err ? <p className="err">{err}</p> : <p className="meta">{status}</p>}
      {data ? (
        <>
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

          <nav className="entry-toc" aria-label={intl.formatMessage({ id: "entry.toc" })}>
            <a href="#entry-summary">{intl.formatMessage({ id: "entry.toc.summary" })}</a>
            {e.fix_md ? <a href="#entry-fix">{intl.formatMessage({ id: "entry.toc.fix" })}</a> : null}
            {e.body_md ? <a href="#entry-body">{intl.formatMessage({ id: "entry.toc.body" })}</a> : null}
            {data.related?.length ? <a href="#entry-compare">{intl.formatMessage({ id: "entry.toc.compare" })}</a> : null}
            {data.evidence?.length ? <a href="#entry-evidence">{intl.formatMessage({ id: "entry.toc.evidence" })}</a> : null}
            <a href="#entry-json">{intl.formatMessage({ id: "entry.toc.json" })}</a>
            <a href="#entry-feedback">{intl.formatMessage({ id: "entry.toc.feedback" })}</a>
          </nav>

          <DataCard id="entry-summary">
            {field(
              intl.formatMessage({ id: "entry.field.type" }),
              e.exp_type
                ? label(intl, "expType", String(e.exp_type))
                : label(intl, "memType", String(e.mem_type)),
            )}
            {field(
              intl.formatMessage({ id: "entry.field.scope" }),
              `${label(intl, "scope", String(e.scope))}${e.scope_ref ? "/" + e.scope_ref : ""}`,
            )}
            {field(intl.formatMessage({ id: "entry.field.confidence" }), e.confidence)}
            {field(intl.formatMessage({ id: "entry.field.outcome" }), label(intl, "outcome", String(e.outcome)))}
            {field(intl.formatMessage({ id: "entry.field.appliesWhen" }), e.applies_when)}
            {field(intl.formatMessage({ id: "entry.field.invalidWhen" }), e.invalid_when)}
            {field(intl.formatMessage({ id: "entry.field.symptom" }), e.symptom)}
            {field(intl.formatMessage({ id: "entry.field.rootCause" }), e.root_cause)}
            {field(intl.formatMessage({ id: "entry.field.conflictGroup" }), e.conflict_group)}
          </DataCard>

          {canResolve ? (
            <ResolvePanel
              uid={data.uid}
              entry={e as Record<string, unknown>}
              peer={data.related?.[0]}
              onDone={load}
            />
          ) : null}

          {data.resolutions && data.resolutions.length > 0 ? (
            <DataCard id="entry-resolution" title={<FormattedMessage id="resolve.history" />}>
              <ul className="resolve-history">
                {data.resolutions.map((r, i) => (
                  <li key={i}>
                    <strong>{label(intl, "review", r.action)}</strong>{" "}
                    <span className="meta">{new Date(r.created_at * 1000).toLocaleString(intl.locale)}</span>
                    <div>{r.note}</div>
                  </li>
                ))}
              </ul>
            </DataCard>
          ) : null}

          {e.fix_md ? (
            <DataCard id="entry-fix" title={<FormattedMessage id="entry.fix" />}>
              <pre lang={lang}>{String(e.fix_md)}</pre>
            </DataCard>
          ) : null}
          {e.body_md ? (
            <DataCard id="entry-body" title={<FormattedMessage id="entry.body" />}>
              <pre lang={lang}>{String(e.body_md)}</pre>
            </DataCard>
          ) : null}

          {data.related && data.related.length > 0 ? (
            <DataCard id="entry-compare" title={<FormattedMessage id="entry.compare" />}>
              <div className="compare">
                <Col
                  title={title}
                  trust={trust}
                  cls="current"
                  fields={[
                    [intl.formatMessage({ id: "entry.field.symptom" }), e.symptom],
                    [intl.formatMessage({ id: "entry.field.fix" }), e.fix_md],
                    [intl.formatMessage({ id: "entry.field.appliesWhen" }), e.applies_when],
                    [intl.formatMessage({ id: "entry.field.invalidWhen" }), e.invalid_when],
                    [intl.formatMessage({ id: "entry.field.outcome" }), label(intl, "outcome", String(e.outcome))],
                    [intl.formatMessage({ id: "entry.field.confidence" }), e.confidence],
                  ]}
                />
                {data.related.map((r) => (
                  <Col
                    key={r.uid}
                    title={r.title || r.uid}
                    href={`/entry?uid=${encodeURIComponent(r.uid)}`}
                    trust={r.trust}
                    cls="peer"
                    fields={[
                      [intl.formatMessage({ id: "entry.field.symptom" }), r.symptom],
                      [intl.formatMessage({ id: "entry.field.fix" }), r.fix_md],
                      [intl.formatMessage({ id: "entry.field.appliesWhen" }), r.applies_when],
                      [intl.formatMessage({ id: "entry.field.invalidWhen" }), r.invalid_when],
                      [intl.formatMessage({ id: "entry.field.outcome" }), label(intl, "outcome", r.outcome)],
                      [intl.formatMessage({ id: "entry.field.confidence" }), r.confidence],
                      [intl.formatMessage({ id: "entry.field.relation" }), label(intl, "relation", r.relation)],
                    ]}
                  />
                ))}
              </div>
            </DataCard>
          ) : null}

          {data.evidence && data.evidence.length > 0 ? (
            <DataCard id="entry-evidence" title={<FormattedMessage id="entry.evidence" />}>
              {data.evidence.map((ev, i) => (
                <div className="field" key={i}>
                  <b>{label(intl, "evidenceRole", String(ev.role || "support"))}</b>
                  {ev.channel ? ` · ${label(intl, "channel", String(ev.channel))}` : ""}
                  {ev.quote || ev.excerpt ? <pre>{String(ev.quote || ev.excerpt)}</pre> : null}
                </div>
              ))}
            </DataCard>
          ) : null}

          <DataCard id="entry-json" title={<FormattedMessage id="entry.rawJson" />}>
            <details className="meta">
              <summary>{intl.formatMessage({ id: "entry.technical" })}</summary>
              <pre style={{ maxHeight: "16rem", marginTop: "0.5rem" }}>{JSON.stringify(data, null, 2)}</pre>
            </details>
          </DataCard>

          <DataCard id="entry-feedback" title={<FormattedMessage id="entry.feedback" />}>
            <textarea
              value={note}
              onChange={(ev) => setNote(ev.target.value)}
              placeholder={intl.formatMessage({ id: "entry.feedbackNote" })}
              style={{ width: "100%", minHeight: "4rem" }}
            />
            <div className="row-actions" style={{ marginBlockStart: "0.5rem" }}>
              {(["helpful", "wrong", "stale"] as const).map((outcome) => (
                <Button
                  key={outcome}
                  variant={outcome === "wrong" ? "warn" : "default"}
                  onClick={async () => {
                    await api("/api/v1/feedback", { uid: data.uid, outcome, note });
                    await load();
                  }}
                >
                  <FormattedMessage id={`entry.feedback.${outcome}`} />
                </Button>
              ))}
            </div>
          </DataCard>
        </>
      ) : null}
    </>
  );
}
