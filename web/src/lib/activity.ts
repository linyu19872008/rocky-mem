import type { IntlShape } from "react-intl";
import { label } from "./labels";

export type ActivityItem = {
  id: number;
  ts: number;
  agent?: string;
  session_id?: string;
  action: string;
  target_type?: string;
  target_uid?: string;
  detail?: string;
};

const ACTOR_KEYS: Record<string, string> = {
  web: "activity.actor.web",
  http: "activity.actor.http",
  mcp: "activity.actor.mcp",
  dsh: "activity.actor.dsh",
  "cold-start": "activity.actor.coldStart",
  "rocky-mem-dsh": "activity.actor.dshPlugin",
};

export function actorLabel(intl: IntlShape, agent?: string | null): string {
  const raw = (agent || "").trim();
  if (!raw) return intl.formatMessage({ id: "label.kind.unknown" });
  const key = ACTOR_KEYS[raw];
  return key ? intl.formatMessage({ id: key, defaultMessage: raw }) : raw;
}

export function targetHref(item: ActivityItem): string | null {
  const uid = (item.target_uid || "").trim();
  if (/^(m|e|s|c)_/.test(uid)) return `/m/${encodeURIComponent(uid)}`;
  return null;
}

export function detailSearchHref(item: ActivityItem): string | null {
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

export function targetTypeLabel(intl: IntlShape, item: ActivityItem): string {
  if (item.target_type === "pack") return intl.formatMessage({ id: "activity.target.pack" });
  if (item.target_type) return label(intl, "kind", item.target_type);
  return "";
}

export function actorClass(agent?: string | null): string {
  return (agent || "unknown").toLowerCase().replace(/[^a-z0-9-]/g, "-");
}

export function targetLabel(intl: IntlShape, item: ActivityItem): string {
  if (item.target_uid) return item.target_uid;
  if (item.target_type === "pack") return intl.formatMessage({ id: "activity.target.pack" });
  if (item.target_type) return label(intl, "kind", item.target_type);
  return "—";
}

export function relativeTime(intl: IntlShape, ts: number): string {
  const diff = Math.round(ts - Date.now() / 1000);
  const fmt = new Intl.RelativeTimeFormat(intl.locale, { numeric: "auto" });
  if (Math.abs(diff) < 60) return fmt.format(diff, "second");
  if (Math.abs(diff) < 3600) return fmt.format(Math.round(diff / 60), "minute");
  if (Math.abs(diff) < 86400) return fmt.format(Math.round(diff / 3600), "hour");
  return fmt.format(Math.round(diff / 86400), "day");
}
