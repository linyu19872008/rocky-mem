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
    source: "label.kind.source",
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
    verify: "label.activityAction.verify",
    reject: "label.activityAction.reject",
    resolve: "label.activityAction.resolve",
    backup: "label.activityAction.backup",
    purge: "label.activityAction.purge",
    export: "label.activityAction.export",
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

/** Localize the detail column without hiding the technical raw value. */
export function activityDetail(intl: IntlShape, raw?: string | null): string {
  const value = (raw || "").trim();
  if (!value) return "—";
  if (value.startsWith("mem_search:")) {
    return intl.formatMessage(
      { id: "activity.detail.search" },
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
  if (value.startsWith("review:")) {
    const action = value.slice("review:".length).split(":")[0];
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
  return intl.formatMessage({ id: "activity.detail.other" }); // raw value stays in technical details
}
