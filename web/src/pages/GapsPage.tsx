import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { FormattedMessage, useIntl } from "react-intl";
import { apiGet, ApiRequestError } from "../lib/api";
import { PageHeader } from "../components/PageHeader";
import { DataCard } from "../components/DataCard";
import { EmptyState } from "../components/EmptyState";
import { Button } from "../components/Button";

type GapQuery = {
  query: string;
  count: number;
  last_seen: number;
};

type GapsResult = {
  since: number;
  items: GapQuery[];
};

const WINDOWS = [
  { days: 7, label: "gaps.window.7d" },
  { days: 30, label: "gaps.window.30d" },
  { days: 90, label: "gaps.window.90d" },
];

export function GapsPage() {
  const intl = useIntl();
  const [days, setDays] = useState(7);
  const [items, setItems] = useState<GapQuery[]>([]);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setBusy(true);
    setErr("");
    try {
      const since = Math.floor(Date.now() / 1000) - days * 86400;
      const out = await apiGet<GapsResult>(`/api/v1/gaps?since=${since}&limit=100`);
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
  }, [days, intl]);

  useEffect(() => {
    void load();
  }, [load]);

  const cellStyle = { padding: "0.35rem 0.5rem", verticalAlign: "top" } as const;

  return (
    <>
      <PageHeader
        title={<FormattedMessage id="gaps.title" />}
        actions={
          <Button className="ghost" onClick={() => void load()} disabled={busy}>
            <FormattedMessage id="gaps.refresh" />
          </Button>
        }
      />
      <p className="meta">
        <FormattedMessage id="gaps.subtitle" />
      </p>
      <div className="toolbar">
        {WINDOWS.map((w) => (
          <Button
            key={w.days}
            className={days === w.days ? undefined : "ghost"}
            onClick={() => setDays(w.days)}
          >
            <FormattedMessage id={w.label} />
          </Button>
        ))}
      </div>
      {err ? <p className="err">{err}</p> : null}
      <DataCard title={<FormattedMessage id="gaps.recent" />}>
        {!items.length ? (
          <>
            <EmptyState>
              <FormattedMessage id="gaps.empty" />
            </EmptyState>
            <div className="empty-actions">
              <Link to="/record">
                <FormattedMessage id="gaps.recordLesson" />
              </Link>
              <Link to="/">
                <FormattedMessage id="gaps.trySearch" />
              </Link>
            </div>
          </>
        ) : (
          <>
            <div className="desktop-table" style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.85rem" }}>
              <thead>
                <tr>
                  <th style={{ ...cellStyle, textAlign: "start" }}>
                    <FormattedMessage id="gaps.col.query" />
                  </th>
                  <th style={{ ...cellStyle, textAlign: "start" }}>
                    <FormattedMessage id="gaps.col.count" />
                  </th>
                  <th style={{ ...cellStyle, textAlign: "start" }}>
                    <FormattedMessage id="gaps.col.last" />
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.query} style={{ borderTop: "1px solid var(--border, #ddd)" }}>
                    <td style={cellStyle}>{item.query}</td>
                    <td style={cellStyle}>{item.count}</td>
                    <td style={{ ...cellStyle, whiteSpace: "nowrap" }}>
                      {new Date(item.last_seen * 1000).toLocaleString(intl.locale)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
            <div className="mobile-cards">
              {items.map((item) => (
                <article className="mobile-card" key={item.query}>
                  <h4 style={{ wordBreak: "break-word" }}>{item.query}</h4>
                  <p className="meta">
                    <FormattedMessage id="gaps.col.count" />: {item.count}
                  </p>
                  <p className="meta">{new Date(item.last_seen * 1000).toLocaleString(intl.locale)}</p>
                </article>
              ))}
            </div>
          </>
        )}
      </DataCard>
    </>
  );
}
