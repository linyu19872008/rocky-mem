import { useCallback, useRef, useState, type ChangeEvent, type DragEvent, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { FormattedMessage, useIntl } from "react-intl";
import { api, formatApiError } from "../lib/api";
import { PageHeader } from "../components/PageHeader";
import { DataCard } from "../components/DataCard";
import { Button } from "../components/Button";
import { RedactDiff, type DiffSegment } from "../components/RedactDiff";
import { ExtractedBody } from "../components/ExtractedBody";
import { TrustBadge } from "../components/Badge";

type Preview = {
  filename?: string;
  format?: string;
  content_hash: string;
  char_count?: number;
  chunk_count?: number;
  original: string;
  redacted: string;
  segments?: DiffSegment[];
  spans?: Array<{ rule: string; start: number; end: number; original: string; replacement: string }>;
  hits?: Record<string, number>;
  sensitivity_level: number;
  rejected: boolean;
  reject_why?: string;
  rule_pack: string;
  notice?: string;
  unchanged?: boolean;
};

type ConfirmResult = {
  uid: string;
  mode: string;
  source_uid?: string;
  source_title?: string;
  chunk_count?: number;
  unchanged?: boolean;
  trust?: string;
  status?: string;
  review_required?: boolean;
};

function defaultTitleFromFilename(filename: string): string {
  const base = filename.trim().split(/[/\\]/).pop() || filename.trim();
  return base.replace(/\.(docx|xlsx|pdf|md|txt|json|ya?ml|csv|log)$/i, "") || base;
}

function formatCharCount(n: number | undefined, intl: ReturnType<typeof useIntl>): string {
  if (n == null) return "—";
  if (n < 1000) {
    return intl.formatMessage({ id: "ingest.charsExact" }, { n });
  }
  const approx = Math.round(n / 100) * 100;
  return intl.formatMessage({ id: "ingest.charsApprox" }, { n: approx });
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

export function IngestPage() {
  const intl = useIntl();
  const nav = useNavigate();
  const [preview, setPreview] = useState<Preview | null>(null);
  const [title, setTitle] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<ConfirmResult | null>(null);
  const [distill, setDistill] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const applyPreview = useCallback((out: Preview, filename: string) => {
    setPreview(out);
    setTitle((prev) => prev || (filename ? defaultTitleFromFilename(filename) : ""));
  }, []);

  const runPreviewBytes = useCallback(
    async (contentBase64: string, filename: string, contentType?: string) => {
      setBusy(true);
      setErr("");
      setDone(null);
      try {
        const out = await api<Preview>("/api/v1/ingest/preview", {
          content_base64: contentBase64,
          filename,
          content_type: contentType,
        });
        applyPreview(out, filename);
      } catch (ex) {
        setErr(formatApiError(intl, ex));
        setPreview(null);
      } finally {
        setBusy(false);
      }
    },
    [intl, applyPreview],
  );

  const runPreviewText = useCallback(
    async (text: string, filename: string) => {
      setBusy(true);
      setErr("");
      setDone(null);
      try {
        const out = await api<Preview>("/api/v1/ingest/preview", { text, filename });
        applyPreview(out, filename);
      } catch (ex) {
        setErr(formatApiError(intl, ex));
        setPreview(null);
      } finally {
        setBusy(false);
      }
    },
    [intl, applyPreview],
  );

  async function onFile(file: File | undefined) {
    if (!file) return;
    if (file.size > 15 * 1024 * 1024) {
      setErr(intl.formatMessage({ id: "ingest.tooLarge" }));
      return;
    }
    const b64 = await fileToBase64(file);
    await runPreviewBytes(b64, file.name, file.type);
  }

  async function onDrop(e: DragEvent) {
    e.preventDefault();
    await onFile(e.dataTransfer.files?.[0]);
  }

  function onFileInput(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    void onFile(file);
    e.target.value = "";
  }

  async function onPasteSubmit(e: FormEvent) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget as HTMLFormElement);
    const text = String(fd.get("text") || "");
    await runPreviewText(text, "paste.txt");
  }

  async function onConfirm() {
    if (!preview || preview.rejected) return;
    setBusy(true);
    setErr("");
    try {
      const out = await api<ConfirmResult>("/api/v1/ingest/confirm", {
        redacted: preview.redacted,
        filename: preview.filename,
        title: title.trim() || undefined,
        format: preview.format,
        mode: distill ? "distill" : "corpus",
      });
      setDone(out);
      setPreview(null);
      setTitle("");
      setDistill(false);
    } catch (ex) {
      setErr(formatApiError(intl, ex));
    } finally {
      setBusy(false);
    }
  }

  const hitEntries = preview?.hits ? Object.entries(preview.hits) : [];
  const hitTotal = hitEntries.reduce((n, [, c]) => n + c, 0);
  const unchanged = Boolean(preview?.unchanged) || hitEntries.length === 0;
  const segments = preview?.segments?.length
    ? preview.segments
    : preview
      ? ([{ kind: "eq", text: preview.original }] as DiffSegment[])
      : [];

  return (
    <>
      <PageHeader title={<FormattedMessage id="ingest.title" />} />
      {err ? <p className="err">{err}</p> : null}
      {done ? (
        <DataCard title={<FormattedMessage id="ingest.done" />}>
          {done.mode === "corpus" ? (
            <>
              <p>
                <Link to={`/entry?uid=${encodeURIComponent(done.source_uid || "")}`}>
                  {done.source_title || done.source_uid}
                </Link>
              </p>
              <p className="meta">
                <FormattedMessage
                  id={done.unchanged ? "ingest.corpusUnchanged" : "ingest.corpusSaved"}
                  values={{ count: done.chunk_count || 0 }}
                />
              </p>
              <div className="ingest-actions" style={{ border: 0, paddingTop: 0, justifyContent: "flex-start" }}>
                <Button variant="primary" onClick={() => nav(`/entry?uid=${encodeURIComponent(done.source_uid || "")}`)}>
                  <FormattedMessage id="ingest.openSource" />
                </Button>
                <Button onClick={() => setDone(null)}>
                  <FormattedMessage id="ingest.again" />
                </Button>
              </div>
            </>
          ) : (
          <>
          <p>
            <Link to={`/entry?uid=${encodeURIComponent(done.uid)}`}>{done.uid}</Link>
            {done.trust ? (
              <>
                {" "}
                <TrustBadge trust={done.trust} />
              </>
            ) : null}
          </p>
          <p className="meta">
            {done.review_required || done.trust === "proposed" || done.trust === "contested" ? (
              <FormattedMessage id="ingest.nextReview" />
            ) : (
              <FormattedMessage id="ingest.nextLibrary" />
            )}
          </p>
          <div className="ingest-actions" style={{ border: 0, paddingTop: 0, justifyContent: "flex-start" }}>
            <Button
              variant="primary"
              onClick={() =>
                nav(
                  done.review_required || done.trust === "proposed" || done.trust === "contested"
                    ? "/review"
                    : "/library?kind=experience&trust=all",
                )
              }
            >
              <FormattedMessage
                id={
                  done.review_required || done.trust === "proposed" || done.trust === "contested"
                    ? "ingest.openReview"
                    : "ingest.openLibrary"
                }
              />
            </Button>
            <Button onClick={() => nav(`/entry?uid=${encodeURIComponent(done.uid)}`)}>
              <FormattedMessage id="ingest.openEntry" />
            </Button>
            <Button onClick={() => setDone(null)}>
              <FormattedMessage id="ingest.again" />
            </Button>
          </div>
          </>
          )}
        </DataCard>
      ) : null}

      {!preview && !done ? (
        <>
          <div
            className="drop-zone"
            role="button"
            tabIndex={0}
            aria-label={intl.formatMessage({ id: "ingest.dropAria" })}
            onClick={() => fileInputRef.current?.click()}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(ev) => void onDrop(ev)}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".md,.txt,.docx,.xlsx,.pdf"
              style={{ display: "none" }}
              onChange={onFileInput}
              disabled={busy}
            />
            <div style={{ fontWeight: 650, marginBottom: "0.5rem" }}>
              <FormattedMessage id="ingest.drop" />
            </div>
            <p className="meta" style={{ margin: 0 }}>
              <FormattedMessage id="ingest.hint" />
            </p>
            <div style={{ marginTop: "0.75rem" }}>
              <Button
                type="button"
                disabled={busy}
                onClick={(e) => {
                  e.stopPropagation();
                  fileInputRef.current?.click();
                }}
              >
                <FormattedMessage id="ingest.chooseFile" />
              </Button>
            </div>
          </div>
          <DataCard title={<FormattedMessage id="ingest.paste" />}>
            <form onSubmit={(e) => void onPasteSubmit(e)}>
              <textarea name="text" rows={8} className="field-control" disabled={busy} />
              <div style={{ marginTop: "0.75rem" }}>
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
          <div className="ingest-summary">
            <div className="ingest-summary-main">
              <div className="ingest-filename" title={preview.filename || undefined}>
                {preview.filename || "—"}
              </div>
              <p className="ingest-summary-sub">
                {formatCharCount(preview.char_count, intl)}
                {preview.rejected
                  ? null
                  : ` · ${intl.formatMessage({ id: unchanged ? "ingest.readyClean" : "ingest.readyRedacted" })}`}
              </p>
            </div>
            <div className="ingest-summary-tags">
              {preview.format ? <span className="badge">{preview.format}</span> : null}
              {preview.rejected ? (
                <span className="badge contested">
                  <FormattedMessage id="ingest.statusRejected" />
                </span>
              ) : unchanged ? (
                <span className="badge active">
                  <FormattedMessage id="ingest.statusClean" />
                </span>
              ) : (
                <span className="badge proposed">
                  <FormattedMessage id="ingest.statusRedacted" values={{ n: hitTotal }} />
                </span>
              )}
            </div>
          </div>

          {preview.rejected ? (
            <p className="err">
              <FormattedMessage id="ingest.rejected" /> {preview.reject_why}
            </p>
          ) : null}

          {!unchanged && hitEntries.length ? (
            <p className="meta ingest-hit-line">
              <FormattedMessage id="ingest.hits" />: {hitEntries.map(([k, n]) => `${k}×${n}`).join(", ")}
            </p>
          ) : null}

          <details className="ingest-tech">
            <summary>
              <FormattedMessage id="ingest.techDetails" />
            </summary>
            <dl className="ingest-tech-grid">
              <div>
                <dt>
                  <FormattedMessage id="ingest.tech.level" />
                </dt>
                <dd>L{preview.sensitivity_level}</dd>
              </div>
              <div>
                <dt>
                  <FormattedMessage id="ingest.tech.pack" />
                </dt>
                <dd>{preview.rule_pack}</dd>
              </div>
              <div>
                <dt>
                  <FormattedMessage id="ingest.tech.chunks" />
                </dt>
                <dd>{preview.chunk_count ?? "—"}</dd>
              </div>
              <div>
                <dt>
                  <FormattedMessage id="ingest.tech.hash" />
                </dt>
                <dd className="mono">{preview.content_hash.slice(0, 16)}…</dd>
              </div>
            </dl>
          </details>

          <label className="field field-stack">
            <b>
              <FormattedMessage id="ingest.titleField" />
            </b>
            <input
              className="field-control"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              disabled={busy}
              spellCheck={false}
            />
          </label>

          {unchanged ? (
            <div className="ingest-single">
              <h4>
                <FormattedMessage id="ingest.extracted" />
              </h4>
              <ExtractedBody text={preview.original} />
            </div>
          ) : (
            <div className="ingest-diff">
              <h4>
                <FormattedMessage id="ingest.diff" />
              </h4>
              <RedactDiff segments={segments} />
            </div>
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
            <Button
              disabled={busy}
              onClick={() => {
                setPreview(null);
                setErr("");
                setTitle("");
              }}
            >
              <FormattedMessage id="ingest.cancel" />
            </Button>
            <Button variant="primary" disabled={busy || preview.rejected} onClick={() => void onConfirm()}>
              <FormattedMessage id="ingest.confirm" />
            </Button>
          </div>
        </DataCard>
      ) : null}
    </>
  );
}
