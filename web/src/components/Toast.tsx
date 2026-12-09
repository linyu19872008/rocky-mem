import { useEffect } from "react";

export function Toast({
  message,
  onDone,
  actionLabel,
  onAction,
  duration = 2200,
}: {
  message: string;
  onDone: () => void;
  actionLabel?: string;
  onAction?: () => void;
  duration?: number;
}) {
  useEffect(() => {
    const t = setTimeout(onDone, duration);
    return () => clearTimeout(t);
  }, [onDone, message, duration]);
  if (!message) return null;
  return (
    <div className="toast" role="status">
      <span>{message}</span>
      {actionLabel && onAction ? (
        <button
          type="button"
          className="toast-action"
          onClick={() => {
            onAction();
            onDone();
          }}
        >
          {actionLabel}
        </button>
      ) : null}
    </div>
  );
}
