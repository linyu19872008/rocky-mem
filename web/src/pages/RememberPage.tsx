import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { FormattedMessage, useIntl } from "react-intl";
import { api, formatApiError } from "../lib/api";
import { label } from "../lib/labels";
import { PageHeader } from "../components/PageHeader";
import { DataCard } from "../components/DataCard";
import { Button } from "../components/Button";

type RememberResult = {
  uid: string;
  lineage?: string;
  status?: string;
  rev?: number;
  review_required?: boolean;
};

export function RememberPage() {
  const intl = useIntl();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [memKey, setMemKey] = useState("");
  const [memType, setMemType] = useState("pref");
  const [pinned, setPinned] = useState(false);
  const [scope, setScope] = useState("global");
  const [cwd, setCwd] = useState("");
  const [sourceQuote, setSourceQuote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState<RememberResult | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    setDone(null);
    try {
      const out = await api<RememberResult>("/api/v1/remember", {
        title: title.trim(),
        body: body.trim(),
        mem_key: memKey.trim() || undefined,
        mem_type: memType || undefined,
        pinned,
        scope,
        cwd: scope === "project" ? cwd.trim() : undefined,
        source_quote: sourceQuote.trim() || undefined,
      });
      setDone(out);
      setTitle("");
      setBody("");
      setMemKey("");
      setPinned(false);
    } catch (ex) {
      setErr(formatApiError(intl, ex));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader
        title={<FormattedMessage id="remember.title" />}
        actions={
          <Button
            type="submit"
            form="remember-form"
            variant="primary"
            disabled={busy || !title.trim() || !body.trim() || (scope === "project" && !cwd.trim())}
          >
            <FormattedMessage id="remember.submit" />
          </Button>
        }
      />
      <p className="meta" style={{ marginTop: 0 }}>
        <FormattedMessage id="remember.blurb" />
      </p>

      {done ? (
        <DataCard title={<FormattedMessage id="remember.done" />}>
          <p>
            <Link to={`/entry?uid=${encodeURIComponent(done.uid)}`}>{done.uid}</Link>
            {done.status ? ` · ${label(intl, "status", done.status)}` : ""}
            {done.rev != null
              ? ` · ${intl.formatMessage({ id: "remember.rev" }, { rev: done.rev })}`
              : ""}
          </p>
          <p className="meta">
            <Link to="/library?kind=memory">
              <FormattedMessage id="remember.viewLibrary" />
            </Link>
          </p>
          <Button variant="primary" onClick={() => setDone(null)}>
            <FormattedMessage id="remember.again" />
          </Button>
        </DataCard>
      ) : null}

      {!done ? (
        <DataCard title={<FormattedMessage id="remember.form" />}>
          {err ? <p className="err">{err}</p> : null}
          <form id="remember-form" className="form-shell" onSubmit={(e) => void onSubmit(e)}>
            <div className="form-section">
              <h3>
                <FormattedMessage id="remember.section.content" />
              </h3>
              <label className="field field-stack">
                <b>
                  <FormattedMessage id="remember.fieldTitle" />
                </b>
                <input
                  className="field-control"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                  disabled={busy}
                />
              </label>
              <label className="field field-stack">
                <b>
                  <FormattedMessage id="remember.fieldBody" />
                </b>
                <textarea
                  className="field-control"
                  rows={6}
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  required
                  disabled={busy}
                />
              </label>
              <div className="form-grid">
                <label className="field field-stack">
                  <b>
                    <FormattedMessage id="remember.fieldType" />
                  </b>
                  <select
                    className="field-control"
                    value={memType}
                    onChange={(e) => setMemType(e.target.value)}
                    disabled={busy}
                  >
                    <option value="pref">{label(intl, "memType", "pref")}</option>
                    <option value="fact">{label(intl, "memType", "fact")}</option>
                    <option value="constraint">{label(intl, "memType", "constraint")}</option>
                    <option value="glossary">{label(intl, "memType", "glossary")}</option>
                  </select>
                </label>
                <label className="field field-stack">
                  <b>
                    <FormattedMessage id="remember.fieldKey" />
                  </b>
                  <input
                    className="field-control"
                    value={memKey}
                    onChange={(e) => setMemKey(e.target.value)}
                    placeholder={intl.formatMessage({ id: "remember.keyHint" })}
                    disabled={busy}
                    spellCheck={false}
                  />
                </label>
              </div>
            </div>

            <div className="form-section">
              <h3>
                <FormattedMessage id="remember.section.scope" />
              </h3>
              <div className="form-grid">
                <label className="field field-stack">
                  <b>
                    <FormattedMessage id="remember.fieldScope" />
                  </b>
                  <select
                    className="field-control"
                    value={scope}
                    onChange={(e) => setScope(e.target.value)}
                    disabled={busy}
                  >
                    <option value="global">{intl.formatMessage({ id: "remember.scope.global" })}</option>
                    <option value="project">{intl.formatMessage({ id: "remember.scope.project" })}</option>
                  </select>
                </label>
                {scope === "project" ? (
                  <label className="field field-stack">
                    <b>
                      <FormattedMessage id="remember.fieldCwd" />
                    </b>
                    <input
                      className="field-control"
                      value={cwd}
                      onChange={(e) => setCwd(e.target.value)}
                      placeholder={intl.formatMessage({ id: "remember.cwdHint" })}
                      required
                      disabled={busy}
                    />
                  </label>
                ) : null}
              </div>
              <p className="section-hint">
                <FormattedMessage id="remember.scopeHint" />
              </p>
              <label className="field field-stack">
                <b>
                  <FormattedMessage id="remember.fieldSourceQuote" />
                </b>
                <textarea
                  className="field-control"
                  rows={3}
                  value={sourceQuote}
                  onChange={(e) => setSourceQuote(e.target.value)}
                  placeholder={intl.formatMessage({ id: "remember.sourceHint" })}
                  disabled={busy}
                />
              </label>
              <label className="field" style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginTop: "0.75rem" }}>
                <input type="checkbox" checked={pinned} onChange={(e) => setPinned(e.target.checked)} disabled={busy} />
                <span>
                  <FormattedMessage id="remember.pinned" />
                </span>
              </label>
            </div>

            <div className="sticky-actions">
              <Button
                type="submit"
                variant="primary"
                disabled={busy || !title.trim() || !body.trim() || (scope === "project" && !cwd.trim())}
              >
                <FormattedMessage id="remember.submit" />
              </Button>
            </div>
          </form>
        </DataCard>
      ) : null}
    </>
  );
}
