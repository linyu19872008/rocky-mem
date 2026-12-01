import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { FormattedMessage, useIntl } from "react-intl";
import { api, formatApiError } from "../lib/api";
import { label } from "../lib/labels";
import { PageHeader } from "../components/PageHeader";
import { DataCard } from "../components/DataCard";
import { Button } from "../components/Button";
import { TrustBadge } from "../components/Badge";

type RecordResult = {
  uid: string;
  trust?: string;
  status?: string;
  review_required?: boolean;
  warnings?: string[];
};

export function RecordPage() {
  const intl = useIntl();
  const nav = useNavigate();
  const [title, setTitle] = useState("");
  const [expType, setExpType] = useState("howto");
  const [symptom, setSymptom] = useState("");
  const [fix, setFix] = useState("");
  const [appliesWhen, setAppliesWhen] = useState("");
  const [invalidWhen, setInvalidWhen] = useState("");
  const [evidence, setEvidence] = useState("");
  const [scope, setScope] = useState("global");
  const [cwd, setCwd] = useState("");
  const [outcome, setOutcome] = useState("unknown");
  const [confidence, setConfidence] = useState("0.6");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState<RecordResult | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    setDone(null);
    try {
      const out = await api<RecordResult>("/api/v1/record", {
        title: title.trim(),
        exp_type: expType,
        symptom: symptom.trim() || undefined,
        fix: fix.trim() || undefined,
        applies_when: appliesWhen.trim() || undefined,
        invalid_when: invalidWhen.trim() || undefined,
        outcome,
        confidence: Number(confidence),
        scope,
        cwd: scope === "project" ? cwd.trim() : undefined,
        evidence: [{ type: "quote", text: evidence.trim() }],
      });
      setDone(out);
      setTitle("");
      setSymptom("");
      setFix("");
      setAppliesWhen("");
      setInvalidWhen("");
      setEvidence("");
    } catch (ex) {
      setErr(formatApiError(intl, ex));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader
        title={<FormattedMessage id="record.title" />}
        actions={
          <Button
            type="submit"
            form="record-form"
            variant="primary"
            disabled={busy || !title.trim() || !evidence.trim() || (scope === "project" && !cwd.trim())}
          >
            <FormattedMessage id="record.submit" />
          </Button>
        }
      />
      <p className="meta" style={{ marginTop: 0 }}>
        <FormattedMessage id="record.blurb" />
      </p>

      {done ? (
        <DataCard title={<FormattedMessage id="record.done" />}>
          <p>
            <Link to={`/entry?uid=${encodeURIComponent(done.uid)}`}>{done.uid}</Link>
            {done.trust ? (
              <>
                {" "}
                <TrustBadge trust={done.trust} />
              </>
            ) : null}
            {done.review_required ? ` · ${intl.formatMessage({ id: "record.reviewRequired" })}` : ""}
          </p>
          {done.warnings?.length ? (
            <p className="meta">
              <FormattedMessage id="record.warnings" />: {done.warnings.join("; ")}
            </p>
          ) : null}
          <div className="ingest-actions" style={{ border: 0, paddingTop: 0 }}>
            {done.review_required || done.trust === "proposed" || done.trust === "contested" ? (
              <Button variant="primary" onClick={() => nav("/review")}>
                <FormattedMessage id="record.openReview" />
              </Button>
            ) : (
              <Button variant="primary" onClick={() => nav("/library?kind=experience")}>
                <FormattedMessage id="record.openLibrary" />
              </Button>
            )}
            <Button onClick={() => setDone(null)}>
              <FormattedMessage id="record.again" />
            </Button>
          </div>
        </DataCard>
      ) : null}

      {!done ? (
        <DataCard title={<FormattedMessage id="record.form" />}>
          {err ? <p className="err">{err}</p> : null}
          <form id="record-form" className="form-shell" onSubmit={(e) => void onSubmit(e)}>
            <div className="form-section">
              <h3>
                <FormattedMessage id="record.section.problem" />
              </h3>
              <p className="section-hint">
                <FormattedMessage id="record.section.problemHint" />
              </p>
              <div className="form-grid">
                <label className="field field-stack">
                  <b>
                    <FormattedMessage id="record.fieldTitle" />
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
                    <FormattedMessage id="record.fieldType" />
                  </b>
                  <select
                    className="field-control"
                    value={expType}
                    onChange={(e) => setExpType(e.target.value)}
                    disabled={busy}
                  >
                    <option value="howto">{label(intl, "expType", "howto")}</option>
                    <option value="pitfall">{label(intl, "expType", "pitfall")}</option>
                    <option value="decision">{label(intl, "expType", "decision")}</option>
                    <option value="postmortem">{label(intl, "expType", "postmortem")}</option>
                  </select>
                </label>
              </div>
              <label className="field field-stack">
                <b>
                  <FormattedMessage id="record.fieldSymptom" />
                </b>
                <input
                  className="field-control"
                  value={symptom}
                  onChange={(e) => setSymptom(e.target.value)}
                  disabled={busy}
                />
              </label>
            </div>

            <div className="form-section">
              <h3>
                <FormattedMessage id="record.section.solution" />
              </h3>
              <label className="field field-stack">
                <b>
                  <FormattedMessage id="record.fieldFix" />
                </b>
                <textarea
                  className="field-control"
                  rows={4}
                  value={fix}
                  onChange={(e) => setFix(e.target.value)}
                  disabled={busy}
                />
              </label>
            </div>

            <div className="form-section">
              <h3>
                <FormattedMessage id="record.section.boundary" />
              </h3>
              <p className="section-hint">
                <FormattedMessage id="record.section.boundaryHint" />
              </p>
              <div className="form-grid">
                <label className="field field-stack">
                  <b>
                    <FormattedMessage id="record.fieldApplies" />
                  </b>
                  <input
                    className="field-control"
                    value={appliesWhen}
                    onChange={(e) => setAppliesWhen(e.target.value)}
                    disabled={busy}
                  />
                </label>
                <label className="field field-stack">
                  <b>
                    <FormattedMessage id="record.fieldInvalid" />
                  </b>
                  <input
                    className="field-control"
                    value={invalidWhen}
                    onChange={(e) => setInvalidWhen(e.target.value)}
                    disabled={busy}
                  />
                </label>
                <label className="field field-stack">
                  <b>
                    <FormattedMessage id="record.fieldScope" />
                  </b>
                  <select
                    className="field-control"
                    value={scope}
                    onChange={(e) => setScope(e.target.value)}
                    disabled={busy}
                  >
                    <option value="global">{intl.formatMessage({ id: "record.scope.global" })}</option>
                    <option value="project">{intl.formatMessage({ id: "record.scope.project" })}</option>
                  </select>
                </label>
                <label className="field field-stack">
                  <b>
                    <FormattedMessage id="record.fieldOutcome" />
                  </b>
                  <select
                    className="field-control"
                    value={outcome}
                    onChange={(e) => setOutcome(e.target.value)}
                    disabled={busy}
                  >
                    <option value="unknown">{label(intl, "outcome", "unknown")}</option>
                    <option value="success">{label(intl, "outcome", "success")}</option>
                    <option value="failed">{label(intl, "outcome", "failed")}</option>
                  </select>
                </label>
                <label className="field field-stack">
                  <b>
                    <FormattedMessage id="record.fieldConfidence" />
                  </b>
                  <input
                    className="field-control"
                    type="number"
                    min="0"
                    max="1"
                    step="0.05"
                    value={confidence}
                    onChange={(e) => setConfidence(e.target.value)}
                    disabled={busy}
                  />
                </label>
                {scope === "project" ? (
                  <label className="field field-stack">
                    <b>
                      <FormattedMessage id="record.fieldCwd" />
                    </b>
                    <input
                      className="field-control"
                      value={cwd}
                      onChange={(e) => setCwd(e.target.value)}
                      placeholder={intl.formatMessage({ id: "record.cwdHint" })}
                      required
                      disabled={busy}
                    />
                  </label>
                ) : null}
              </div>
              <p className="section-hint">
                <FormattedMessage id="record.scopeHint" />
              </p>
            </div>

            <div className="form-section">
              <h3>
                <FormattedMessage id="record.section.evidence" />
              </h3>
              <p className="section-hint">
                <FormattedMessage id="record.section.evidenceHint" />
              </p>
              <label className="field field-stack">
                <b>
                  <FormattedMessage id="record.fieldEvidence" />
                </b>
                <textarea
                  className="field-control"
                  rows={4}
                  value={evidence}
                  onChange={(e) => setEvidence(e.target.value)}
                  required
                  disabled={busy}
                  placeholder={intl.formatMessage({ id: "record.evidenceHint" })}
                />
              </label>
            </div>

            <div className="sticky-actions">
              <Button
                type="submit"
                variant="primary"
                disabled={busy || !title.trim() || !evidence.trim() || (scope === "project" && !cwd.trim())}
              >
                <FormattedMessage id="record.submit" />
              </Button>
            </div>
          </form>
        </DataCard>
      ) : null}
    </>
  );
}
