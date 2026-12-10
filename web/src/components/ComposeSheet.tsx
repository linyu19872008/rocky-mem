import { useEffect, useRef, useState, type ChangeEvent, type DragEvent, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { FormattedMessage, useIntl } from "react-intl";
import { api, formatApiError } from "../lib/api";
import { label } from "../lib/labels";
import { Button } from "./Button";
import { useDialog } from "./dialog/DialogProvider";
import { DataCard } from "./DataCard";
import { RedactDiff, type DiffSegment } from "./RedactDiff";
import { ExtractedBody } from "./ExtractedBody";

export type ComposeMode = "memory" | "experience" | "source";

type Preview = {
  filename?: string;
  format?: string;
  char_count?: number;
  original: string;
  redacted: string;
  segments?: DiffSegment[];
  rejected: boolean;
  reject_why?: string;
  hits?: Record<string, number>;
  unchanged?: boolean;
  chunk_count?: number;
};

function defaultTitleFromFilename(filename: string): string {
  const base = filename.trim().split(/[/\\]/).pop() || filename.trim();
  return base.replace(/\.(docx|xlsx|pdf|md|txt|json|ya?ml|csv|log)$/i, "") || base;
}

async function fileToBase64(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function ComposeSheet(props: { mode: ComposeMode; onClose: () => void }) {
  const { mode, onClose } = props;
  const intl = useIntl();
  const { confirm } = useDialog();
  const [params] = useSearchParams();
  const [tab, setTab] = useState<ComposeMode>(mode);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState<{ uid: string; kind: ComposeMode; status?: string } | null>(null);
  const [gapClosed, setGapClosed] = useState(false);

  const [memTitle, setMemTitle] = useState("");
  const [memBody, setMemBody] = useState("");
  const [memType, setMemType] = useState("pref");
  const [memKey, setMemKey] = useState("");
  const [memPinned, setMemPinned] = useState(false);
  const [memQuote, setMemQuote] = useState("");

  const [expTitle, setExpTitle] = useState(() => params.get("title") || "");
  const [expType, setExpType] = useState("howto");
  const [symptom, setSymptom] = useState("");
  const [fix, setFix] = useState("");
  const [appliesWhen, setAppliesWhen] = useState("");
  const [invalidWhen, setInvalidWhen] = useState("");
  const [outcome, setOutcome] = useState("unknown");
  const [confidence, setConfidence] = useState("0.6");
  const [evidence, setEvidence] = useState("");

  const [scope, setScope] = useState("global");
  const [cwd, setCwd] = useState("");

  const [preview, setPreview] = useState<Preview | null>(null);
  const [srcTitle, setSrcTitle] = useState("");
  const [distill, setDistill] = useState(false);
  const [srcDone, setSrcDone] = useState<{ sourceUid?: string; chunkCount?: number; distilledUid?: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const draftKey = `rocky-mem.compose.draft.${mode}`;

  // A draft survives navigation (sidebar/back/tab close) without a native
  // unload prompt; it is removed on successful submit or discard.
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(draftKey);
      if (!raw) return;
      const d = JSON.parse(raw) as Record<string, unknown>;
      if (typeof d.memTitle === "string") setMemTitle(d.memTitle);
      if (typeof d.memBody === "string") setMemBody(d.memBody);
      if (typeof d.memType === "string") setMemType(d.memType);
      if (typeof d.memKey === "string") setMemKey(d.memKey);
      if (typeof d.memPinned === "boolean") setMemPinned(d.memPinned);
      if (typeof d.memQuote === "string") setMemQuote(d.memQuote);
      if (typeof d.expTitle === "string") setExpTitle(d.expTitle);
      if (typeof d.expType === "string") setExpType(d.expType);
      if (typeof d.symptom === "string") setSymptom(d.symptom);
      if (typeof d.fix === "string") setFix(d.fix);
      if (typeof d.appliesWhen === "string") setAppliesWhen(d.appliesWhen);
      if (typeof d.invalidWhen === "string") setInvalidWhen(d.invalidWhen);
      if (typeof d.outcome === "string") setOutcome(d.outcome);
      if (typeof d.confidence === "string") setConfidence(d.confidence);
      if (typeof d.evidence === "string") setEvidence(d.evidence);
      if (typeof d.scope === "string") setScope(d.scope);
      if (typeof d.cwd === "string") setCwd(d.cwd);
      if (typeof d.srcTitle === "string") setSrcTitle(d.srcTitle);
      if (typeof d.distill === "boolean") setDistill(d.distill);
    } catch {
      /* ignore malformed drafts */
    }
  }, [draftKey]);

  const dirty =
    tab === "memory"
      ? Boolean(memTitle.trim() || memBody.trim() || memKey.trim() || memQuote.trim())
      : tab === "experience"
        ? Boolean(expTitle.trim() || symptom.trim() || fix.trim() || appliesWhen.trim() || invalidWhen.trim() || evidence.trim())
        : Boolean(preview || srcTitle.trim());

  async function tryClose() {
    if (!dirty) {
      onClose();
      return;
    }
    const discard = await confirm({
      title: intl.formatMessage({ id: "compose.discardConfirm" }),
      body: intl.formatMessage({ id: "compose.discardBody" }),
      confirmLabel: intl.formatMessage({ id: "compose.discardAction" }),
      cancelLabel: intl.formatMessage({ id: "compose.keepEditing" }),
      tone: "danger",
    });
    if (discard) {
      try { sessionStorage.removeItem(draftKey); } catch { /* ignore */ }
      onClose();
    }
  }

  useEffect(() => {
    function onKey(ev: KeyboardEvent) {
      if (ev.key === "Escape") void tryClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dirty, onClose, confirm, intl]);

  useEffect(() => {
    try {
      if (!dirty) {
        sessionStorage.removeItem(draftKey);
        return;
      }
      sessionStorage.setItem(
        draftKey,
        JSON.stringify({
          memTitle, memBody, memType, memKey, memPinned, memQuote,
          expTitle, expType, symptom, fix, appliesWhen, invalidWhen, outcome, confidence, evidence,
          scope, cwd, srcTitle, distill,
        }),
      );
    } catch {
      /* storage may be unavailable; close still works */
    }
  }, [
    draftKey, dirty, memTitle, memBody, memType, memKey, memPinned, memQuote,
    expTitle, expType, symptom, fix, appliesWhen, invalidWhen, outcome, confidence, evidence,
    scope, cwd, srcTitle, distill,
  ]);

  function switchTab(next: ComposeMode) {
    setTab(next);
    setErr("");
    setDone(null);
    setGapClosed(false);
    setSrcDone(null);
  }

  async function submitMemory(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      const out = await api<{ uid: string; status?: string }>("/api/v1/remember", {
        title: memTitle.trim(),
        body: memBody.trim(),
        mem_key: memKey.trim() || undefined,
        mem_type: memType,
        pinned: memPinned,
        scope,
        cwd: scope === "project" ? cwd.trim() : undefined,
        source_quote: memQuote.trim() || undefined,
      });
      setDone({ uid: out.uid, kind: "memory", status: out.status });
      setMemTitle("");
      setMemBody("");
      setMemKey("");
      setMemQuote("");
      setMemPinned(false);
    } catch (ex) {
      setErr(formatApiError(intl, ex));
    } finally {
      setBusy(false);
    }
  }

  async function submitExperience(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      const out = await api<{ uid: string; trust?: string }>("/api/v1/record", {
        title: expTitle.trim(),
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
      setDone({ uid: out.uid, kind: "experience", status: out.trust });
      const gap = (params.get("gap") || "").trim();
      if (gap && !gapClosed) {
        try {
          await api("/api/v1/gaps/resolve", {
            query: gap,
            action: "resolve",
            uid: out.uid,
            note: `recorded ${out.uid}`,
          });
          setGapClosed(true);
        } catch {
          /* the record succeeded; closing the source gap is best-effort */
        }
      }
      setExpTitle("");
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

  async function previewBytes(contentBase64: string, filename: string, contentType?: string) {
    setBusy(true);
    setErr("");
    setSrcDone(null);
    try {
      const out = await api<Preview>("/api/v1/ingest/preview", {
        content_base64: contentBase64,
        filename,
        content_type: contentType,
      }, "POST", 300000);
      setPreview(out);
      setSrcTitle(defaultTitleFromFilename(filename));
    } catch (ex) {
      setErr(formatApiError(intl, ex));
      setPreview(null);
    } finally {
      setBusy(false);
    }
  }

  async function previewText(text: string) {
    setBusy(true);
    setErr("");
    setSrcDone(null);
    try {
      const out = await api<Preview>("/api/v1/ingest/preview", { text, filename: "paste.txt" }, "POST", 300000);
      setPreview(out);
      setSrcTitle("paste");
    } catch (ex) {
      setErr(formatApiError(intl, ex));
      setPreview(null);
    } finally {
      setBusy(false);
    }
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    if (file.size > 15 * 1024 * 1024) {
      setErr(intl.formatMessage({ id: "ingest.tooLarge" }));
      return;
    }
    await previewBytes(await fileToBase64(file), file.name, file.type);
  }

  function onFileInput(e: ChangeEvent<HTMLInputElement>) {
    void onFile(e.target.files?.[0]);
    e.target.value = "";
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    void onFile(e.dataTransfer.files?.[0]);
  }

  async function onPaste(e: FormEvent) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget as HTMLFormElement);
    await previewText(String(fd.get("text") || ""));
  }

  async function confirmSource() {
    if (!preview || preview.rejected) return;
    setBusy(true);
    setErr("");
    try {
      const out = await api<{
        uid: string;
        source_uid?: string;
        chunk_count?: number;
        mode?: string;
      }>("/api/v1/ingest/confirm", {
        redacted: preview.redacted,
        filename: preview.filename,
        title: srcTitle.trim() || undefined,
        format: preview.format,
        mode: distill ? "distill" : "corpus",
      }, "POST", 300000);
      setSrcDone({
        sourceUid: out.source_uid || out.uid,
        chunkCount: out.chunk_count,
        distilledUid: out.mode === "distill" ? out.uid : undefined,
      });
      setPreview(null);
      setSrcTitle("");
      setDistill(false);
    } catch (ex) {
      setErr(formatApiError(intl, ex));
    } finally {
      setBusy(false);
    }
  }

  const segments: DiffSegment[] = preview?.segments?.length
    ? preview.segments
    : preview
      ? [{ kind: "eq", text: preview.original }]
      : [];

  return (
    <div className="compose-backdrop" onClick={() => void tryClose()} role="presentation">
      <aside
        className={`compose-sheet ${tab === "source" ? "compose-wide" : ""}`}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={intl.formatMessage({ id: "compose.title" })}
      >
        <header className="compose-head">
          <div className="compose-tabs" role="tablist">
            {(["memory", "experience", "source"] as const).map((m) => (
              <button
                key={m}
                type="button"
                role="tab"
                aria-selected={tab === m}
                className={`tab ${tab === m ? "active" : ""}`}
                onClick={() => switchTab(m)}
              >
                <FormattedMessage id={`compose.tab.${m}`} />
              </button>
            ))}
          </div>
          <Button className="ghost sm" onClick={() => void tryClose()} aria-label={intl.formatMessage({ id: "compose.close" })}>
            ✕
          </Button>
        </header>

        <div className="compose-body">
          {err ? <p className="err">{err}</p> : null}

          {done ? (
            <DataCard title={<FormattedMessage id="compose.done" />}>
              <p>
                <Link to={`/m/${encodeURIComponent(done.uid)}`}>{done.uid}</Link>
                {done.status ? <span className="meta"> · {done.status}</span> : null}
              </p>
              {gapClosed ? (
                <p className="meta">
                  <FormattedMessage id="compose.gapClosed" />
                </p>
              ) : null}
              <div className="row-actions">
                <Button variant="primary" onClick={() => setDone(null)}>
                  <FormattedMessage id="compose.again" />
                </Button>
                <Button onClick={() => void tryClose()}>
                  <FormattedMessage id="compose.close" />
                </Button>
              </div>
            </DataCard>
          ) : null}

          {!done && tab === "memory" ? (
            <form className="form-shell" onSubmit={(e) => void submitMemory(e)}>
              <div className="form-section">
                <label className="field field-stack">
                  <b>
                    <FormattedMessage id="remember.fieldTitle" />
                  </b>
                  <input
                    className="field-control"
                    value={memTitle}
                    onChange={(e) => setMemTitle(e.target.value)}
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
                    rows={5}
                    value={memBody}
                    onChange={(e) => setMemBody(e.target.value)}
                    required
                    disabled={busy}
                  />
                </label>
                <div className="form-grid">
                  <label className="field field-stack">
                    <b>
                      <FormattedMessage id="remember.fieldType" />
                    </b>
                    <select className="field-control" value={memType} onChange={(e) => setMemType(e.target.value)}>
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
                      spellCheck={false}
                    />
                  </label>
                </div>
              </div>

              <div className="form-section">
                <div className="form-grid">
                  <label className="field field-stack">
                    <b>
                      <FormattedMessage id="remember.fieldScope" />
                    </b>
                    <select className="field-control" value={scope} onChange={(e) => setScope(e.target.value)}>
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
                      />
                    </label>
                  ) : null}
                </div>
                <label className="field field-stack">
                  <b>
                    <FormattedMessage id="remember.fieldSourceQuote" />
                  </b>
                  <textarea
                    className="field-control"
                    rows={2}
                    value={memQuote}
                    onChange={(e) => setMemQuote(e.target.value)}
                    placeholder={intl.formatMessage({ id: "remember.sourceHint" })}
                  />
                </label>
                <label className="field" style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
                  <input type="checkbox" checked={memPinned} onChange={(e) => setMemPinned(e.target.checked)} />
                  <span>
                    <FormattedMessage id="remember.pinned" />
                  </span>
                </label>
              </div>

              <div className="sticky-actions">
                <Button
                  type="submit"
                  variant="primary"
                  disabled={busy || !memTitle.trim() || !memBody.trim() || (scope === "project" && !cwd.trim())}
                >
                  <FormattedMessage id="remember.submit" />
                </Button>
              </div>
            </form>
          ) : null}

          {!done && tab === "experience" ? (
            <form className="form-shell" onSubmit={(e) => void submitExperience(e)}>
              <div className="form-section">
                <div className="form-grid">
                  <label className="field field-stack">
                    <b>
                      <FormattedMessage id="record.fieldTitle" />
                    </b>
                    <input
                      className="field-control"
                      value={expTitle}
                      onChange={(e) => setExpTitle(e.target.value)}
                      required
                    />
                  </label>
                  <label className="field field-stack">
                    <b>
                      <FormattedMessage id="record.fieldType" />
                    </b>
                    <select className="field-control" value={expType} onChange={(e) => setExpType(e.target.value)}>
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
                  <input className="field-control" value={symptom} onChange={(e) => setSymptom(e.target.value)} />
                </label>
                <label className="field field-stack">
                  <b>
                    <FormattedMessage id="record.fieldFix" />
                  </b>
                  <textarea className="field-control" rows={4} value={fix} onChange={(e) => setFix(e.target.value)} />
                </label>
              </div>

              <details className="form-section compose-advanced">
                <summary>
                  <FormattedMessage id="compose.experience.advanced" />
                </summary>
                <div className="form-grid" style={{ marginBlockStart: "0.75rem" }}>
                  <label className="field field-stack">
                    <b>
                      <FormattedMessage id="record.fieldApplies" />
                    </b>
                    <input
                      className="field-control"
                      value={appliesWhen}
                      onChange={(e) => setAppliesWhen(e.target.value)}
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
                    />
                  </label>
                  <label className="field field-stack">
                    <b>
                      <FormattedMessage id="record.fieldOutcome" />
                    </b>
                    <select className="field-control" value={outcome} onChange={(e) => setOutcome(e.target.value)}>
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
                    />
                  </label>
                  <label className="field field-stack">
                    <b>
                      <FormattedMessage id="record.fieldScope" />
                    </b>
                    <select className="field-control" value={scope} onChange={(e) => setScope(e.target.value)}>
                      <option value="global">{intl.formatMessage({ id: "record.scope.global" })}</option>
                      <option value="project">{intl.formatMessage({ id: "record.scope.project" })}</option>
                    </select>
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
                      />
                    </label>
                  ) : null}
                </div>
              </details>

              <div className="form-section">
                <label className="field field-stack">
                  <b>
                    <FormattedMessage id="record.fieldEvidence" />
                  </b>
                  <textarea
                    className="field-control"
                    rows={3}
                    value={evidence}
                    onChange={(e) => setEvidence(e.target.value)}
                    required
                    placeholder={intl.formatMessage({ id: "record.evidenceHint" })}
                  />
                </label>
              </div>

              <div className="sticky-actions">
                <Button
                  type="submit"
                  variant="primary"
                  disabled={busy || !expTitle.trim() || !evidence.trim() || (scope === "project" && !cwd.trim())}
                >
                  <FormattedMessage id="record.submit" />
                </Button>
              </div>
            </form>
          ) : null}

          {!done && tab === "source" ? (
            <>
              {srcDone ? (
                <DataCard title={<FormattedMessage id="ingest.done" />}>
                  <p>
                    {srcDone.sourceUid ? (
                      <Link to={`/m/${encodeURIComponent(srcDone.sourceUid)}`}>{srcDone.sourceUid}</Link>
                    ) : null}
                    {srcDone.chunkCount != null ? (
                      <span className="meta"> · {intl.formatMessage({ id: "compose.chunkCount" }, { count: srcDone.chunkCount })}</span>
                    ) : null}
                  </p>
                  {srcDone.distilledUid ? (
                    <p className="meta">
                      <Link to={`/m/${encodeURIComponent(srcDone.distilledUid)}`}>{srcDone.distilledUid}</Link>
                    </p>
                  ) : null}
                  <div className="row-actions">
                    <Button variant="primary" onClick={() => setSrcDone(null)}>
                      <FormattedMessage id="ingest.again" />
                    </Button>
                    <Button onClick={() => void tryClose()}>
                      <FormattedMessage id="compose.close" />
                    </Button>
                  </div>
                </DataCard>
              ) : null}

              {!preview && !srcDone ? (
                <>
                  <div
                    className="drop-zone"
                    role="button"
                    tabIndex={0}
                    onClick={() => fileRef.current?.click()}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        fileRef.current?.click();
                      }
                    }}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={onDrop}
                  >
                    <input
                      ref={fileRef}
                      type="file"
                      accept=".md,.txt,.docx,.xlsx,.pdf"
                      style={{ display: "none" }}
                      onChange={onFileInput}
                      disabled={busy}
                    />
                    <div style={{ fontWeight: 650, marginBottom: "0.4rem" }}>
                      <FormattedMessage id="ingest.drop" />
                    </div>
                    <p className="meta" style={{ margin: 0 }}>
                      <FormattedMessage id="ingest.hint" />
                    </p>
                    <div style={{ marginTop: "0.6rem" }}>
                      <Button type="button" onClick={() => fileRef.current?.click()}>
                        <FormattedMessage id="ingest.chooseFile" />
                      </Button>
                    </div>
                  </div>
                  <DataCard title={<FormattedMessage id="ingest.paste" />}>
                    <form onSubmit={(e) => void onPaste(e)}>
                      <textarea name="text" rows={6} className="field-control" disabled={busy} />
                      <div style={{ marginTop: "0.6rem" }}>
                        <Button type="submit" variant="primary" disabled={busy}>
                          <FormattedMessage id="ingest.preview" />
                        </Button>
                      </div>
                    </form>
                  </DataCard>
                </>
              ) : null}

              {preview ? (
                <DataCard title={<FormattedMessage id="ingest.previewTitle" />}>
                  <p className="meta">
                    {preview.filename || "—"}
                    {preview.format ? ` · ${preview.format}` : ""}
                    {preview.rejected
                      ? ""
                      : ` · ${intl.formatMessage(
                          { id: preview.unchanged ? "ingest.statusClean" : "ingest.statusRedacted" },
                          { n: Object.values(preview.hits || {}).reduce((a, b) => a + b, 0) },
                        )}`}
                  </p>
                  {preview.rejected ? (
                    <p className="err">
                      <FormattedMessage id="ingest.rejected" /> {preview.reject_why}
                    </p>
                  ) : null}
                  <label className="field field-stack">
                    <b>
                      <FormattedMessage id="ingest.titleField" />
                    </b>
                    <input className="field-control" value={srcTitle} onChange={(e) => setSrcTitle(e.target.value)} />
                  </label>
                  {preview.unchanged ? (
                    <ExtractedBody text={preview.original} />
                  ) : (
                    <RedactDiff segments={segments} />
                  )}
                  <div className="ingest-actions">
                    <label className="meta" style={{ marginRight: "auto" }}>
                      <input
                        type="checkbox"
                        checked={distill}
                        onChange={(e) => setDistill(e.target.checked)}
                        style={{ marginRight: "0.4rem" }}
                      />
                      <FormattedMessage id="ingest.modeDistill" />
                    </label>
                    <Button onClick={() => setPreview(null)} disabled={busy}>
                      <FormattedMessage id="ingest.cancel" />
                    </Button>
                    <Button variant="primary" onClick={() => void confirmSource()} disabled={busy || preview.rejected}>
                      <FormattedMessage id="ingest.confirm" />
                    </Button>
                  </div>
                </DataCard>
              ) : null}
            </>
          ) : null}
        </div>
      </aside>
    </div>
  );
}
