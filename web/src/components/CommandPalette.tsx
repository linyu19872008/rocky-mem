import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { FormattedMessage, useIntl } from "react-intl";
import { api } from "../lib/api";
import { Icon } from "./Icon";

type Hit = { uid: string; kind: string; title: string; trust?: string; preview?: string };
type PackResult = { hits?: Hit[]; uids?: string[] };

const QUICK = [
  { to: "/analytics", key: "nav.analytics", icon: "chart" as const },
  { to: "/", key: "nav.library", icon: "book" as const },
  { to: "/inbox", key: "nav.inbox", icon: "inbox" as const },
  { to: "/audit", key: "nav.audit", icon: "activity" as const },
  { to: "/settings", key: "nav.settings", icon: "settings" as const },
];

export function CommandPalette({ onClose }: { onClose: () => void }) {
  const intl = useIntl();
  const nav = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [busy, setBusy] = useState(false);
  const [active, setActive] = useState(0);

  useEffect(() => {
    inputRef.current?.focus();
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    setActive(0);
    const query = q.trim();
    if (!query) {
      setHits([]);
      setBusy(false);
      return;
    }
    let alive = true;
    setBusy(true);
    const timer = window.setTimeout(() => {
      api<PackResult>("/api/v1/search", { query, include_proposed: true, budget_tokens: 600 })
        .then((data) => {
          if (!alive) return;
          const cards = data.hits?.length
            ? data.hits
            : (data.uids || []).slice(0, 8).map((uid) => ({ uid, kind: "unknown", title: uid }));
          setHits(cards.slice(0, 8));
        })
        .catch(() => {
          if (alive) setHits([]);
        })
        .finally(() => {
          if (alive) setBusy(false);
        });
    }, 220);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [q]);

  function go(to: string) {
    nav(to);
    onClose();
  }

  return (
    <div className="palette-backdrop" onMouseDown={onClose}>
      <div className="palette" role="dialog" aria-modal="true" aria-label={intl.formatMessage({ id: "shell.palette" })} onMouseDown={(e) => e.stopPropagation()}>
        <div className="palette-input">
          <Icon name="search" size={16} />
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={intl.formatMessage({ id: "shell.palette" })}
            onKeyDown={(e) => {
              const total = q.trim() ? hits.length : QUICK.length;
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActive((i) => (total ? (i + 1) % total : 0));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActive((i) => (total ? (i - 1 + total) % total : 0));
              } else if (e.key === "Enter") {
                if (q.trim() && hits[active]) go(`/m/${encodeURIComponent(hits[active].uid)}`);
                if (!q.trim() && QUICK[active]) go(QUICK[active].to);
              }
            }}
          />
          <kbd>Esc</kbd>
        </div>

        <div className="palette-list">
          {!q.trim() ? (
            <>
              <div className="palette-section">
                <FormattedMessage id="shell.jump" />
              </div>
              {QUICK.map((item, i) => (
                <button
                  key={item.to}
                  type="button"
                  className={`palette-item ${active === i ? "active" : ""}`}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => go(item.to)}
                >
                  <Icon name={item.icon} size={15} />
                  <span>
                    <FormattedMessage id={item.key} />
                  </span>
                  <Icon name="chevronRight" size={13} className="palette-chev" />
                </button>
              ))}
            </>
          ) : busy && hits.length === 0 ? (
            <div className="palette-empty">
              <FormattedMessage id="common.loading" />
            </div>
          ) : hits.length === 0 ? (
            <div className="palette-empty">
              <FormattedMessage id="search.hits" values={{ count: 0 }} />
            </div>
          ) : (
            hits.map((hit, i) => (
              <button
                key={hit.uid}
                type="button"
                className={`palette-item ${active === i ? "active" : ""}`}
                onMouseEnter={() => setActive(i)}
                onClick={() => go(`/m/${encodeURIComponent(hit.uid)}`)}
              >
                <Icon name={hit.kind === "source" ? "database" : hit.kind === "memory" ? "book" : "file"} size={15} />
                <span className="palette-title">{hit.title || hit.uid}</span>
                <span className="palette-uid mono">{hit.uid}</span>
                <Icon name="chevronRight" size={13} className="palette-chev" />
              </button>
            ))
          )}
        </div>

        <div className="palette-foot">
          <span>
            <kbd>↑</kbd>
            <kbd>↓</kbd>
            <FormattedMessage id="shell.move" />
          </span>
          <span>
            <kbd>↵</kbd>
            <FormattedMessage id="shell.open" />
          </span>
          <span>
            <kbd>esc</kbd>
            <FormattedMessage id="common.close" />
          </span>
        </div>
      </div>
    </div>
  );
}
