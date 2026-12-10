import type { IntlShape } from "react-intl";

export type ActivityItem = {
  id: number;
  ts: number;
  agent?: string;
  surface?: string;
  client_version?: string;
  session_id?: string;
  tool?: string;
  action: string;
  target_type?: string;
  target_uid?: string;
  detail?: string;
  detail_kind?: string;
  detail_query?: string;
  detail_matched?: number | null;
  detail_returned?: number | null;
  detail_standing?: number | null;
  detail_omitted?: number | null;
  detail_truncated?: boolean | null;
  detail_action?: string;
  detail_note?: string;
};

const ACTOR_KEYS: Record<string, string> = {
  web: "activity.actor.web",
  http: "activity.actor.http",
  mcp: "activity.actor.mcp",
  dsh: "activity.actor.dsh",
  "dsh-mcp-client": "activity.actor.dsh",
  "cold-start": "activity.actor.coldStart",
  "rocky-mem-dsh": "activity.actor.dshPlugin",
  cursor: "activity.actor.cursor",
  "claude-code": "activity.actor.claudeCode",
  codex: "activity.actor.codex",
  windsurf: "activity.actor.windsurf",
  cli: "activity.actor.cli",
};

export type ActorFamily = "web" | "dsh" | "http" | "mcp" | "system" | "unknown" | string;

/** Group transport-specific agent IDs into user-facing client families. */
export function actorFamily(agent?: string | null): ActorFamily {
  const raw = (agent || "").trim();
  if (!raw || raw === "unknown") return "unknown";
  if (raw === "dsh" || raw === "dsh-mcp-client" || raw === "rocky-mem-dsh") return "dsh";
  if (raw === "cursor" || raw === "cursor-agent" || raw === "cursor-vscode") return "cursor";
  if (raw === "web") return "web";
  if (raw === "http") return "http";
  if (raw === "mcp") return "mcp";
  if (raw === "cold-start" || raw === "system") return "system";
  if (raw === "claude-code" || raw === "codex" || raw === "windsurf" || raw === "cli") return raw;
  return "other";
}

const FAMILY_KEYS: Record<string, string> = {
  web: "activity.actor.web",
  dsh: "activity.actor.dsh",
  http: "activity.actor.http",
  mcp: "activity.actor.mcp",
  system: "activity.actor.coldStart",
  unknown: "activity.actor.unknown",
  other: "activity.actor.other",
  cursor: "activity.actor.cursor",
  "claude-code": "activity.actor.claudeCode",
  codex: "activity.actor.codex",
  windsurf: "activity.actor.windsurf",
  cli: "activity.actor.cli",
};

export function actorFamilyLabel(intl: IntlShape, family?: string | null): string {
  const key = FAMILY_KEYS[family || "unknown"];
  if (key) return intl.formatMessage({ id: key });
  return intl.formatMessage({ id: family ? "activity.actor.other" : "activity.actor.unknown" });
}

export function actorLabel(intl: IntlShape, agent?: string | null): string {
  const raw = (agent || "").trim();
  if (!raw) return intl.formatMessage({ id: "activity.actor.unknown" });
  const key = ACTOR_KEYS[raw];
  return key ? intl.formatMessage({ id: key, defaultMessage: raw }) : raw;
}

export function targetHref(item: ActivityItem): string | null {
  const uid = (item.target_uid || "").trim();
  if (/^(m|e|s|c)_/.test(uid)) return `/m/${encodeURIComponent(uid)}`;
  return null;
}

export function detailSearchHref(item: ActivityItem): string | null {
  if (item.detail_kind === "search" && (item.detail_query || "").trim()) {
    return `/?q=${encodeURIComponent((item.detail_query || "").trim())}`;
  }
  const detail = (item.detail || "").trim();
  if (detail.startsWith("mem_search:") || detail.startsWith("search_miss:")) {
    const query = detail.slice(detail.indexOf(":") + 1);
    return `/?q=${encodeURIComponent(query)}`;
  }
  return null;
}

export function summaryHref(item: ActivityItem): string | null {
  const search = detailSearchHref(item);
  if (search) return search;
  if (item.detail === "mem_get") return targetHref(item);
  return null;
}

const TARGET_TYPE_KEYS: Record<string, string> = {
  memory: "library.kind.memory",
  experience: "library.kind.experience",
  source: "library.kind.source",
  chunk: "label.kind.chunk",
  pack: "activity.target.pack",
  store: "activity.target.store",
  meta: "activity.target.meta",
};

export const TARGET_TYPES = Object.keys(TARGET_TYPE_KEYS);

export function targetTypeLabelValue(intl: IntlShape, value?: string | null): string {
  const raw = (value || "").trim().toLowerCase();
  if (!raw) return "";
  const key = TARGET_TYPE_KEYS[raw];
  return key
    ? intl.formatMessage({ id: key })
    : intl.formatMessage({ id: "label.kind.unknown" });
}

export function targetTypeLabel(intl: IntlShape, item: ActivityItem): string {
  return targetTypeLabelValue(intl, item.target_type);
}

export function actorClass(agent?: string | null): string {
  return (agent || "unknown").toLowerCase().replace(/[^a-z0-9-]/g, "-");
}

export function targetLabel(intl: IntlShape, item: ActivityItem): string {
  if (item.target_uid) return item.target_uid;
  return targetTypeLabelValue(intl, item.target_type) || "—";
}

const SURFACE_KEYS: Record<string, string> = {
  stdio: "activity.surface.stdio",
  http: "activity.surface.http",
  web: "activity.surface.web",
  cli: "activity.surface.cli",
  system: "activity.surface.system",
  unknown: "activity.surface.unknown",
};

export function surfaceLabel(intl: IntlShape, surface?: string | null): string {
  const key = SURFACE_KEYS[(surface || "unknown").toLowerCase()];
  return key
    ? intl.formatMessage({ id: key })
    : intl.formatMessage({ id: "activity.surface.unknown" });
}

export function relativeTime(intl: IntlShape, ts: number): string {
  const diff = Math.round(ts - Date.now() / 1000);
  const fmt = new Intl.RelativeTimeFormat(intl.locale, { numeric: "auto" });
  if (Math.abs(diff) < 60) return fmt.format(diff, "second");
  if (Math.abs(diff) < 3600) return fmt.format(Math.round(diff / 60), "minute");
  if (Math.abs(diff) < 86400) return fmt.format(Math.round(diff / 3600), "hour");
  return fmt.format(Math.round(diff / 86400), "day");
}
