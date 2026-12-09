import { useEffect, useRef, useState } from "react";
import { useIntl } from "react-intl";
import { Icon } from "./Icon";

/**
 * Shared refresh control.
 *
 * busy      = any load in flight; the button is blocked while true.
 * spinning  = the user pressed refresh; only this drives the spinner, so a
 *             first paint or filter change does not rotate the icon.
 * disabled  = caller-specific block (e.g. an inbox write is pending).
 *
 * aria-disabled (not native disabled) keeps the button focusable, so a
 * keyboard user does not lose their place after the request finishes.
 */
export function RefreshButton({
  busy,
  spinning = false,
  disabled = false,
  onClick,
  label,
}: {
  busy: boolean;
  spinning?: boolean;
  disabled?: boolean;
  onClick: () => void | Promise<void>;
  label?: string;
}) {
  const intl = useIntl();
  const [visible, setVisible] = useState(spinning);
  const startedAt = useRef(0);
  const lockRef = useRef(false);

  useEffect(() => {
    if (spinning) {
      startedAt.current = performance.now();
      setVisible(true);
      return;
    }
    if (!visible) return;
    const wait = Math.max(0, 300 - (performance.now() - startedAt.current));
    const timer = window.setTimeout(() => setVisible(false), wait);
    return () => window.clearTimeout(timer);
  }, [spinning, visible]);

  const blocked = disabled || busy || spinning || visible;

  function handleClick() {
    if (blocked || lockRef.current) return;
    lockRef.current = true;
    const result = onClick();
    if (result && typeof (result as Promise<void>).then === "function") {
      void (result as Promise<void>).finally(() => {
        lockRef.current = false;
      });
    } else {
      window.setTimeout(() => {
        lockRef.current = false;
      }, 300);
    }
  }

  const loading = visible || busy;
  const title = loading
    ? intl.formatMessage({ id: "common.refreshing" })
    : label || intl.formatMessage({ id: "common.refresh" });

  return (
    <button
      type="button"
      className={`icon-btn ${visible ? "is-spinning" : ""} ${blocked ? "is-disabled" : ""}`.trim()}
      title={title}
      aria-label={title}
      aria-busy={loading}
      aria-disabled={blocked}
      onClick={handleClick}
    >
      <Icon name="refresh" size={15} />
    </button>
  );
}
