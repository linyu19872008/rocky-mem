import { useEffect, useRef, useState } from "react";
import { Icon } from "./Icon";

export function CopyButton({
  value,
  label,
  copiedLabel,
  showStatus = false,
  className = "",
}: {
  value: string;
  label: string;
  copiedLabel: string;
  showStatus?: boolean;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | null>(null);

  useEffect(() => () => {
    if (timer.current != null) window.clearTimeout(timer.current);
  }, []);

  async function copy() {
    if (!value || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      if (timer.current != null) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  }

  return (
    <span className={`copy-control ${className}`.trim()}>
      <button
        type="button"
        className="icon-btn copy-btn"
        title={label}
        aria-label={label}
        onClick={() => void copy()}
        data-copied={copied ? "true" : undefined}
      >
        <Icon name={copied ? "check" : "copy"} size={14} />
      </button>
      {showStatus ? (
        <span className="copy-status" role="status" aria-live="polite">
          {copied ? copiedLabel : ""}
        </span>
      ) : null}
    </span>
  );
}
