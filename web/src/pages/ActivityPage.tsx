import { useCallback, useEffect, useState } from "react";
import { FormattedMessage, useIntl } from "react-intl";
import { apiGet, ApiRequestError } from "../lib/api";
import { activityDetail, label } from "../lib/labels";
import { PageHeader } from "../components/PageHeader";
import { DataCard } from "../components/DataCard";
import { EmptyState } from "../components/EmptyState";
import { Button } from "../components/Button";

type ActivityItem = {
  id: number;
  ts: number;
  agent?: string;
  session_id?: string;
  action: string;
  target_type?: string;
  target_uid?: string;
  detail?: string;
};

type ActivityResult = {
  items: ActivityItem[];
};

const WINDOWS = [
  { hours: 1, label: "activity.window.1h" },
  { hours: 24, label: "activity.window.24h" },
  { hours: 168, label: "activity.window.7d" },
];

export function ActivityPage() {
  const intl = useIntl();
  const [hours, setHours] = useState(24);
  const [items, setItems] = useState<ActivityItem[]>([]);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setBusy(true);
    setErr("");
    try {
      const since = Math.floor(Date.now() / 1000) - hours * 3600;
      const out = await apiGet<ActivityResult>(`/api/v1/activity?since=${since}&limit=200`);
      setItems(out.items || []);
    } catch (ex) {
      const code = ex instanceof ApiRequestError ? ex.code : "ERR_INTERNAL";
      setErr(
        intl.formatMessage({
          id: `error.${code}`,
          defaultMessage: intl.formatMessage({ id: "error.generic" }),
        }),
      );
    } finally {
      setBusy(false);
    }
  }, [hours, intl]);

  useEffect(() => {
    void load();
  }, [load]);

  const cellStyle = { padding: "0.35rem 0.5rem", verticalAlign: "top" } as const;

  return (
    <>
      <PageHeader
        title={<FormattedMessage id="activity.title" />}
        actions={
          <Button className="ghost" onClick={() => void load()} disabled={busy}>
            <FormattedMessage id="activity.refresh" />
          </Button>
        }
      />
      <p className="meta">
        <FormattedMessage id="activity.subtitle" />
      </p>
      <div className="toolbar">
        {WINDOWS.map((w) => (
          <Button
            key={w.hours}
            className={hours === w.hours ? undefined : "ghost"}
            onClick={() => setHours(w.hours)}
          >
            <FormattedMessage id={w.label} />
          </Button>
        ))}
      </div>
      {err ? <p className="err">{err}</p> : null}
      <DataCard title={<FormattedMessage id="activity.recent" />}>
        {!items.length ? (
          <EmptyState>
            <FormattedMessage id="activity.empty" />
          </EmptyState>
        ) : (
          <>
            <div className="desktop-table" style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.85rem" }}>
                <thead>
                  <tr>
                    <th style={{ ...cellStyle, textAlign: "start" }}>
                      <FormattedMessage id="activity.col.time" />
                    </th>
                    <th style={{ ...cellStyle, textAlign: "start" }}>
                      <FormattedMessage id="activity.col.agent" />
                    </th>
                    <th style={{ ...cellStyle, textAlign: "start" }}>
                      <FormattedMessage id="activity.col.action" />
                    </th>
                    <th style={{ ...cellStyle, textAlign: "start" }}>
                      <FormattedMessage id="activity.col.target" />
                    </th>
                    <th style={{ ...cellStyle, textAlign: "start" }}>
                      <FormattedMessage id="activity.col.detail" />
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => (
                    <tr key={item.id} style={{ borderTop: "1px solid var(--border, #ddd)" }}>
                      <td style={{ ...cellStyle, whiteSpace: "nowrap" }}>
                        {new Date(item.ts * 1000).toLocaleString(intl.locale)}
                      </td>
                      <td style={cellStyle}>
                        {item.agent || intl.formatMessage({ id: "label.kind.unknown" })}
                        {item.session_id ? (
                          <div className="meta mono" style={{ fontSize: "0.75rem", wordBreak: "break-all" }}>
                            {item.session_id}
                          </div>
                        ) : null}
                      </td>
                      <td style={cellStyle}>{label(intl, "activityAction", item.action)}</td>
                      <td style={cellStyle}>
                        {item.target_uid ? (
                          <span className="mono" title={item.target_uid} style={{ wordBreak: "break-all" }}>
                            {item.target_uid}
                          </span>
                        ) : null}
                        {!item.target_uid && item.target_type ? (
                          <span>{label(intl, "kind", item.target_type)}</span>
                        ) : null}
                        {!item.target_uid && !item.target_type ? "—" : null}
                      </td>
                      <td style={cellStyle}>
                        <div>{activityDetail(intl, item.detail)}</div>
                        {item.detail && activityDetail(intl, item.detail) !== item.detail ? (
                          <details className="meta" style={{ marginTop: "0.25rem" }}>
                            <summary>{intl.formatMessage({ id: "activity.technical" })}</summary>
                            <span className="mono">{item.detail}</span>
                          </details>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mobile-cards">
              {items.map((item) => (
                <article className="mobile-card" key={item.id}>
                  <div className="hit-meta">
                    <span className="meta">{new Date(item.ts * 1000).toLocaleString(intl.locale)}</span>
                    <span className="badge">{item.agent || intl.formatMessage({ id: "label.kind.unknown" })}</span>
                  </div>
                  <h4>{label(intl, "activityAction", item.action)}</h4>
                  {item.target_uid ? (
                    <p className="meta mono" style={{ wordBreak: "break-all" }}>
                      {item.target_uid}
                    </p>
                  ) : item.target_type ? (
                    <p className="meta">{label(intl, "kind", item.target_type)}</p>
                  ) : null}
                  <p className="meta">{activityDetail(intl, item.detail)}</p>
                  {item.session_id ? (
                    <p className="meta mono" style={{ wordBreak: "break-all" }}>
                      {item.session_id}
                    </p>
                  ) : null}
                  {item.detail && activityDetail(intl, item.detail) !== item.detail ? (
                    <details className="meta">
                      <summary>{intl.formatMessage({ id: "activity.technical" })}</summary>
                      <span className="mono" style={{ wordBreak: "break-all" }}>
                        {item.detail}
                      </span>
                    </details>
                  ) : null}
                </article>
              ))}
            </div>
          </>
        )}
      </DataCard>
    </>
  );
}
