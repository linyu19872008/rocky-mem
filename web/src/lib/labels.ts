import type { IntlShape } from "react-intl";

/**
 * Display-only labels for backend enums. The stored value and the value sent
 * back to the API stay English; only the human-facing text is translated.
 */
const groups = {
  expType: {
    howto: "label.expType.howto",
    pitfall: "label.expType.pitfall",
    decision: "label.expType.decision",
    postmortem: "label.expType.postmortem",
  },
  memType: {
    pref: "label.memType.pref",
    fact: "label.memType.fact",
    constraint: "label.memType.constraint",
    glossary: "label.memType.glossary",
  },
  outcome: {
    success: "label.outcome.success",
    failed: "label.outcome.failed",
    unknown: "label.outcome.unknown",
  },
  scope: {
    global: "label.scope.global",
    project: "label.scope.project",
    session: "label.scope.session",
    team: "label.scope.team",
  },
  kind: {
    memory: "library.kind.memory",
    experience: "library.kind.experience",
    source: "library.kind.source",
    chunk: "label.kind.chunk",
    unknown: "label.kind.unknown",
  },
  relation: {
    contradicts: "label.relation.contradicts",
    complements: "label.relation.complements",
    merged_from: "label.relation.mergedFrom",
    derived_from: "label.relation.derivedFrom",
    relates: "label.relation.relates",
  },
  evidenceRole: {
    support: "label.evidenceRole.support",
    refute: "label.evidenceRole.refute",
    context: "label.evidenceRole.context",
  },
  channel: {
    agent: "label.channel.agent",
    git: "label.channel.git",
    file: "label.channel.file",
    web: "label.channel.web",
    transcript: "label.channel.transcript",
    manual: "label.channel.manual",
  },
  activityAction: {
    read: "label.activityAction.read",
    write: "label.activityAction.write",
    update: "label.activityAction.update",
    verify: "label.activityAction.verify",
    reject: "label.activityAction.reject",
    resolve: "label.activityAction.resolve",
    backup: "label.activityAction.backup",
    purge: "label.activityAction.purge",
    export: "label.activityAction.export",
    archive: "label.activityAction.archive",
  },
  status: {
    created: "label.status.created",
    updated: "label.status.updated",
    unchanged: "label.status.unchanged",
    published: "label.status.published",
    provisional: "label.status.provisional",
    pending_review: "label.status.pendingReview",
    rejected: "label.status.rejected",
    active: "entry.trust.active",
    proposed: "entry.trust.proposed",
    contested: "entry.trust.contested",
    stale: "entry.trust.stale",
    archived: "entry.trust.archived",
    falsified: "entry.trust.falsified",
  },
  feedback: {
    helpful: "label.feedback.helpful",
    wrong: "label.feedback.wrong",
    stale: "label.feedback.stale",
  },
  review: {
    approve: "review.action.approve",
    reject: "review.action.reject",
    adopt: "label.review.adopt",
    split: "label.review.split",
    reject_both: "label.review.rejectBoth",
    defer: "label.review.defer",
    reopen: "label.review.reopen",
  },
} as const;

export type LabelGroup = keyof typeof groups;

export function label(intl: IntlShape, group: LabelGroup, raw?: string | null): string {
  const value = (raw || "").trim();
  if (!value) return "—";
  const table = groups[group] as Record<string, string>;
  const id = table[value.toLowerCase()];
  if (!id) return value;
  return intl.formatMessage({ id, defaultMessage: value });
}

/** Try several groups, then fall back to the raw value. */
export function labelAny(intl: IntlShape, candidates: LabelGroup[], raw?: string | null): string {
  const value = (raw || "").trim();
  if (!value) return "—";
  for (const group of candidates) {
    const table = groups[group] as Record<string, string>;
    if (table[value.toLowerCase()]) return label(intl, group, value);
  }
  return value;
}

export type DetailSource = {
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

/** Localize the detail column without hiding the technical raw value. */
export function packSuffix(
  intl: IntlShape,
  item: DetailSource,
  matched: number,
  returned: number,
): string {
  const standing = item.detail_standing ?? 0;
  const omitted = item.detail_omitted ?? 0;
  if (returned > matched) {
    return standing > 0
      ? intl.formatMessage({ id: "activity.detail.packStanding" }, { count: standing })
      : intl.formatMessage({ id: "activity.detail.packContext" });
  }
  if (returned < matched) {
    if (omitted > 0) {
      return intl.formatMessage({ id: "activity.detail.packTruncated" }, { count: omitted });
    }
    if (item.detail_truncated) {
      return intl.formatMessage({ id: "activity.detail.packBudget" });
    }
  }
  return "";
}

export function activityDetail(
  intl: IntlShape,
  input: DetailSource | string | null | undefined,
): string {
  const item: DetailSource = typeof input === "string" ? { detail: input } : (input ?? {});
  const value = (item.detail || "").trim();
  const kind = (item.detail_kind || "").trim();
  const query = (item.detail_query || "").trim();
  const matched = item.detail_matched;
  const returned = item.detail_returned;

  // Server-derived read-event fields: one event per call, with counts.
  if (kind === "search") {
    if (typeof matched === "number") {
      if (matched === 0) {
        if (typeof returned === "number" && returned > 0) {
          return intl.formatMessage(
            { id: "activity.detail.missPacked" },
            { query, returned, suffix: packSuffix(intl, item, matched, returned) },
          );
        }
        return intl.formatMessage({ id: "activity.detail.miss" }, { query });
      }
      if (typeof returned === "number") {
        return intl.formatMessage(
          { id: "activity.detail.searchHitsReturned" },
          {
            query,
            matched,
            returned,
            suffix: packSuffix(intl, item, matched, returned),
          },
        );
      }
      return intl.formatMessage({ id: "activity.detail.searchHits" }, { query, matched });
    }
    return intl.formatMessage({ id: "activity.detail.searchLegacy" }, { query });
  }
  if (kind === "context") {
    if (typeof returned === "number") {
      return intl.formatMessage({ id: "activity.detail.contextHits" }, { returned });
    }
    return intl.formatMessage({ id: "activity.detail.context" });
  }
  if (kind === "get") {
    return intl.formatMessage({ id: "activity.detail.get" });
  }
  if (kind === "gap") {
    const action = (item.detail_action || "").trim();
    const id =
      action === "ignore"
        ? "activity.detail.gapIgnored"
        : action === "reopen"
          ? "activity.detail.gapReopened"
          : "activity.detail.gapResolved";
    return intl.formatMessage({ id }, { query });
  }

  if (!value) return "—";
  if (value.startsWith("json:")) {
    try {
      const o = JSON.parse(value.slice("json:".length)) as Record<string, unknown>;
      if (o.kind === "ingest") {
        return intl.formatMessage(
          { id: "activity.detail.ingest" },
          { filename: String(o.filename || "—"), chunks: Number(o.chunks || 0) },
        );
      }
      if (o.kind === "archive") {
        return intl.formatMessage(
          { id: "activity.detail.archive" },
          { reason: String(o.reason || "—") },
        );
      }
      if (o.kind === "resolve") {
        return intl.formatMessage(
          { id: "activity.detail.resolve" },
          { action: label(intl, "review", String(o.action || "")) },
        );
      }
      return value;
    } catch {
      return value;
    }
  }
  if (value.startsWith("mem_search:")) {
    return intl.formatMessage(
      { id: "activity.detail.searchLegacy" },
      { query: value.slice("mem_search:".length) },
    );
  }
  if (value.startsWith("search_miss:")) {
    return intl.formatMessage(
      { id: "activity.detail.miss" },
      { query: value.slice("search_miss:".length) },
    );
  }
  if (value.startsWith("feedback:")) {
    return intl.formatMessage(
      { id: "activity.detail.feedback" },
      { outcome: label(intl, "feedback", value.slice("feedback:".length)) },
    );
  }
  if (value.startsWith("conflict:")) {
    const parts = value.split(":");
    const action = parts[1] || "";
    const note = parts.slice(3).join(":").trim();
    const head = intl.formatMessage({ id: "activity.detail.resolve" }, { action: label(intl, "review", action) });
    return note ? `${head} · ${note}` : head;
  }
  if (value.startsWith("review:")) {
    const parts = value.split(":");
    const action = parts[1] || "";
    const reason = parts.slice(2).join(":").trim();
    if (reason) {
      return intl.formatMessage(
        { id: "activity.detail.reviewReason" },
        { action: label(intl, "review", action), reason },
      );
    }
    return intl.formatMessage(
      { id: "activity.detail.review" },
      { action: label(intl, "review", action) },
    );
  }
  if (value === "mem_context") return intl.formatMessage({ id: "activity.detail.context" });
  if (value === "mem_get") return intl.formatMessage({ id: "activity.detail.get" });
  if (value === "published" || value === "provisional" || value === "pending_review") {
    return label(intl, "status", value);
  }
  // Unknown prefixes keep the raw payload; collapsing it to "other" is how
  // audit detail used to disappear.
  return value;
}
