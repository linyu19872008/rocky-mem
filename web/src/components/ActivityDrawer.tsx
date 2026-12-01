import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { FormattedMessage, useIntl } from "react-intl";
import { activityDetail } from "../lib/labels";
import {
  actorLabel,
  detailSearchHref,
  targetHref,
  targetLabel,
  type ActivityItem,
} from "../lib/activity";
import { Button } from "./Button";

export function ActivityDrawer({ item, onClose }: { item: ActivityItem; onClose: () => void }) {
  const intl = useIntl();
  const closeRef = useRef<HTMLButtonElement>(null);
  const [copied, setCopied] = useState(false);
  const href = targetHref(item);
  const searchHref = detailSearchHref(item);
  const raw = JSON.stringify(item, null, 2);

  useEffect(() => {
    closeRef.current?.focus();
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function copyRaw() {
    try {
      await navigator.clipboard.writeText(raw);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard may be unavailable; the raw payload remains selectable.
    }
  }

  return (
    <div className="activity-drawer-backdrop" onMouseDown={onClose}>
      <aside
        className="activity-drawer"
        role="dialog"
        aria-modal="true"
        aria-label={intl.formatMessage({ id: "activity.detailTitle" })}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <header className="activity-drawer-head">
          <div>
            <p className="meta">{intl.formatMessage({ id: "activity.detailTitle" })}</p>
            <h2>{intl.formatMessage({ id: "activity.detailEvent" }, { id: item.id })}</h2>
          </div>
          <button ref={closeRef} type="button" className="btn ghost" onClick={onClose}>
            <FormattedMessage id="activity.close" />
          </button>
        </header>

        <dl className="activity-detail-grid">
          <div>
            <dt>
              <FormattedMessage id="activity.col.time" />
            </dt>
            <dd>{new Date(item.ts * 1000).toLocaleString(intl.locale)}</dd>
          </div>
          <div>
            <dt>
              <FormattedMessage id="activity.col.agent" />
            </dt>
            <dd title={item.agent || undefined}>{actorLabel(intl, item.agent)}</dd>
          </div>
          <div>
            <dt>
              <FormattedMessage id="activity.session" />
            </dt>
            <dd className="mono">{item.session_id || "—"}</dd>
          </div>
          <div>
            <dt>
              <FormattedMessage id="activity.col.action" />
            </dt>
            <dd>
              <span className={`activity-action ${item.action}`}>
                {intl.formatMessage({ id: `label.activityAction.${item.action}`, defaultMessage: item.action })}
              </span>
            </dd>
          </div>
          <div>
            <dt>
              <FormattedMessage id="activity.col.target" />
            </dt>
            <dd>
              {href ? (
                <Link to={href} className="mono">
                  {targetLabel(intl, item)}
                </Link>
              ) : (
                <span className="mono">{targetLabel(intl, item)}</span>
              )}
            </dd>
          </div>
          <div>
            <dt>
              <FormattedMessage id="activity.summary" />
            </dt>
            <dd>{activityDetail(intl, item.detail)}</dd>
          </div>
        </dl>

        <div className="activity-drawer-links">
          {href ? (
            <Link to={href}>
              <FormattedMessage id="activity.openTarget" />
            </Link>
          ) : null}
          {searchHref ? (
            <Link to={searchHref}>
              <FormattedMessage id="activity.openSearch" />
            </Link>
          ) : null}
          <Button className="ghost sm" onClick={() => void copyRaw()}>
            {copied ? intl.formatMessage({ id: "activity.copied" }) : intl.formatMessage({ id: "activity.copyRaw" })}
          </Button>
        </div>

        <details className="activity-raw" open>
          <summary>{intl.formatMessage({ id: "activity.raw" })}</summary>
          <pre>{raw}</pre>
        </details>
      </aside>
    </div>
  );
}
