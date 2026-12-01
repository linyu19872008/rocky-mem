import type { ReactNode } from "react";

export function PageHeader({ title, actions, className = "" }: { title: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <header className={`page-header ${className}`.trim()}>
      <h1>{title}</h1>
      {actions ? <div className="page-header-actions">{actions}</div> : null}
    </header>
  );
}
