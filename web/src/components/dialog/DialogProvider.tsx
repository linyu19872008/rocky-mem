import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { FormattedMessage, useIntl } from "react-intl";
import { Button } from "../Button";

const FOCUSABLE =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

export type DialogTone = "default" | "danger";

export type ConfirmOptions = {
  title: ReactNode;
  body?: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: DialogTone;
};

export type ReasonOptions = {
  title: ReactNode;
  body?: ReactNode;
  label: string;
  placeholder?: string;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: DialogTone;
  required?: boolean;
  maxLength?: number;
  defaultValue?: string;
};

type DialogRequest =
  | { kind: "confirm"; options: ConfirmOptions }
  | { kind: "reason"; options: ReasonOptions };

type Resolver = (value: boolean | string | null) => void;

type DialogApi = {
  confirm: (options: ConfirmOptions) => Promise<boolean>;
  promptReason: (options: ReasonOptions) => Promise<string | null>;
};

const DialogContext = createContext<DialogApi | null>(null);

export function useDialog(): DialogApi {
  const api = useContext(DialogContext);
  if (!api) throw new Error("useDialog must be used inside DialogProvider");
  return api;
}

function DialogFrame({
  title,
  body,
  tone = "default",
  onCancel,
  children,
}: {
  title: ReactNode;
  body?: ReactNode;
  tone?: DialogTone;
  onCancel: () => void;
  children: ReactNode;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef(onCancel);
  cancelRef.current = onCancel;
  const titleId = useId();
  const bodyId = useId();

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const panel = panelRef.current;
    const bodyEl = document.body;
    const previousOverflow = bodyEl.style.overflow;
    const previousPadding = bodyEl.style.paddingRight;
    const scrollbar = window.innerWidth - document.documentElement.clientWidth;
    bodyEl.style.overflow = "hidden";
    if (scrollbar > 0) bodyEl.style.paddingRight = `${scrollbar}px`;

    const autofocus = panel?.querySelector<HTMLElement>("[data-autofocus]");
    const first = panel?.querySelector<HTMLElement>(FOCUSABLE);
    const focusFrame = window.requestAnimationFrame(() => (autofocus || first || panel)?.focus());

    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        cancelRef.current();
        return;
      }
      if (event.key !== "Tab" || !panel) return;
      const nodes = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
        (node) => node.offsetParent !== null,
      );
      if (nodes.length === 0) {
        event.preventDefault();
        panel.focus();
        return;
      }
      const firstNode = nodes[0];
      const lastNode = nodes[nodes.length - 1];
      if (event.shiftKey && (document.activeElement === firstNode || document.activeElement === panel)) {
        event.preventDefault();
        lastNode.focus();
      } else if (!event.shiftKey && document.activeElement === lastNode) {
        event.preventDefault();
        firstNode.focus();
      }
    }

    // Capture phase keeps Escape from also closing the drawer/sheet underneath.
    document.addEventListener("keydown", onKey, true);
    return () => {
      window.cancelAnimationFrame(focusFrame);
      document.removeEventListener("keydown", onKey, true);
      bodyEl.style.overflow = previousOverflow;
      bodyEl.style.paddingRight = previousPadding;
      previous?.focus?.();
    };
  }, []);

  return createPortal(
    <div
      className="dialog-layer"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) cancelRef.current();
      }}
    >
      <div
        ref={panelRef}
        className={`dialog ${tone === "danger" ? "dialog-danger" : ""}`.trim()}
        role={tone === "danger" ? "alertdialog" : "dialog"}
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={body ? bodyId : undefined}
        tabIndex={-1}
      >
        <div className="dialog-head">
          <span className="dialog-kicker">
            {tone === "danger" ? <FormattedMessage id="dialog.attention" /> : <FormattedMessage id="dialog.confirmKicker" />}
          </span>
          <h2 id={titleId}>{title}</h2>
          {body ? <p id={bodyId}>{body}</p> : null}
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

function ConfirmDialog({
  options,
  onCancel,
  onConfirm,
}: {
  options: ConfirmOptions;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const intl = useIntl();
  const danger = options.tone === "danger";
  return (
    <DialogFrame title={options.title} body={options.body} tone={options.tone} onCancel={onCancel}>
      <div className="dialog-actions">
        <Button onClick={onCancel}>
          {options.cancelLabel || intl.formatMessage({ id: "dialog.cancel" })}
        </Button>
        <Button
          variant={danger ? "bad" : "primary"}
          className={danger ? "dialog-danger-action" : ""}
          onClick={onConfirm}
        >
          {options.confirmLabel}
        </Button>
      </div>
    </DialogFrame>
  );
}

function ReasonDialog({
  options,
  onCancel,
  onConfirm,
}: {
  options: ReasonOptions;
  onCancel: () => void;
  onConfirm: (value: string) => void;
}) {
  const intl = useIntl();
  const [value, setValue] = useState(options.defaultValue || "");
  const [error, setError] = useState("");
  const fieldId = useId();
  const maxLength = options.maxLength ?? 500;
  const danger = options.tone === "danger";

  function submit(event: FormEvent) {
    event.preventDefault();
    const trimmed = value.trim();
    if (options.required && !trimmed) {
      setError(intl.formatMessage({ id: "dialog.reasonRequired" }));
      return;
    }
    onConfirm(trimmed);
  }

  return (
    <DialogFrame title={options.title} body={options.body} tone={options.tone} onCancel={onCancel}>
      <form className="dialog-form" onSubmit={submit}>
        <label className="dialog-label" htmlFor={fieldId}>
          {options.label}
        </label>
        <textarea
          id={fieldId}
          className="dialog-textarea"
          data-autofocus
          value={value}
          maxLength={maxLength}
          placeholder={options.placeholder}
          onChange={(event) => {
            setValue(event.target.value);
            if (error) setError("");
          }}
          rows={4}
        />
        <div className="dialog-meta">
          <span>{options.required ? <FormattedMessage id="dialog.required" /> : <FormattedMessage id="dialog.optional" />}</span>
          <span>{value.length}/{maxLength}</span>
        </div>
        {error ? <p className="dialog-error" role="alert">{error}</p> : null}
        <div className="dialog-actions">
          <Button onClick={onCancel}>
            {options.cancelLabel || intl.formatMessage({ id: "dialog.cancel" })}
          </Button>
          <Button
            type="submit"
            variant={danger ? "bad" : "primary"}
            className={danger ? "dialog-danger-action" : ""}
          >
            {options.confirmLabel}
          </Button>
        </div>
      </form>
    </DialogFrame>
  );
}

export function DialogProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<DialogRequest | null>(null);
  const resolver = useRef<Resolver | null>(null);

  const settle = useCallback((value: boolean | string | null) => {
    const resolve = resolver.current;
    resolver.current = null;
    setRequest(null);
    resolve?.(value);
  }, []);

  const open = useCallback((next: DialogRequest) => {
    const previous = resolver.current;
    if (previous) previous(next.kind === "confirm" ? false : null);
    return new Promise<boolean | string | null>((resolve) => {
      resolver.current = resolve;
      setRequest(next);
    });
  }, []);

  const confirm = useCallback(
    (options: ConfirmOptions) => open({ kind: "confirm", options }) as Promise<boolean>,
    [open],
  );
  const promptReason = useCallback(
    (options: ReasonOptions) => open({ kind: "reason", options }) as Promise<string | null>,
    [open],
  );

  const api = useMemo(() => ({ confirm, promptReason }), [confirm, promptReason]);

  return (
    <DialogContext.Provider value={api}>
      {children}
      {request?.kind === "confirm" ? (
        <ConfirmDialog
          options={request.options}
          onCancel={() => settle(false)}
          onConfirm={() => settle(true)}
        />
      ) : null}
      {request?.kind === "reason" ? (
        <ReasonDialog
          options={request.options}
          onCancel={() => settle(null)}
          onConfirm={(value) => settle(value)}
        />
      ) : null}
    </DialogContext.Provider>
  );
}
