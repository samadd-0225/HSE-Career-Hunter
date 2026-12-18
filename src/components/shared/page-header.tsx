export function PageHeader({ eyebrow, title, description, actions }: { eyebrow?: string; title: string; description?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        {eyebrow && (
          <p className="eyebrow flex items-center gap-3">
            <span className="inline-block h-0.5 w-6 bg-yellow" />
            {eyebrow}
          </p>
        )}
        <h1 className="title-gradient mt-2 text-3xl sm:text-[34px]">{title}</h1>
        {description && <div className="mt-2 max-w-3xl text-[15px] text-muted-foreground">{description}</div>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function EmptyState({ icon, title, children }: { icon?: React.ReactNode; title: string; children?: React.ReactNode }) {
  return (
    <div className="glass flex flex-col items-center px-6 py-12 text-center">
      {icon && <div className="mb-3 grid size-12 place-items-center rounded-2xl bg-yellow/15 text-yellow-ink">{icon}</div>}
      <h3 className="text-lg">{title}</h3>
      {children && <div className="mt-2 max-w-lg text-sm text-muted-foreground">{children}</div>}
    </div>
  );
}

export function PhaseNotice({ phase, children }: { phase: number; children: React.ReactNode }) {
  return (
    <div className="flex gap-3 rounded-2xl border border-[rgba(53,198,217,0.3)] bg-[rgba(53,198,217,0.08)] p-4 text-sm text-cyan-ink">
      <span className="pill-cyan h-fit shrink-0">Phase {phase}</span>
      <div>{children}</div>
    </div>
  );
}
