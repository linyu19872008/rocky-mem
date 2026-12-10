import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { FormattedMessage, useIntl, type IntlShape } from "react-intl";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { apiGet, formatApiError, isAbortError } from "../lib/api";
import { InfoHint } from "../components/InfoHint";
import { RefreshButton } from "../components/RefreshButton";
import "./analytics.css";

type RangeKey = "7d" | "30d" | "90d" | "custom";

type AnalyticsResult = {
  schema: number;
  range: { from: number; to: number; bucket: "day" | "week" | "month"; tz_offset: number };
  summary: {
    active_total: number;
    active_memory: number;
    active_experience: number;
    active_source: number;
    created: number;
    created_delta: number;
    created_previous: number;
    searches: number;
    searches_delta: number;
    searches_previous: number;
    hit_rate: number | null;
    hit_rate_delta: number | null;
    open_gaps: number;
    resolved_gaps: number;
    ignored_gaps: number;
    pending_review: number;
    reviewed: number;
    reviewed_delta: number;
    reviewed_previous: number;
  };
  series: {
    buckets: string[];
    created: { memory: number[]; experience: number[]; source: number[] };
    search: { total: number[]; hit: number[]; uncounted: number[] };
    review: { approved: number[]; rejected: number[] };
    gaps: { new: number[]; resolved: number[]; ignored: number[]; reopened: number[] };
  };
  breakdown: {
    trust: { trust: string; count: number }[];
    types: { type: string; count: number }[];
    tags: { tag: string; count: number }[];
  };
  meta: { legacy_search_rows: number; audit_rows: number; truncated: boolean };
};

const RANGE_KEYS: RangeKey[] = ["7d", "30d", "90d", "custom"];
const RANGE_DAYS: Record<Exclude<RangeKey, "custom">, number> = { "7d": 7, "30d": 30, "90d": 90 };
const trustColor: Record<string, string> = {
  active: "var(--ok)",
  proposed: "var(--warn)",
  contested: "var(--conflict)",
  stale: "var(--muted)",
};

function pct(value: number | null): string {
  return value === null ? "—" : `${Math.round(value * 100)}%`;
}

function signed(value: number): string {
  return `${value > 0 ? "+" : ""}${value}`;
}

function shortDate(label: string): string {
  const date = new Date(`${label}T00:00:00`);
  return `${date.getMonth() + 1}/${date.getDate()}`;
}

function rangeFromParams(params: URLSearchParams): { range: RangeKey; from: number; to: number } {
  const requested = params.get("range") as RangeKey | null;
  const range = requested && RANGE_KEYS.includes(requested) ? requested : "30d";
  if (range === "custom") {
    const from = Date.parse(`${params.get("from") || ""}T00:00:00`);
    const to = Date.parse(`${params.get("to") || ""}T23:59:59`);
    if (Number.isFinite(from) && Number.isFinite(to) && to > from) {
      return { range, from: Math.floor(from / 1000), to: Math.floor(to / 1000) + 1 };
    }
  }
  const days = range === "custom" ? 30 : RANGE_DAYS[range];
  const to = Math.floor(Date.now() / 1000) + 1;
  return { range: range === "custom" ? "30d" : range, from: to - days * 86400, to };
}

type TipItem = { name?: string; value?: number | string; color?: string };

function ChartTooltip({
  active,
  payload,
  label,
  percent,
}: {
  active?: boolean;
  payload?: TipItem[];
  label?: string;
  percent?: boolean;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="chart-tooltip">
      <div className="chart-tooltip-label">{label}</div>
      {payload.map((item, index) => (
        <div className="chart-tooltip-row" key={`${item.name || index}`}>
          <span className="chart-tooltip-dot" style={{ background: item.color }} />
          <span>{item.name}</span>
          <b>{item.value == null ? "—" : percent ? `${Math.round(Number(item.value) * 100)}%` : Number(item.value).toLocaleString()}</b>
        </div>
      ))}
    </div>
  );
}

type SearchPoint = { total?: number; hits?: number; counted?: number; hasData?: boolean; rate?: number };

function SearchTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: Array<{ payload?: SearchPoint }>;
  label?: string;
}) {
  const intl = useIntl();
  if (!active || !payload?.length) return null;
  const row = payload[0]?.payload;
  if (!row) return null;
  return (
    <div className="chart-tooltip">
      <div className="chart-tooltip-label">{label}</div>
      <div className="chart-tooltip-row">
        <span className="chart-tooltip-dot" style={{ background: "var(--button)" }} />
        <span>{intl.formatMessage({ id: "analytics.legend.searches" })}</span>
        <b>{(row.total || 0).toLocaleString()}</b>
      </div>
      <div className="chart-tooltip-row">
        <span className="chart-tooltip-dot" style={{ background: "var(--ok)" }} />
        <span>{intl.formatMessage({ id: "analytics.chart.hitRate" })}</span>
        <b>{row.rate == null ? "—" : `${Math.round(row.rate * 100)}%`}</b>
      </div>
      <div className="chart-tooltip-note">
        {row.hasData
          ? intl.formatMessage(
              { id: "analytics.search.sample" },
              { hits: row.hits || 0, counted: row.counted || 0 },
            )
          : intl.formatMessage({ id: "analytics.search.noDataNote" })}
      </div>
    </div>
  );
}

function RateDot({
  cx,
  cy,
  payload,
}: {
  cx?: number;
  cy?: number;
  payload?: SearchPoint;
}) {
  if (typeof cx !== "number" || typeof cy !== "number") return null;
  return (
    <circle
      cx={cx}
      cy={cy}
      r={2.5}
      fill={payload?.hasData ? "var(--ok)" : "var(--surface)"}
      stroke="var(--ok)"
      strokeWidth={payload?.hasData ? 0 : 1.5}
      opacity={payload?.hasData ? 1 : 0.65}
    />
  );
}

function trustLabel(intl: IntlShape, trust: string): string {
  return intl.formatMessage({
    id: `analytics.trust.${trust}`,
    defaultMessage: intl.formatMessage({ id: "entry.trust.unknown" }),
  });
}

type TrustRow = { trust?: string; count?: number };

function TrustTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload?: TrustRow }>;
}) {
  const intl = useIntl();
  if (!active || !payload?.length) return null;
  const row = payload[0]?.payload;
  if (!row?.trust) return null;
  return (
    <div className="chart-tooltip">
      <div className="chart-tooltip-label">
        {intl.formatMessage({ id: "analytics.chart.trust" })}
      </div>
      <div className="chart-tooltip-row">
        <span
          className="chart-tooltip-dot"
          style={{ background: trustColor[row.trust] || "var(--muted)" }}
        />
        <span>{trustLabel(intl, row.trust)}</span>
        <b>{row.count ?? 0}</b>
      </div>
    </div>
  );
}

function ChartCard({
  title,
  hint,
  wide,
  actions,
  children,
}: {
  title: ReactNode;
  hint?: ReactNode;
  wide?: boolean;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className={`analytics-card ${wide ? "wide" : ""}`}>
      <header className="analytics-card-head">
        <div>
          <h2>{title}</h2>
          {hint ? <p>{hint}</p> : null}
        </div>
        {actions}
      </header>
      {children}
    </section>
  );
}

function KpiCard({
  label,
  value,
  sub,
  delta,
  tone,
}: {
  label: ReactNode;
  value: string;
  sub: ReactNode;
  delta?: string;
  tone?: "good" | "bad" | "neutral";
}) {
  return (
    <div className="kpi-card">
      <div className="kpi-label">{label}</div>
      <div className="kpi-value">{value}</div>
      <div className={`kpi-foot ${tone || ""}`}>
        {delta ? <span className="kpi-delta">{delta}</span> : null}
        <span>{sub}</span>
      </div>
    </div>
  );
}

export function AnalyticsPage() {
  const intl = useIntl();
  const [params, setParams] = useSearchParams();
  const rangeParam = params.get("range") || "";
  const fromParam = params.get("from") || "";
  const toParam = params.get("to") || "";
  const { range, from, to } = useMemo(
    () => rangeFromParams(new URLSearchParams({ range: rangeParam, from: fromParam, to: toParam })),
    [rangeParam, fromParam, toParam],
  );
  const [data, setData] = useState<AnalyticsResult | null>(null);
  const [busy, setBusy] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [err, setErr] = useState("");
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const seq = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const current = ++seq.current;
    setBusy(true);
    setErr("");
    try {
      const tz = -new Date().getTimezoneOffset();
      const out = await apiGet<AnalyticsResult>(
        `/api/v1/analytics?from=${from}&to=${to}&tz_offset=${tz}`,
        controller.signal,
      );
      if (current !== seq.current) return;
      setData(out);
      setUpdatedAt(new Date());
    } catch (ex) {
      if (current !== seq.current || isAbortError(ex)) return;
      setErr(formatApiError(intl, ex));
      setData(null);
    } finally {
      if (current === seq.current) {
        setBusy(false);
        if (abortRef.current === controller) abortRef.current = null;
      }
    }
  }, [from, to, intl]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => () => abortRef.current?.abort(), []);

  async function refresh() {
    setRefreshing(true);
    try {
      await load();
    } finally {
      setRefreshing(false);
    }
  }

  function selectRange(next: RangeKey) {
    const p = new URLSearchParams(params);
    p.set("range", next);
    if (next === "custom") {
      const end = new Date();
      const start = new Date(end.getTime() - 30 * 86400_000);
      const fmt = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      p.set("from", p.get("from") || fmt(start));
      p.set("to", p.get("to") || fmt(end));
    } else {
      p.delete("from");
      p.delete("to");
    }
    setParams(p);
  }

  function applyCustom(fromValue: string, toValue: string) {
    if (!fromValue || !toValue) return;
    const p = new URLSearchParams(params);
    p.set("range", "custom");
    p.set("from", fromValue);
    p.set("to", toValue);
    setParams(p);
  }

  const [growthMode, setGrowthMode] = useState<"new" | "cumulative">("cumulative");
  const [hoverPanel, setHoverPanel] = useState<"volume" | "rate" | null>(null);
  const series = data?.series;
  const hasCreated = {
    memory: (series?.created.memory || []).some((n) => n > 0),
    experience: (series?.created.experience || []).some((n) => n > 0),
    source: (series?.created.source || []).some((n) => n > 0),
  };
  const growth = useMemo(() => {
    if (!series) return [];
    let memory = 0;
    let experience = 0;
    let source = 0;
    return series.buckets.map((label, i) => {
      const m = series.created.memory[i] || 0;
      const e = series.created.experience[i] || 0;
      const s = series.created.source[i] || 0;
      if (growthMode !== "new") {
        memory += m;
        experience += e;
        source += s;
      } else {
        memory = m;
        experience = e;
        source = s;
      }
      return {
        label: shortDate(label),
        memory,
        experience,
        source,
      };
    });
  }, [series, growthMode]);

  const searchSeries = useMemo(() => {
    if (!series) return [];
    return series.buckets.map((label, i) => {
      const total = series.search.total[i] || 0;
      const counted = total - (series.search.uncounted[i] || 0);
      const hits = series.search.hit[i] || 0;
      return {
        label: shortDate(label),
        total,
        hits,
        counted,
        hasData: counted > 0,
        rate: counted > 0 ? hits / counted : 0,
      };
    });
  }, [series]);

  const reviewSeries = useMemo(() => {
    if (!series) return [];
    return series.buckets.map((label, i) => ({
      label: shortDate(label),
      approved: series.review.approved[i] || 0,
      rejected: series.review.rejected[i] || 0,
    }));
  }, [series]);

  const gapSeries = useMemo(() => {
    if (!series) return [];
    return series.buckets.map((label, i) => ({
      label: shortDate(label),
      new: series.gaps.new[i] || 0,
      resolved: series.gaps.resolved[i] || 0,
      ignored: series.gaps.ignored[i] || 0,
      reopened: series.gaps.reopened[i] || 0,
    }));
  }, [series]);

  const trust = data?.breakdown.trust || [];
  const tags = data?.breakdown.tags || [];
  const totalTrust = trust.reduce((sum, item) => sum + item.count, 0);
  const createdDelta = data && data.summary.created_previous > 0 ? signed(data.summary.created_delta) : "";
  const searchesDelta = data && data.summary.searches_previous > 0 ? signed(data.summary.searches_delta) : "";
  const hitRate = data?.summary.hit_rate ?? null;

  return (
    <>
      <div className="page-head analytics-head">
        <div>
          <div className="page-title-row">
            <h1 className="page-title"><FormattedMessage id="analytics.title" /></h1>
            <InfoHint>
              <p><FormattedMessage id="analytics.info" /></p>
              <p><FormattedMessage id="analytics.info.time" /></p>
            </InfoHint>
          </div>
        </div>
        <div className="head-actions analytics-actions">
          <div className="segmented" role="tablist" aria-label={intl.formatMessage({ id: "analytics.range" })}>
            {(["7d", "30d", "90d"] as const).map((key) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={range === key}
                className={range === key ? "active" : ""}
                onClick={() => selectRange(key)}
              >
                <FormattedMessage id={`analytics.range.${key}`} />
              </button>
            ))}
            <button
              type="button"
              role="tab"
              aria-selected={range === "custom"}
              className={range === "custom" ? "active" : ""}
              onClick={() => selectRange("custom")}
            >
              <FormattedMessage id="analytics.range.custom" />
            </button>
          </div>
          <RefreshButton busy={busy} spinning={refreshing} onClick={refresh} />
        </div>
      </div>

      {range === "custom" ? (
        <div className="analytics-custom-range">
          <label>
            <FormattedMessage id="analytics.range.from" />
            <input
              type="date"
              defaultValue={params.get("from") || ""}
              onChange={(e) => applyCustom(e.target.value, params.get("to") || "")}
            />
          </label>
          <span className="faint">→</span>
          <label>
            <FormattedMessage id="analytics.range.to" />
            <input
              type="date"
              defaultValue={params.get("to") || ""}
              onChange={(e) => applyCustom(params.get("from") || "", e.target.value)}
            />
          </label>
        </div>
      ) : null}

      {err ? <p className="err">{err}</p> : null}

      {!data && busy ? (
        <div className="analytics-skeleton" aria-busy="true">
          <div className="analytics-kpis">
            {[0, 1, 2, 3].map((n) => <div className="kpi-card skeleton" key={n} />)}
          </div>
          <div className="analytics-grid">
            <div className="analytics-card skeleton tall" />
            <div className="analytics-card skeleton tall" />
          </div>
        </div>
      ) : null}

      {data ? (
        <>
          <div className="analytics-kpis">
            <KpiCard
              label={<FormattedMessage id="analytics.kpi.active" />}
              value={data.summary.active_total.toLocaleString()}
              sub={<FormattedMessage id="analytics.kpi.activeSub" values={{ memory: data.summary.active_memory, experience: data.summary.active_experience, source: data.summary.active_source }} />}
            />
            <KpiCard
              label={<FormattedMessage id="analytics.kpi.created" />}
              value={data.summary.created.toLocaleString()}
              delta={createdDelta}
              tone={data.summary.created_delta >= 0 ? "good" : "bad"}
              sub={data.summary.created_previous > 0
                ? <FormattedMessage id="analytics.kpi.vsPrev" />
                : <FormattedMessage id="analytics.kpi.noPrev" />}
            />
            <KpiCard
              label={<FormattedMessage id="analytics.kpi.searches" />}
              value={data.summary.searches.toLocaleString()}
              delta={searchesDelta}
              tone={data.summary.searches_delta >= 0 ? "good" : "bad"}
              sub={
                <span>
                  <FormattedMessage id="analytics.kpi.hitRate" values={{ rate: pct(hitRate) }} />
                  {data.meta.legacy_search_rows > 0 ? (
                    <> · <FormattedMessage id="analytics.kpi.legacy" values={{ count: data.meta.legacy_search_rows }} /></>
                  ) : null}
                </span>
              }
            />
            <KpiCard
              label={<FormattedMessage id="analytics.kpi.gaps" />}
              value={data.summary.open_gaps.toLocaleString()}
              sub={<FormattedMessage id="analytics.kpi.gapsSub" values={{ count: data.summary.pending_review }} />}
            />
          </div>

          <div className="analytics-grid">
            <ChartCard
              title={<FormattedMessage id="analytics.chart.growth" />}
              hint={<FormattedMessage id="analytics.chart.growthHint" />}
              actions={
                <div className="analytics-chart-actions">
                  <div className="segmented small" role="tablist" aria-label={intl.formatMessage({ id: "analytics.chart.growthMode" })}>
                    <button type="button" role="tab" aria-selected={growthMode === "new"} className={growthMode === "new" ? "active" : ""} onClick={() => setGrowthMode("new")}>
                      <FormattedMessage id="analytics.growth.new" />
                    </button>
                    <button type="button" role="tab" aria-selected={growthMode === "cumulative"} className={growthMode === "cumulative" ? "active" : ""} onClick={() => setGrowthMode("cumulative")}>
                      <FormattedMessage id="analytics.growth.cumulative" />
                    </button>
                  </div>
                </div>
              }
            >
              <div className="chart-legend">
                {hasCreated.memory ? <span><i style={{ background: "var(--button)" }} /><FormattedMessage id="analytics.legend.memory" /></span> : null}
                {hasCreated.experience ? <span><i style={{ background: "var(--accent)" }} /><FormattedMessage id="analytics.legend.experience" /></span> : null}
                {hasCreated.source ? <span><i style={{ background: "var(--warn)" }} /><FormattedMessage id="analytics.legend.source" /></span> : null}
              </div>
              <div className="chart-body">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={growth} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                    <CartesianGrid stroke="var(--line)" strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="label" interval="preserveStartEnd" tick={{ fill: "var(--muted)", fontSize: 11 }} tickLine={false} axisLine={false} minTickGap={24} />
                    <YAxis
                      allowDecimals={false}
                      domain={[0, "auto"]}
                      tickFormatter={(v) => Number(v).toLocaleString()}
                      tick={{ fill: "var(--muted)", fontSize: 11 }}
                      tickLine={false}
                      axisLine={false}
                      width={44}
                    />
                    <Tooltip content={<ChartTooltip />} cursor={{ stroke: "var(--line-strong)" }} />
                    {hasCreated.memory ? <Line type="monotone" dataKey="memory" name={intl.formatMessage({ id: "analytics.legend.memory" })} stroke="var(--button)" strokeWidth={2} dot={false}  isAnimationActive={false} /> : null}
                    {hasCreated.experience ? <Line type="monotone" dataKey="experience" name={intl.formatMessage({ id: "analytics.legend.experience" })} stroke="var(--accent)" strokeWidth={2} dot={false}  isAnimationActive={false} /> : null}
                    {hasCreated.source ? <Line type="monotone" dataKey="source" name={intl.formatMessage({ id: "analytics.legend.source" })} stroke="var(--warn)" strokeWidth={2} dot={false}  isAnimationActive={false} /> : null}
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </ChartCard>

            <ChartCard
              title={<FormattedMessage id="analytics.chart.trust" />}
              hint={<FormattedMessage id="analytics.chart.trustHint" />}
            >
              <div className="trust-panel">
                <div className="trust-donut">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={trust} dataKey="count" nameKey="trust" innerRadius="62%" outerRadius="86%" paddingAngle={2} stroke="none" isAnimationActive={false}>
                        {trust.map((item) => <Cell key={item.trust} fill={trustColor[item.trust] || "var(--muted)"} />)}
                      </Pie>
                      <Tooltip content={<TrustTooltip />} />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="trust-center">
                    <b>{totalTrust}</b>
                    <span><FormattedMessage id="analytics.legend.experience" /></span>
                  </div>
                </div>
                <div className="trust-list">
                  {trust.map((item) => (
                    <div key={item.trust}>
                      <span className="trust-dot" style={{ background: trustColor[item.trust] || "var(--muted)" }} />
                      {trustLabel(intl, item.trust)}
                      <b>{item.count}</b>
                    </div>
                  ))}
                </div>
              </div>
            </ChartCard>

            <ChartCard
              wide
              title={<FormattedMessage id="analytics.chart.search" />}
              hint={<FormattedMessage id="analytics.chart.searchHint" />}
            >
              <div className="search-stack">
                <div className="search-panel">
                  <div className="search-panel-label">
                    <i className="bar-swatch" style={{ background: "var(--button)" }} />
                    <FormattedMessage id="analytics.legend.searches" />
                  </div>
                  <div className="search-panel-chart volume">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={searchSeries}
                        syncId="search-quality"
                        margin={{ top: 4, right: 4, bottom: 0, left: 0 }}
                        onMouseMove={() => setHoverPanel("volume")}
                        onMouseLeave={() => setHoverPanel(null)}
                      >
                        <CartesianGrid stroke="var(--line)" strokeDasharray="3 3" vertical={false} />
                        <XAxis dataKey="label" hide />
                        <YAxis allowDecimals={false} tick={{ fill: "var(--muted)", fontSize: 11 }} tickLine={false} axisLine={false} width={44} />
                        <Tooltip
                          content={hoverPanel === "volume" ? <SearchTooltip /> : () => null}
                          cursor={hoverPanel === "volume" ? { fill: "var(--surface-2)" } : false}
                        />
                        <Bar
                          dataKey="total"
                          name={intl.formatMessage({ id: "analytics.legend.searches" })}
                          fill="var(--button)"
                          fillOpacity={0.9}
                          maxBarSize={18}
                          radius={[3, 3, 0, 0]}
                          isAnimationActive={false}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="search-panel">
                  <div className="search-panel-label">
                    <i className="line-swatch" style={{ background: "var(--ok)" }} />
                    <FormattedMessage id="analytics.chart.hitRate" />
                    <span className="search-panel-note">
                      <i className="hollow-swatch" />
                      <FormattedMessage id="analytics.search.noDataShort" />
                    </span>
                  </div>
                  <div className="search-panel-chart rate">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart
                        data={searchSeries}
                        syncId="search-quality"
                        margin={{ top: 4, right: 4, bottom: 0, left: 0 }}
                        onMouseMove={() => setHoverPanel("rate")}
                        onMouseLeave={() => setHoverPanel(null)}
                      >
                        <CartesianGrid stroke="var(--line)" strokeDasharray="3 3" vertical={false} />
                        <XAxis dataKey="label" interval="preserveStartEnd" tick={{ fill: "var(--muted)", fontSize: 11 }} tickLine={false} axisLine={false} minTickGap={24} />
                        <YAxis
                          domain={[0, 1]}
                          tickFormatter={(v) => `${Math.round(Number(v) * 100)}%`}
                          tick={{ fill: "var(--muted)", fontSize: 11 }}
                          tickLine={false}
                          axisLine={false}
                          width={44}
                        />
                        <Tooltip
                          content={hoverPanel === "rate" ? <SearchTooltip /> : () => null}
                          cursor={hoverPanel === "rate" ? { stroke: "var(--line-strong)" } : false}
                        />
                        <Line
                          type="linear"
                          dataKey="rate"
                          name={intl.formatMessage({ id: "analytics.chart.hitRate" })}
                          stroke="var(--ok)"
                          strokeWidth={2}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          dot={<RateDot />}
                          activeDot={{ r: 4, fill: "var(--ok)", stroke: "var(--surface)", strokeWidth: 2 }}
                          isAnimationActive={false}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>
              {data.meta.legacy_search_rows > 0 ? (
                <p className="chart-footnote"><FormattedMessage id="analytics.legacy" values={{ count: data.meta.legacy_search_rows }} /></p>
              ) : null}
            </ChartCard>

            <ChartCard
              title={<FormattedMessage id="analytics.chart.review" />}
              hint={<FormattedMessage id="analytics.chart.reviewHint" values={{ pending: data.summary.pending_review }} />}
            >
              <div className="chart-legend">
                <span><i style={{ background: "var(--ok)" }} /><FormattedMessage id="analytics.legend.approved" /></span>
                <span><i style={{ background: "var(--bad)" }} /><FormattedMessage id="analytics.legend.rejected" /></span>
              </div>
              <div className="chart-body compact">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={reviewSeries} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                    <CartesianGrid stroke="var(--line)" strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="label" interval="preserveStartEnd" tick={{ fill: "var(--muted)", fontSize: 11 }} tickLine={false} axisLine={false} minTickGap={20} />
                    <YAxis allowDecimals={false} tick={{ fill: "var(--muted)", fontSize: 11 }} tickLine={false} axisLine={false} width={44} />
                    <Tooltip content={<ChartTooltip />} cursor={{ fill: "var(--surface-2)" }} />
                    <Bar dataKey="approved" name={intl.formatMessage({ id: "analytics.legend.approved" })} fill="var(--ok)" radius={[3, 3, 0, 0]}  isAnimationActive={false} />
                    <Bar dataKey="rejected" name={intl.formatMessage({ id: "analytics.legend.rejected" })} fill="var(--bad)" radius={[3, 3, 0, 0]}  isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </ChartCard>

            <ChartCard
              title={<FormattedMessage id="analytics.chart.gaps" />}
              hint={<FormattedMessage id="analytics.chart.gapsHint" />}
            >
              <div className="chart-legend">
                <span><i style={{ background: "var(--conflict)" }} /><FormattedMessage id="analytics.legend.new" /></span>
                <span><i style={{ background: "var(--ok)" }} /><FormattedMessage id="analytics.legend.resolved" /></span>
                <span><i style={{ background: "var(--muted)" }} /><FormattedMessage id="analytics.legend.ignored" /></span>
              </div>
              <div className="chart-body compact">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={gapSeries} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                    <CartesianGrid stroke="var(--line)" strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="label" interval="preserveStartEnd" tick={{ fill: "var(--muted)", fontSize: 11 }} tickLine={false} axisLine={false} minTickGap={20} />
                    <YAxis allowDecimals={false} tick={{ fill: "var(--muted)", fontSize: 11 }} tickLine={false} axisLine={false} width={44} />
                    <Tooltip content={<ChartTooltip />} cursor={{ fill: "var(--surface-2)" }} />
                    <Bar dataKey="new" name={intl.formatMessage({ id: "analytics.legend.new" })} fill="var(--conflict)" radius={[3, 3, 0, 0]}  isAnimationActive={false} />
                    <Bar dataKey="resolved" name={intl.formatMessage({ id: "analytics.legend.resolved" })} fill="var(--ok)" radius={[3, 3, 0, 0]}  isAnimationActive={false} />
                    <Bar dataKey="ignored" name={intl.formatMessage({ id: "analytics.legend.ignored" })} fill="var(--muted)" radius={[3, 3, 0, 0]}  isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </ChartCard>

            <ChartCard
              wide
              title={<FormattedMessage id="analytics.chart.tags" />}
              hint={<FormattedMessage id="analytics.chart.tagsHint" />}
            >
              {tags.length ? (
                <div className="chart-body tags-chart" style={{ height: Math.max(190, tags.length * 28) }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={tags} layout="vertical" margin={{ top: 4, right: 20, bottom: 0, left: 12 }}>
                      <CartesianGrid stroke="var(--line)" strokeDasharray="3 3" horizontal={false} />
                      <XAxis type="number" allowDecimals={false} tick={{ fill: "var(--muted)", fontSize: 11 }} tickLine={false} axisLine={false} />
                      <YAxis type="category" dataKey="tag" width={132} tick={{ fill: "var(--muted)", fontSize: 11 }} tickLine={false} axisLine={false} tickFormatter={(v) => `#${v.length > 13 ? `${v.slice(0, 12)}…` : v}`} />
                      <Tooltip content={<ChartTooltip />} cursor={{ fill: "var(--surface-2)" }} />
                      <Bar dataKey="count" name={intl.formatMessage({ id: "analytics.legend.entries" })} fill="var(--button)" radius={[0, 3, 3, 0]}  isAnimationActive={false} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <div className="analytics-empty"><FormattedMessage id="analytics.empty.tags" /></div>
              )}
            </ChartCard>
          </div>

          <details className="analytics-data">
            <summary><FormattedMessage id="analytics.table" /></summary>
            <div className="analytics-table-wrap">
              <table>
                <thead>
                  <tr>
                    <th><FormattedMessage id="analytics.table.date" /></th>
                    <th><FormattedMessage id="analytics.legend.memory" /></th>
                    <th><FormattedMessage id="analytics.legend.experience" /></th>
                    <th><FormattedMessage id="analytics.legend.source" /></th>
                    <th><FormattedMessage id="analytics.legend.searches" /></th>
                    <th><FormattedMessage id="analytics.chart.hitRate" /></th>
                    <th><FormattedMessage id="analytics.legend.approved" /></th>
                    <th><FormattedMessage id="analytics.legend.rejected" /></th>
                    <th><FormattedMessage id="analytics.legend.new" /></th>
                    <th><FormattedMessage id="analytics.legend.resolved" /></th>
                    <th><FormattedMessage id="analytics.legend.ignored" /></th>
                  </tr>
                </thead>
                <tbody>
                  {series?.buckets.map((label, i) => (
                    <tr key={label}>
                      <td>{label}</td>
                      <td>{series.created.memory[i]}</td>
                      <td>{series.created.experience[i]}</td>
                      <td>{series.created.source[i]}</td>
                      <td>{series.search.total[i]}</td>
                      <td title={series.search.total[i] - (series.search.uncounted[i] || 0) > 0 ? undefined : intl.formatMessage({ id: "analytics.search.noDataNote" })}>
                        {series.search.total[i] - (series.search.uncounted[i] || 0) > 0
                          ? `${Math.round(((series.search.hit[i] || 0) / (series.search.total[i] - (series.search.uncounted[i] || 0))) * 100)}%`
                          : "0%"}
                      </td>
                      <td>{series.review.approved[i]}</td>
                      <td>{series.review.rejected[i]}</td>
                      <td>{series.gaps.new[i]}</td>
                      <td>{series.gaps.resolved[i]}</td>
                      <td>{series.gaps.ignored[i]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>

          <p className="analytics-foot">
            {updatedAt ? intl.formatMessage({ id: "analytics.updated" }, { time: updatedAt.toLocaleTimeString(intl.locale, { hour: "2-digit", minute: "2-digit" }) }) : null}
            {data.meta.truncated ? ` · ${intl.formatMessage({ id: "analytics.truncated" })}` : null}
          </p>
        </>
      ) : null}
    </>
  );
}
