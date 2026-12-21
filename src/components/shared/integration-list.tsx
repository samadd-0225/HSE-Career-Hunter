import type { IntegrationStatus } from "@/lib/env";

const STATE_LABEL: Record<IntegrationStatus["state"], [string, string]> = {
  connected: ["Working", "pill-teal"],
  ready: ["Ready, no key needed", "pill-teal"],
  failing: ["Set, but last run failed", "pill-yellow !px-2.5 !py-0.5 !text-[11px]"],
  configured: ["Key set, waiting for the first search", "pill-cyan"],
  awaiting_configuration: ["Awaiting configuration", "pill-yellow !px-2.5 !py-0.5 !text-[11px]"],
  not_built_yet: ["Not built yet", "pill-grey"],
  optional_off: ["Off (optional)", "pill-grey"],
};

export function IntegrationList({ items }: { items: IntegrationStatus[] }) {
  return (
    <ul className="divide-y divide-border">
      {items.map((i) => {
        const [label, cls] = STATE_LABEL[i.state];
        return (
          <li key={i.key} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:gap-4">
            <div className="flex-1">
              <p className="font-bold text-navy-deep">{i.name} <span className="ml-1 text-xs font-semibold text-muted-foreground">Phase {i.phase}</span></p>
              <p className="text-sm text-muted-foreground">{i.detail}</p>
              {i.envVars.length > 0 && <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">{i.envVars.join(", ")}</p>}
            </div>
            <span className={cls}>{label}</span>
          </li>
        );
      })}
    </ul>
  );
}
