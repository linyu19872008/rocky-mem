import { lazy, Suspense } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation, useSearchParams, type Location } from "react-router-dom";
import { AppShell } from "./components/AppShell";
import { EntryDetail } from "./components/EntryDetail";
import { LocaleProvider } from "./lib/i18n";
import { ThemeProvider } from "./lib/theme";
import { DialogProvider } from "./components/dialog/DialogProvider";
import { LibraryPage } from "./pages/LibraryPage";
import { InboxPage } from "./pages/InboxPage";
import { AuditPage } from "./pages/AuditPage";
import { SettingsPage } from "./pages/SettingsPage";
import type { ComposeMode } from "./components/ComposeSheet";

const AnalyticsPage = lazy(() => import("./pages/AnalyticsPage").then((m) => ({ default: m.AnalyticsPage })));

function LegacyEntryRedirect() {
  const [params] = useSearchParams();
  const uid = (params.get("uid") || "").trim();
  return <Navigate to={uid ? `/m/${encodeURIComponent(uid)}` : "/"} replace />;
}

function ComposeRedirect({ mode }: { mode: ComposeMode }) {
  return <Navigate to={`/?compose=${mode}`} replace />;
}

function ShellRoutes() {
  const location = useLocation();
  const background = (location.state as { background?: Location } | null)?.background;
  const isEntry = location.pathname.startsWith("/m/");
  const base: Location = background ?? (isEntry ? { ...location, pathname: "/", search: "", hash: "", state: null } : location);

  return (
    <AppShell>
      <Routes location={base}>
        <Route path="/" element={<LibraryPage />} />
        <Route path="inbox" element={<InboxPage />} />
        <Route path="audit" element={<AuditPage />} />
        <Route
          path="analytics"
          element={
            <Suspense fallback={<div className="page-loading" aria-busy="true" />}>
              <AnalyticsPage />
            </Suspense>
          }
        />
        <Route path="settings" element={<SettingsPage />} />

        {/* Old URLs stay alive: bookmarks, terminal hints and audit links. */}
        <Route path="library" element={<Navigate to="/" replace />} />
        <Route path="review" element={<Navigate to="/inbox" replace />} />
        <Route path="overview" element={<Navigate to="/" replace />} />
        <Route path="activity" element={<Navigate to="/audit" replace />} />
        <Route path="gaps" element={<Navigate to="/audit?view=gaps" replace />} />
        <Route path="entry" element={<LegacyEntryRedirect />} />
        <Route path="remember" element={<ComposeRedirect mode="memory" />} />
        <Route path="record" element={<ComposeRedirect mode="experience" />} />
        <Route path="ingest" element={<ComposeRedirect mode="source" />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>

      {isEntry ? (
        <Routes>
          <Route path="/m/:uid" element={<EntryDetail />} />
        </Routes>
      ) : null}
    </AppShell>
  );
}

export function App() {
  return (
    <ThemeProvider>
      <LocaleProvider>
        <DialogProvider>
          <BrowserRouter>
            <ShellRoutes />
          </BrowserRouter>
        </DialogProvider>
      </LocaleProvider>
    </ThemeProvider>
  );
}
