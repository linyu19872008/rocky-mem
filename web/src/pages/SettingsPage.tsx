import { useCallback, useEffect, useState, type KeyboardEvent } from "react";
import { FormattedMessage, useIntl } from "react-intl";
import { useSearchParams } from "react-router-dom";
import { api, apiGet, formatApiError } from "../lib/api";
import { DataCard } from "../components/DataCard";
import { LocaleSelect } from "../components/LocaleSelect";
import { Button } from "../components/Button";
import { Icon } from "../components/Icon";
import { useDialog } from "../components/dialog/DialogProvider";
import { useLocale } from "../lib/i18n";
import { useTheme } from "../lib/theme";
import type { ThemeMode } from "../lib/boot";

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
type Action = "backup" | "reindex" | "export-md" | "export-jsonl";
type Feedback = { scope: "backup" | "reindex" | "export"; tone: "ok" | "bad"; text: string };

const TABS: Tab[] = ["prefs", "health", "data"];
const THEMES: ThemeMode[] = ["system", "light", "dark"];

function download(name: string, text: string, mime: string) {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

function SettingsNotice({ feedback }: { feedback: Feedback | null }) {
  if (!feedback) return null;
  return (
    <p className={`settings-notice ${feedback.tone}`} role={feedback.tone === "bad" ? "alert" : "status"}>
      {feedback.text}
    </p>
  );
}

function themeLabel(intl: ReturnType<typeof useIntl>, mode: ThemeMode): string {
  const id = mode === "system" ? "theme.systemShort" : mode === "light" ? "theme.lightShort" : "theme.darkShort";
  return intl.formatMessage({ id });
}

export function SettingsPage() {
  const intl = useIntl();
  const { confirm } = useDialog();
  const { locale } = useLocale();
  const { mode, setMode } = useTheme();
  const [params, setParams] = useSearchParams();
  const requestedTab = params.get("tab");
  const tab: Tab = requestedTab === "health" || requestedTab === "data" ? requestedTab : "prefs";
  const [doctor, setDoctor] = useState<Doctor | null>(null);
  const [doctorRaw, setDoctorRaw] = useState("");
  const [doctorErr, setDoctorErr] = useState("");
  const [doctorBusy, setDoctorBusy] = useState(true);
  const [doctorCheckedAt, setDoctorCheckedAt] = useState<Date | null>(null);
  const [busy, setBusy] = useState<Action | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [lastBackup, setLastBackup] = useState<BackupResult | null>(null);
  const [localeDirty, setLocaleDirty] = useState(false);

  const loadDoctor = useCallback(async () => {
    setDoctorBusy(true);
    setDoctorErr("");
    try {
      const data = await apiGet<Doctor>("/api/v1/doctor");
      setDoctor(data);
      setDoctorRaw(JSON.stringify(data, null, 2));
      setDoctorCheckedAt(new Date());
    } catch (ex) {
      setDoctorErr(formatApiError(intl, ex));
    } finally {
      setDoctorBusy(false);
    }
  }, [intl]);

  useEffect(() => {
    void loadDoctor();
  }, [loadDoctor]);

  function selectTab(next: Tab) {
    const nextParams = new URLSearchParams(params);
    nextParams.set("tab", next);
    setParams(nextParams, { replace: true });
  }

  function onTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % TABS.length;
    if (event.key === "ArrowLeft") nextIndex = (index - 1 + TABS.length) % TABS.length;
    if (event.key === "Home") nextIndex = 0;
    if (event.key === "End") nextIndex = TABS.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    const next = TABS[nextIndex];
    selectTab(next);
    requestAnimationFrame(() => document.getElementById(`settings-tab-${next}`)?.focus());
  }

  async function runBackup() {
    setBusy("backup");
    setFeedback(null);
    try {
      const out = await api<BackupResult>("/api/v1/backup", { retain: 14 }, "POST", 300000);
      setLastBackup(out);
      setFeedback({
        scope: "backup",
        tone: "ok",
        text: intl.formatMessage(
          { id: "settings.backup.done" },
          { path: out.path, mb: (out.bytes / 1048576).toFixed(2), at: out.created_at, pruned: out.pruned?.length ?? 0 },
        ),
      });
    } catch (ex) {
      setFeedback({ scope: "backup", tone: "bad", text: formatApiError(intl, ex) });
    } finally {
      setBusy(null);
    }
  }

  async function runReindex() {
    const ok = await confirm({
      title: intl.formatMessage({ id: "settings.data.reindexTitle" }),
      body: intl.formatMessage({ id: "settings.data.reindexBody" }),
      confirmLabel: intl.formatMessage({ id: "settings.data.reindex" }),
    });
    if (!ok) return;
    setBusy("reindex");
    setFeedback(null);
    try {
      const out = await api<ReindexResult>("/api/v1/reindex", {}, "POST", 300000);
      setFeedback({
        scope: "reindex",
        tone: "ok",
        text: intl.formatMessage(
          { id: "settings.data.reindexDone" },
          {
            memory: out.memory_indexed ?? 0,
            experience: out.experience_indexed ?? 0,
            chunk: out.chunk_indexed ?? 0,
          },
        ),
      });
    } catch (ex) {
      setFeedback({ scope: "reindex", tone: "bad", text: formatApiError(intl, ex) });
    } finally {
      setBusy(null);
    }
  }

  async function runExport(format: "md" | "jsonl") {
    const action: Action = format === "md" ? "export-md" : "export-jsonl";
    setBusy(action);
    setFeedback(null);
    try {
      const out = await api<ExportResult>("/api/v1/export", { format }, "POST", 300000);
      download(`rocky-mem-export.${format === "md" ? "md" : "jsonl"}`, out.body, "text/plain");
      setFeedback({
        scope: "export",
        tone: "ok",
        text: intl.formatMessage({ id: "settings.data.exported" }, { count: out.count }),
      });
    } catch (ex) {
      setFeedback({ scope: "export", tone: "bad", text: formatApiError(intl, ex) });
    } finally {
      setBusy(null);
    }
  }

  async function copyBackupPath() {
    if (!lastBackup) return;
    try {
      await navigator.clipboard.writeText(lastBackup.path);
      setFeedback({ scope: "backup", tone: "ok", text: intl.formatMessage({ id: "settings.copyPath.done" }) });
    } catch {
      setFeedback({ scope: "backup", tone: "bad", text: intl.formatMessage({ id: "settings.copyPath.failed" }) });
    }
  }

  const healthOk = !!doctor && doctor.fts_available === true && doctor.search_doc_ok === true;
  const healthTone = doctorErr ? "bad" : !doctor ? "muted" : healthOk ? "ok" : "warn";
  const healthTitleId = doctorErr
    ? "settings.health.error"
    : !doctor
      ? "settings.doctorLoading"
      : healthOk
        ? "settings.doctorOk"
        : "settings.doctorBad";
  const checkedLabel = doctorCheckedAt
    ? new Intl.DateTimeFormat(intl.locale, { hour: "2-digit", minute: "2-digit" }).format(doctorCheckedAt)
    : "—";
  const valueOf = (n?: number) => (typeof n === "number" ? n.toLocaleString(intl.locale) : "—");
  const themeOptions = THEMES.map((value) => ({
    value,
    label: themeLabel(intl, value),
    preview: value,
  }));

  return (
    <div className="settings-page">
      <div className="page-head">
        <div>
          <h1 className="page-title">
            <FormattedMessage id="settings.title" />
          </h1>
          <p className="settings-subtitle">
            <FormattedMessage id="settings.instanceHint" values={{ version: doctor?.version || "—" }} />
          </p>
        </div>
      </div>

      <div className="tabs" role="tablist" aria-label={intl.formatMessage({ id: "settings.title" })}>
        {TABS.map((t, index) => (
          <button
            key={t}
            id={`settings-tab-${t}`}
            type="button"
            role="tab"
            aria-selected={tab === t}
            aria-controls={`settings-panel-${t}`}
            tabIndex={tab === t ? 0 : -1}
            className={`tab ${tab === t ? "active" : ""}`}
            onClick={() => selectTab(t)}
            onKeyDown={(event) => onTabKeyDown(event, index)}
          >
            <FormattedMessage id={`settings.tab.${t}`} />
          </button>
        ))}
      </div>

      <div id={`settings-panel-${tab}`} role="tabpanel" aria-labelledby={`settings-tab-${tab}`} className="settings-panel">
        {tab === "prefs" ? (
          <>
            <div className="settings-grid">
              <DataCard className="settings-card" title={<FormattedMessage id="settings.language" />}>
                <p className="settings-copy"><FormattedMessage id="settings.languageHint" /></p>
                <div className="settings-control-row">
                  <LocaleSelect onChange={() => setLocaleDirty(true)} />
                  <span className="settings-current">
                    <FormattedMessage id="settings.currentLocale" values={{ value: locale === "zh-CN" ? "中文" : "English" }} />
                  </span>
                </div>
                {localeDirty ? (
                  <div className="settings-inline-notice">
                    <span><FormattedMessage id="settings.localeDirty" /></span>
                    <Button size="sm" onClick={() => window.location.reload()}>
                      <FormattedMessage id="settings.reload" />
                    </Button>
                  </div>
                ) : null}
              </DataCard>

              <DataCard className="settings-card" title={<FormattedMessage id="settings.appearance" />}>
                <p className="settings-copy"><FormattedMessage id="settings.appearanceHint" /></p>
                <div className="theme-picker" role="radiogroup" aria-label={intl.formatMessage({ id: "theme.label" })}>
                  {themeOptions.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      role="radio"
                      aria-checked={mode === option.value}
                      className={`theme-choice ${mode === option.value ? "active" : ""}`}
                      onClick={() => setMode(option.value)}
                    >
                      <span className={`theme-preview ${option.preview}`} aria-hidden="true" />
                      <span>{option.label}</span>
                      {mode === option.value ? <Icon name="check" size={12} /> : null}
                    </button>
                  ))}
                </div>
                <span className="settings-current">
                  <FormattedMessage id="settings.currentTheme" values={{ value: themeLabel(intl, mode) }} />
                </span>
              </DataCard>
            </div>

            <DataCard className="settings-card settings-card-wide" title={<FormattedMessage id="settings.instance" />}>
              <p className="settings-copy"><FormattedMessage id="settings.instanceDetail" /></p>
              <div className="settings-instance-grid">
                <div><span><FormattedMessage id="settings.summary.version" /></span><b>{doctor?.version || "—"}</b></div>
                <div><span><FormattedMessage id="settings.summary.contract" /></span><b>{doctor?.contract ?? "—"}</b></div>
                <div><span><FormattedMessage id="settings.summary.schema" /></span><b>{doctor?.schema_version || "—"}</b></div>
              </div>
              <div className="settings-actions">
                <Button size="sm" variant="ghost" onClick={() => selectTab("health")}>
                  <FormattedMessage id="settings.viewHealth" />
                  <Icon name="chevronRight" size={13} />
                </Button>
              </div>
            </DataCard>
          </>
        ) : null}

        {tab === "health" ? (
          <DataCard className="settings-card settings-card-wide" title={<FormattedMessage id="settings.health" />}>
            <div className={`settings-health-summary ${healthTone}`}>
              <span className={`status-dot ${healthTone === "ok" ? "" : healthTone}`} />
              <div className="settings-health-copy">
                <b><FormattedMessage id={healthTitleId} /></b>
                <span>
                  <FormattedMessage id="settings.health.checked" values={{ time: checkedLabel }} />
                </span>
              </div>
              <Button size="sm" variant="ghost" disabled={doctorBusy} onClick={() => void loadDoctor()}>
                <Icon name="refresh" size={13} />
                <FormattedMessage id="settings.health.refresh" />
              </Button>
            </div>

            {doctorErr ? <p className="err" role="alert">{doctorErr}</p> : null}

            {doctor ? (
              <>
                <div className="settings-kpis">
                  <div><span><FormattedMessage id="settings.summary.memories" /></span><b>{valueOf(doctor.active_memory)}</b></div>
                  <div><span><FormattedMessage id="settings.summary.experiences" /></span><b>{valueOf(doctor.experience_count)}</b></div>
                  <div><span><FormattedMessage id="settings.summary.sources" /></span><b>{valueOf(doctor.source_count)}</b></div>
                  <div><span><FormattedMessage id="settings.summary.chunks" /></span><b>{valueOf(doctor.chunk_count)}</b></div>
                </div>

                <div className="settings-badges">
                  <span className={`settings-badge ${doctor.fts_available ? "ok" : "bad"}`}>
                    <span className={`status-dot ${doctor.fts_available ? "" : "bad"}`} />
                    <FormattedMessage id="settings.summary.fts" /> ·{" "}
                    <FormattedMessage id={doctor.fts_available ? "settings.summary.ok" : "settings.summary.bad"} />
                  </span>
                  <span className={`settings-badge ${doctor.search_doc_ok ? "ok" : "bad"}`}>
                    <span className={`status-dot ${doctor.search_doc_ok ? "" : "bad"}`} />
                    <FormattedMessage id="settings.summary.index" /> ·{" "}
                    <FormattedMessage id={doctor.search_doc_ok ? "settings.summary.ok" : "settings.summary.bad"} />
                  </span>
                </div>

                <p className="settings-meta-line">
                  <FormattedMessage id="settings.summary.version" /> {doctor.version || "—"}
                  <span className="settings-dot-sep">·</span>
                  <FormattedMessage id="settings.summary.contract" /> {doctor.contract ?? "—"}
                  <span className="settings-dot-sep">·</span>
                  <FormattedMessage id="settings.summary.schema" /> {doctor.schema_version || "—"}
                </p>

                <details className="settings-technical">
                  <summary><FormattedMessage id="settings.technical" /></summary>
                  <pre className="mono">{doctorRaw}</pre>
                </details>
              </>
            ) : doctorBusy ? (
              <div className="settings-skeleton" aria-hidden="true">
                <span /><span /><span />
              </div>
            ) : null}
          </DataCard>
        ) : null}

        {tab === "data" ? (
          <>
            <div className="settings-grid">
              <DataCard className="settings-card" title={<FormattedMessage id="settings.backup" />}>
                <p className="settings-copy"><FormattedMessage id="settings.backup.hint" /></p>
                {lastBackup ? (
                  <div className="settings-last-backup">
                    <div>
                      <span><FormattedMessage id="settings.lastBackup" /></span>
                      <b>{lastBackup.created_at} · {(lastBackup.bytes / 1048576).toFixed(2)} MiB</b>
                      <code title={lastBackup.path}>{lastBackup.path}</code>
                    </div>
                    <Button size="sm" variant="ghost" onClick={() => void copyBackupPath()}>
                      <FormattedMessage id="settings.copyPath" />
                    </Button>
                  </div>
                ) : (
                  <p className="meta"><FormattedMessage id="settings.noBackup" /></p>
                )}
                <div className="settings-actions">
                  <Button disabled={busy === "backup"} onClick={() => void runBackup()}>
                    {busy === "backup" ? <FormattedMessage id="settings.backup.running" /> : <FormattedMessage id="settings.backup.run" />}
                  </Button>
                </div>
                <SettingsNotice feedback={feedback?.scope === "backup" ? feedback : null} />
              </DataCard>

              <DataCard className="settings-card" title={<FormattedMessage id="settings.data.index" />}>
                <p className="settings-copy"><FormattedMessage id="settings.data.indexHint" /></p>
                <div className="settings-actions">
                  <Button variant="warn" disabled={busy === "reindex"} onClick={() => void runReindex()}>
                    {busy === "reindex" ? <FormattedMessage id="settings.data.reindexing" /> : <FormattedMessage id="settings.data.reindex" />}
                  </Button>
                </div>
                <SettingsNotice feedback={feedback?.scope === "reindex" ? feedback : null} />
              </DataCard>
            </div>

            <DataCard className="settings-card settings-card-wide" title={<FormattedMessage id="settings.data.export" />}>
              <p className="settings-copy"><FormattedMessage id="settings.data.exportHint" /></p>
              <div className="settings-export-grid">
                <div>
                  <b>Markdown</b>
                  <p><FormattedMessage id="settings.data.markdownHint" /></p>
                  <Button disabled={busy === "export-md"} onClick={() => void runExport("md")}>
                    {busy === "export-md" ? <FormattedMessage id="settings.data.exporting" /> : <FormattedMessage id="settings.data.exportMarkdown" />}
                  </Button>
                </div>
                <div>
                  <b>JSONL</b>
                  <p><FormattedMessage id="settings.data.jsonlHint" /></p>
                  <Button disabled={busy === "export-jsonl"} onClick={() => void runExport("jsonl")}>
                    {busy === "export-jsonl" ? <FormattedMessage id="settings.data.exporting" /> : <FormattedMessage id="settings.data.exportJsonl" />}
                  </Button>
                </div>
              </div>
              <SettingsNotice feedback={feedback?.scope === "export" ? feedback : null} />
            </DataCard>
          </>
        ) : null}
      </div>
    </div>
  );
}
