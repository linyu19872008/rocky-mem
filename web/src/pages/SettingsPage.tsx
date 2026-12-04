import { useEffect, useState } from "react";
import { FormattedMessage, useIntl } from "react-intl";
import { api, apiGet, formatApiError } from "../lib/api";
import { DataCard } from "../components/DataCard";
import { LocaleSelect } from "../components/LocaleSelect";
import { ThemeToggle } from "../components/ThemeToggle";
import { Button } from "../components/Button";
import { useDialog } from "../components/dialog/DialogProvider";

type Doctor = {
  version?: string;
  contract?: number;
  schema_version?: string;
  fts_available?: boolean;
  search_doc_ok?: boolean;
  active_memory?: number;
  experience_count?: number;
  source_count?: number;
  chunk_count?: number;
  [key: string]: unknown;
};

type BackupResult = { path: string; bytes: number; created_at: string; pruned?: string[] };
type ReindexResult = { memory_indexed?: number; experience_indexed?: number; chunk_indexed?: number; deleted?: number };
type ExportResult = { format: string; body: string; count: number };

type Tab = "prefs" | "health" | "data";

function download(name: string, text: string, mime: string) {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export function SettingsPage() {
  const intl = useIntl();
  const { confirm } = useDialog();
  const [tab, setTab] = useState<Tab>("prefs");
  const [doctor, setDoctor] = useState<Doctor | null>(null);
  const [doctorRaw, setDoctorRaw] = useState("");
  const [doctorErr, setDoctorErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  useEffect(() => {
    apiGet<Doctor>("/api/v1/doctor")
      .then((data) => {
        setDoctor(data);
        setDoctorRaw(JSON.stringify(data, null, 2));
      })
      .catch((ex) => setDoctorErr(formatApiError(intl, ex)));
  }, [intl]);

  async function runBackup() {
    setBusy(true);
    setErr("");
    setMsg("");
    try {
      const out = await api<BackupResult>("/api/v1/backup", { retain: 14 });
      setMsg(intl.formatMessage({ id: "settings.backup.done" }, { path: out.path, mb: (out.bytes / 1048576).toFixed(2), at: out.created_at, pruned: out.pruned?.length ?? 0 }));
    } catch (ex) {
      setErr(formatApiError(intl, ex));
    } finally {
      setBusy(false);
    }
  }

  async function runReindex() {
    const ok = await confirm({
      title: intl.formatMessage({ id: "settings.data.reindexTitle" }),
      body: intl.formatMessage({ id: "settings.data.reindexBody" }),
      confirmLabel: intl.formatMessage({ id: "settings.data.reindex" }),
    });
    if (!ok) return;
    setBusy(true);
    setErr("");
    setMsg("");
    try {
      const out = await api<ReindexResult>("/api/v1/reindex", {});
      setMsg(
        intl.formatMessage(
          { id: "settings.data.reindexDone" },
          {
            memory: out.memory_indexed ?? 0,
            experience: out.experience_indexed ?? 0,
            chunk: out.chunk_indexed ?? 0,
          },
        ),
      );
    } catch (ex) {
      setErr(formatApiError(intl, ex));
    } finally {
      setBusy(false);
    }
  }

  async function runExport(format: "md" | "jsonl") {
    setBusy(true);
    setErr("");
    setMsg("");
    try {
      const out = await api<ExportResult>("/api/v1/export", { format });
      download(`rocky-mem-export.${format === "md" ? "md" : "jsonl"}`, out.body, "text/plain");
      setMsg(intl.formatMessage({ id: "settings.data.exported" }, { count: out.count }));
    } catch (ex) {
      setErr(formatApiError(intl, ex));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="page-title">
            <FormattedMessage id="settings.title" />
          </h1>
          <p className="page-sub">
            <FormattedMessage id="settings.subtitle" />
          </p>
        </div>
      </div>
      <div className="tabs" role="tablist">
        {(["prefs", "health", "data"] as const).map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            className={`tab ${tab === t ? "active" : ""}`}
            onClick={() => {
              setTab(t);
              setMsg("");
              setErr("");
            }}
          >
            <FormattedMessage id={`settings.tab.${t}`} />
          </button>
        ))}
      </div>

      {msg ? <p className="meta" style={{ color: "var(--ok)" }}>{msg}</p> : null}
      {err ? <p className="err">{err}</p> : null}

      {tab === "prefs" ? (
        <DataCard title={<FormattedMessage id="settings.prefs" />}>
          <p className="meta" style={{ marginTop: 0 }}>
            <FormattedMessage id="settings.prefsHint" />
          </p>
          <div style={{ display: "flex", gap: "1rem", alignItems: "center", flexWrap: "wrap" }}>
            <span className="meta">
              <FormattedMessage id="locale.label" />
            </span>
            <LocaleSelect />
            <span className="meta">
              <FormattedMessage id="theme.label" />
            </span>
            <ThemeToggle />
          </div>
        </DataCard>
      ) : null}

      {tab === "health" ? (
        <DataCard title={<FormattedMessage id="settings.health" />}>
          {doctorErr ? <p className="err">{doctorErr}</p> : null}
          {doctor ? (
            <div className="fields">
              <div className="field">
                <b>{intl.formatMessage({ id: "settings.summary.version" })}:</b> {doctor.version || "—"}
              </div>
              <div className="field">
                <b>{intl.formatMessage({ id: "settings.summary.contract" })}:</b> {doctor.contract ?? "—"}
              </div>
              <div className="field">
                <b>{intl.formatMessage({ id: "settings.summary.schema" })}:</b> {doctor.schema_version || "—"}
              </div>
              <div className="field">
                <b>{intl.formatMessage({ id: "settings.summary.fts" })}:</b>{" "}
                {doctor.fts_available
                  ? intl.formatMessage({ id: "settings.summary.ok" })
                  : intl.formatMessage({ id: "settings.summary.bad" })}
              </div>
              <div className="field">
                <b>{intl.formatMessage({ id: "settings.summary.index" })}:</b>{" "}
                {doctor.search_doc_ok
                  ? intl.formatMessage({ id: "settings.summary.ok" })
                  : intl.formatMessage({ id: "settings.summary.bad" })}
              </div>
              <div className="field">
                <b>{intl.formatMessage({ id: "settings.summary.memories" })}:</b> {doctor.active_memory ?? "—"}
              </div>
              <div className="field">
                <b>{intl.formatMessage({ id: "settings.summary.experiences" })}:</b> {doctor.experience_count ?? "—"}
              </div>
              <div className="field">
                <b>{intl.formatMessage({ id: "settings.summary.sources" })}:</b> {doctor.source_count ?? "—"}
              </div>
              <div className="field">
                <b>{intl.formatMessage({ id: "settings.summary.chunks" })}:</b> {doctor.chunk_count ?? "—"}
              </div>
              <details className="meta" style={{ marginTop: "0.75rem" }}>
                <summary>{intl.formatMessage({ id: "settings.technical" })}</summary>
                <pre className="mono">{doctorRaw}</pre>
              </details>
            </div>
          ) : (
            <p className="meta">{intl.formatMessage({ id: "common.loading" })}</p>
          )}
        </DataCard>
      ) : null}

      {tab === "data" ? (
        <>
          <DataCard title={<FormattedMessage id="settings.ops" />}>
            <p className="meta" style={{ marginTop: 0 }}>
              <FormattedMessage id="settings.backup.hint" />
            </p>
            <Button variant="primary" disabled={busy} onClick={() => void runBackup()}>
              <FormattedMessage id={busy ? "settings.backup.running" : "settings.backup.run"} />
            </Button>
          </DataCard>

          <DataCard title={<FormattedMessage id="settings.data.index" />}>
            <p className="meta" style={{ marginTop: 0 }}>
              <FormattedMessage id="settings.data.indexHint" />
            </p>
            <Button disabled={busy} onClick={() => void runReindex()}>
              <FormattedMessage id="settings.data.reindex" />
            </Button>
          </DataCard>

          <DataCard title={<FormattedMessage id="settings.data.export" />}>
            <p className="meta" style={{ marginTop: 0 }}>
              <FormattedMessage id="settings.data.exportHint" />
            </p>
            <div className="row-actions">
              <Button disabled={busy} onClick={() => void runExport("md")}>
                Markdown
              </Button>
              <Button disabled={busy} onClick={() => void runExport("jsonl")}>
                JSONL
              </Button>
            </div>
          </DataCard>
        </>
      ) : null}
    </>
  );
}
