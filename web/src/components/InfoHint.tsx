import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useIntl } from "react-intl";
import { Icon } from "./Icon";

let activeClose: (() => void) | null = null;

/**
 * A small ⓘnext to a title. Hover opens after a short delay; focus and click
 * open immediately, so keyboard and touch users get the same explanation as a
 * mouse user. The tooltip is rendered in a portal so table headers and scrolling
 * containers cannot clip it.
 */
export function InfoHint({
  label,
  children,
}: {
  label?: string;
  children: ReactNode;
}) {
  const intl = useIntl();
  const id = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const hoverTimer = useRef<number | null>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0, width: 340, above: false });

  const closeRef = useRef<() => void>(() => setOpen(false));
  const close = () => {
    setOpen(false);
    if (activeClose === closeRef.current) activeClose = null;
  };
  closeRef.current = close;

  const show = () => {
    if (activeClose && activeClose !== closeRef.current) activeClose();
    activeClose = closeRef.current;
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    const update = () => {
      const trigger = triggerRef.current;
      if (!trigger) return;
      const rect = trigger.getBoundingClientRect();
      const width = Math.min(360, window.innerWidth - 32);
      const left = Math.min(
        Math.max(16, rect.left - 8),
        Math.max(16, window.innerWidth - width - 16),
      );
      const above = rect.bottom + 220 > window.innerHeight && rect.top > 220;
      setPos({
        top: above ? rect.top - 8 : rect.bottom + 8,
        left,
        width,
        above,
      });
    };
    update();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    const onPointer = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (target && triggerRef.current?.contains(target)) return;
      close();
    };
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onPointer);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onPointer);
    };
  }, [open]);

  useEffect(
    () => () => {
      if (hoverTimer.current) window.clearTimeout(hoverTimer.current);
      if (activeClose === closeRef.current) activeClose = null;
    },
    [],
  );

  function onEnter() {
    if (hoverTimer.current) window.clearTimeout(hoverTimer.current);
    hoverTimer.current = window.setTimeout(show, 120);
  }

  function onLeave() {
    if (hoverTimer.current) window.clearTimeout(hoverTimer.current);
    close();
  }

  const text = label || intl.formatMessage({ id: "common.moreInfo" });

  return (
    <span className="info-hint">
      <button
        ref={triggerRef}
        type="button"
        className="info-hint-trigger"
        aria-label={text}
        aria-describedby={open ? id : undefined}
        aria-expanded={open}
        onMouseEnter={onEnter}
        onMouseLeave={onLeave}
        onFocus={show}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) close();
        }}
        onClick={show}
      >
        <Icon name="info" size={14} />
      </button>
      {open
        ? createPortal(
            <div
              id={id}
              role="tooltip"
              className={`info-tooltip ${pos.above ? "above" : ""}`.trim()}
              style={{
                top: pos.top,
                left: pos.left,
                width: pos.width,
                transform: pos.above ? "translateY(-100%)" : undefined,
              }}
            >
              {children}
            </div>,
            document.body,
          )
        : null}
    </span>
  );
}
