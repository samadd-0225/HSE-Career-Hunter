"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Building2, Loader2, Plus, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { addCompanies, addStarterCompanies, type AddCompaniesResult, type CompanyAddResult } from "@/app/actions/sources";

const STATUS: Record<CompanyAddResult["status"], [string, string]> = {
  added: ["Added", "pill-teal"],
  exists: ["Already there", "pill-grey"],
  failed: ["Not added", "pill-yellow"],
};

/** Companies' own career sites: paste names or addresses, or add the starter list. */
export function CompaniesCard({ starterCount, companySources }: { starterCount: number; companySources: number }) {
  const [text, setText] = useState("");
  const [results, setResults] = useState<CompanyAddResult[] | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const go = (fn: () => Promise<AddCompaniesResult>) =>
    start(async () => {
      const res = await fn();
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setResults(res.results);
      const added = res.results.filter((r) => r.status === "added").length;
      toast.success(added ? `${added} compan${added === 1 ? "y" : "ies"} added. They are searched every 30 minutes.` : "Nothing new added. See the list for why.");
      if (added) setText("");
      router.refresh();
    });

  return (
    <section className="glass space-y-4 p-5 sm:p-6" data-testid="companies-card">
      <div className="space-y-1">
        <h2 className="flex items-center gap-2 text-lg"><Building2 className="size-5 text-cyan-ink" />Company career sites, checked every 30 minutes</h2>
        <p className="text-sm text-muted-foreground">
          Many employers post jobs on their own website first. Paste a careers page address (best) or a company name, one per line. The app finds the company&apos;s job system (Workday, SuccessFactors, Oracle, SmartRecruiters, Greenhouse, Workable and others), checks it can read it, and adds it. Sites that don&apos;t allow automatic reading are not added, and you&apos;re told why.
        </p>
        {companySources > 0 && <p className="text-xs text-muted-foreground">{companySources} company sites and boards are in your sources now.</p>}
      </div>
      <div className="space-y-2">
        <Label htmlFor="companies">Companies (up to 25 at a time)</Label>
        <Textarea
          id="companies"
          rows={4}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={"alfanar | https://jobs.alfanar.com\nhttps://careers.acwapower.com\nNesma & Partners"}
        />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button disabled={pending || !text.trim()} onClick={() => go(() => addCompanies(text))} data-testid="add-companies">
          {pending ? <Loader2 className="animate-spin" /> : <Plus />}Check and add
        </Button>
        <Button variant="outline" disabled={pending} onClick={() => go(() => addStarterCompanies())} data-testid="add-starter-companies">
          <Sparkles />Add {starterCount} big Gulf and Pakistan employers
        </Button>
      </div>
      {pending && <p className="text-xs text-muted-foreground">Checking each site. This can take a minute.</p>}
      {results && (
        <ul className="divide-y divide-border rounded-xl border border-border bg-white/70 text-sm" data-testid="company-results">
          {results.map((r, i) => (
            <li key={`${r.line}-${i}`} className="flex flex-col gap-1 p-3 sm:flex-row sm:items-start sm:gap-3">
              <span className={`${STATUS[r.status][1]} shrink-0`}>{STATUS[r.status][0]}</span>
              <div className="min-w-0">
                <p className="truncate font-bold text-navy-deep">{r.line}</p>
                <p className="text-muted-foreground">{r.message}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
