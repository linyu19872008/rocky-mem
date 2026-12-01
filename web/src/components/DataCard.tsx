import type { ReactNode } from "react";

export function DataCard({ title, children, className = "", id }: { title?: ReactNode; children: ReactNode; className?: string; id?: string }) {
  return (
    <div id={id} className={`data-card ${className}`.trim()}>
      {title ? <h2>{title}</h2> : null}
      {children}
    </div>
  );
}
