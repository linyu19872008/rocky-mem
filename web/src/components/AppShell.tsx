import { useEffect, useState, type ReactNode } from "react";
import { NavLink, useLocation, useSearchParams } from "react-router-dom";
import { FormattedMessage, useIntl } from "react-intl";
import { apiGet } from "../lib/api";
import { useTheme } from "../lib/theme";
import { useLocale } from "../lib/i18n";
import type { ThemeMode } from "../lib/boot";
import type { LocaleId } from "../lib/boot";
import { Button } from "./Button";
import { Icon } from "./Icon";
import { ComposeSheet, type ComposeMode } from "./ComposeSheet";
import { CommandPalette } from "./CommandPalette";
import brandIcon from "../../../assets/brand/icon-512.png";

const MODES: ComposeMode[] = ["memory", "experience", "source"];

type Stats = { pending_review?: number };
type Doctor = { version?: string };

export function AppShell({ children }: { children: ReactNode }) {
  const intl = useIntl();
  const location = useLocation();
  const { pathname } = location;
  const background = (location.state as { background?: { pathname?: string } } | null)?.background;
  const activePath = background?.pathname ?? (pathname.startsWith("/m/") ? "/" : pathname);
  const [params, setParams] = useSearchParams();
  const [navOpen, setNavOpen] = useState(false);
  const [pending, setPending] = useState(0);
  const [version, setVersion] = useState("0.8.0");
  const [paletteOpen, setPaletteOpen] = useState(false);
  const { mode, setMode } = useTheme();
  const { locale, setLocale } = useLocale();

  const raw = params.get("compose");
  const compose = MODES.includes(raw as ComposeMode) ? (raw as ComposeMode) : null;

  useEffect(() => {
    let alive = true;
    Promise.all([apiGet<Stats>("/api/v1/stats"), apiGet<Doctor>("/api/v1/doctor")])
      .then(([stats, doctor]) => {
        if (!alive) return;
        setPending(stats.pending_review || 0);
        if (doctor.version) setVersion(doctor.version);
      })
      .catch(() => {
        /* badge/version are best-effort */
      });
    return () => {
      alive = false;
    };
  }, [pathname]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const typing = target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName);
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
        return;
      }
      if (e.key === "/" && !typing) {
        e.preventDefault();
        setPaletteOpen(true);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const closeNav = () => setNavOpen(false);

  function openCompose() {
    const next = new URLSearchParams(params);
    next.set("compose", "memory");
    setParams(next);
    setNavOpen(false);
  }

  function closeCompose() {
    const next = new URLSearchParams(params);
    next.delete("compose");
    setParams(next, { replace: true });
  }

  const themes: { value: ThemeMode; icon: "auto" | "sun" | "moon"; label: string }[] = [
    { value: "system", icon: "auto", label: intl.formatMessage({ id: "theme.system" }) },
    { value: "light", icon: "sun", label: intl.formatMessage({ id: "theme.light" }) },
    { value: "dark", icon: "moon", label: intl.formatMessage({ id: "theme.dark" }) },
  ];

  return (
    <>
      <a className="skip-link" href="#main">
        <FormattedMessage id="app.skipToContent" />
      </a>

      <div className={`app ${navOpen ? "nav-open" : ""}`}>
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true"><img src={brandIcon} alt="" /></span>
          <span className="brand-name">rocky-mem</span>
        </div>

        <nav className="nav" aria-label={intl.formatMessage({ id: "shell.nav" })}>
          <NavLink to="/" end className={() => `nav-item ${activePath === "/" ? "active" : ""}`} onClick={closeNav}>
            <Icon name="book" size={16} />
            <FormattedMessage id="nav.library" />
          </NavLink>
          <NavLink to="/inbox" className={() => `nav-item ${activePath === "/inbox" ? "active" : ""}`} onClick={closeNav}>
            <Icon name="inbox" size={16} />
            <FormattedMessage id="nav.inbox" />
            {pending > 0 ? <span className="nav-count">{pending}</span> : null}
          </NavLink>
          <NavLink to="/audit" className={() => `nav-item ${activePath === "/audit" ? "active" : ""}`} onClick={closeNav}>
            <Icon name="activity" size={16} />
            <FormattedMessage id="nav.audit" />
          </NavLink>
          <NavLink to="/analytics" className={() => `nav-item ${activePath === "/analytics" ? "active" : ""}`} onClick={closeNav}>
            <Icon name="chart" size={16} />
            <FormattedMessage id="nav.analytics" />
          </NavLink>
          <NavLink to="/settings" className={() => `nav-item ${activePath === "/settings" ? "active" : ""}`} onClick={closeNav}>
            <Icon name="settings" size={16} />
            <FormattedMessage id="nav.settings" />
          </NavLink>
        </nav>

        <div className="nav-spacer" />

        <div className="sidebar-footer">
          <div className="version-row">
            <span className="status-dot" />
            <span className="mono">v{version}</span>
            <span>
              <FormattedMessage id="shell.local" />
            </span>
          </div>
          <div className="utility-row">
            <div className="seg" role="radiogroup" aria-label={intl.formatMessage({ id: "theme.label" })}>
              {themes.map((t) => (
                <button
                  key={t.value}
                  type="button"
                  role="radio"
                  aria-checked={mode === t.value}
                  title={t.label}
                  aria-label={t.label}
                  onClick={() => setMode(t.value)}
                >
                  <Icon name={t.icon} size={12} />
                </button>
              ))}
            </div>
            <div className="seg" role="radiogroup" aria-label={intl.formatMessage({ id: "locale.label" })}>
              <button type="button" role="radio" aria-checked={locale === "zh-CN"} onClick={() => setLocale("zh-CN" as LocaleId)}>
                中
              </button>
              <button type="button" role="radio" aria-checked={locale === "en"} onClick={() => setLocale("en" as LocaleId)}>
                EN
              </button>
            </div>
          </div>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <button
            type="button"
            className="icon-btn nav-toggle"
            onClick={() => setNavOpen((v) => !v)}
            aria-label={intl.formatMessage({ id: "app.menu" })}
          >
            <Icon name="menu" size={16} />
          </button>
          <button type="button" className="search-trigger" onClick={() => setPaletteOpen(true)}>
            <Icon name="search" size={15} />
            <FormattedMessage id="shell.palette" />
            <kbd>⌘K</kbd>
          </button>
          <div className="topbar-actions">
            <Button variant="primary" size="sm" onClick={openCompose}>
              <Icon name="plus" size={14} />
              <FormattedMessage id="nav.new" />
            </Button>
          </div>
        </header>

        <main id="main" className="content">
          {children}
        </main>
      </div>

      {navOpen ? <div className="nav-scrim" onClick={closeNav} /> : null}
      {compose ? <ComposeSheet key={compose} mode={compose} onClose={closeCompose} /> : null}
      {paletteOpen ? <CommandPalette onClose={() => setPaletteOpen(false)} /> : null}
      </div>
    </>
  );
}
