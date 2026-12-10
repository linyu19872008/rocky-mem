import { useState } from "react";
import { Link } from "react-router-dom";
import { FormattedMessage, useIntl } from "react-intl";
import { activityDetail, label } from "../lib/labels";
import {
  actorFamily,
  actorFamilyLabel,
  detailSearchHref,
  surfaceLabel,
  targetHref,
  targetLabel,
  type ActivityItem,
} from "../lib/activity";
import { Button } from "./Button";
import { Drawer } from "./Drawer";
import { Icon } from "./Icon";

export function ActivityDrawer({
  item,
  onClose,
  onOpenEntry,
}: {
  item: ActivityItem;
  onClose: () => void;
  onOpenEntry?: (uid: string) => void;
}) {
  const intl = useIntl();
  const [copied, setCopied] = useState(false);
  const href = targetHref(item);
  const searchHref = detailSearchHref(item);
  const uid = (item.target_uid || "").trim();
  const raw = JSON.stringify(item, null, 2);
  const family = actorFamily(item.agent);
  const protocol = item.tool
    ? `MCP · ${item.tool}`
    : family === "web"
      ? "Web UI"
      : family === "http"
        ? "HTTP API"
        : "—";

  async function copyRaw() {
    try {
      await navigator.clipboard.writeText(raw);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard may be unavailable; the raw payload remains selectable.
    }
  }

  const target = href ? (
    onOpenEntry && uid ? (
      <button type="button" className="link mono" onClick={() => onOpenEntry(uid)}>
        {targetLabel(intl, item)}
      </button>
    ) : (
      <Link to={href} className="mono">
        {targetLabel(intl, item)}
      </Link>
    )
  ) : (
    <span className="mono">{targetLabel(intl, item)}</span>
  );

  return (
    <Drawer label={intl.formatMessage({ id: "activity.detailTitle" })} onClose={onClose}>
      <div className="drawer-head">
        <div className="drawer-eyebrow">
          <FormattedMessage id="activity.detailTitle" />
        </div>
        <div className="drawer-title-row">
          <h2>
            <FormattedMessage id="activity.detailEvent" values={{ id: item.id }} />
          </h2>
          <span className="spacer" />
          <button type="button" className="icon-btn" onClick={onClose} aria-label={intl.formatMessage({ id: "common.close" })}>
            <Icon name="x" size={16} />
          </button>
        </div>
        <div className="drawer-sub">
          <span>{new Date(item.ts * 1000).toLocaleString(intl.locale)}</span>
          <span className="meta-sep">·</span>
          <span>{actorFamilyLabel(intl, family)}</span>
          <span className="meta-sep">·</span>
          <span>{label(intl, "activityAction", item.action)}</span>
        </div>
      </div>

      <div className="drawer-body">
        <dl className="kv">
          <dt>
            <FormattedMessage id="activity.source" />
          </dt>
          <dd>{actorFamilyLabel(intl, family)}</dd>
          <dt>
            <FormattedMessage id="activity.surface" />
          </dt>
          <dd>{surfaceLabel(intl, item.surface)}</dd>
          <dt>
            <FormattedMessage id="activity.clientVersion" />
          </dt>
          <dd className="mono">{item.client_version || "—"}</dd>
          <dt>
            <FormattedMessage id="activity.protocol" />
          </dt>
          <dd>{protocol}</dd>
          <dt>
            <FormattedMessage id="activity.rawAgent" />
          </dt>
          <dd className="mono">{item.agent || "—"}</dd>
          <dt>
            <FormattedMessage id="activity.session" />
          </dt>
          <dd className="mono">{item.session_id || "—"}</dd>
          <dt>
            <FormattedMessage id="activity.col.target" />
          </dt>
          <dd>{target}</dd>
          <dt>
            <FormattedMessage id="activity.summary" />
          </dt>
          <dd>{activityDetail(intl, item)}</dd>
        </dl>

        {item.detail_kind === "search" &&
        typeof item.detail_matched === "number" &&
        typeof item.detail_returned === "number" ? (
          <div className="pack-breakdown">
            <div className="pack-breakdown-title">
              <FormattedMessage id="activity.pack.title" />
            </div>
            <div className="pack-breakdown-grid">
              <div><span><FormattedMessage id="activity.pack.matched" /></span><b>{item.detail_matched}</b></div>
              <div><span><FormattedMessage id="activity.pack.standing" /></span><b>{item.detail_standing ?? "—"}</b></div>
              <div><span><FormattedMessage id="activity.pack.returned" /></span><b>{item.detail_returned}</b></div>
              <div><span><FormattedMessage id="activity.pack.omitted" /></span><b>{item.detail_omitted ?? "—"}</b></div>
            </div>
            <p className="pack-breakdown-note"><FormattedMessage id="activity.pack.note" /></p>
          </div>
        ) : null}

        <div className="row-actions" style={{ marginBlock: "16px 4px" }}>
          {href && onOpenEntry && uid ? (
            <Button size="sm" onClick={() => onOpenEntry(uid)}>
              <FormattedMessage id="activity.openTarget" />
            </Button>
          ) : null}
          {searchHref ? (
            <Link className="button-like" to={searchHref}>
              <FormattedMessage id="activity.openSearch" />
            </Link>
          ) : null}
          <Button className="ghost sm" onClick={() => void copyRaw()}>
            {copied ? intl.formatMessage({ id: "activity.copied" }) : intl.formatMessage({ id: "activity.copyRaw" })}
          </Button>
        </div>

        <details className="meta" style={{ marginBlockStart: "14px" }} open>
          <summary>{intl.formatMessage({ id: "activity.raw" })}</summary>
          <pre className="code" style={{ maxHeight: "24rem", overflow: "auto", marginBlockStart: "6px" }}>
            {raw}
          </pre>
        </details>
      </div>
    </Drawer>
  );
}
