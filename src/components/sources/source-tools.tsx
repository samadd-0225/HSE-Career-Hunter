"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { ExternalLink, FlaskConical, Loader2, Pause, Play, Plus, Search, Sparkles, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  addKeywordSet,
  addSource,
  addSuggestedKeywords,
  deleteKeywordSet,
  deleteSource,
  runSearchNow,
  setKeywordSetEnabled,
  setSourceEnabled,
  testSource,
  type RunNowResult,
} from "@/app/actions/sources";
import type { ActionResult } from "@/app/actions/profile";

const selectCls =
  "h-10 w-full rounded-xl border border-input bg-white/80 px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50";

function useAction() {
  const [pending, start] = useTransition();
  const router = useRouter();
  const run = (fn: () => Promise<ActionResult>, after?: () => void) =>
    start(async () => {
      const res = await fn();
      if (res.ok) {
        toast.success(res.message ?? "Done");
        after?.();
      } else toast.error(res.error);
      router.refresh();
    });
  return { pending, run };
}

type Kind = "greenhouse" | "lever" | "workable" | "rss" | "career_page" | "saved_search" | "jooble" | "adzuna";

const KIND_HELP: Record<Kind, string> = {
  greenhouse: "Public job board. The token is the last part of the company's boards.greenhouse.io/<token> or job-boards.greenhouse.io/<token> address.",
  workable: "Public job list. The account is the last part of the company's apply.workable.com/<account> address.",
  lever: "Public postings. The site name is the last part of jobs.lever.co/<site>. Pick EU if the address is jobs.eu.lever.co.",
  rss: "Any RSS or Atom job feed (https only).",
  career_page: "A company careers page. It is read only if it publishes structured job data (schema.org JobPosting) and robots.txt allows it.",
  saved_search: "Not directly integrated. The link is saved for you to open; the app never logs in to or collects from LinkedIn or Indeed.",
  jooble: "Needs a Jooble key for that country in the app's environment settings. 100 requests a day per key.",
  adzuna: "Needs ADZUNA_APP_ID and ADZUNA_APP_KEY in the app's environment settings.",
};

export function AddSourceForm({ joobleRegions, adzunaCountries }: { joobleRegions: string[]; adzunaCountries: Record<string, string> }) {
  const [kind, setKind] = useState<Kind>("greenhouse");
  const { pending, run } = useAction();
  const [form, setForm] = useState<Record<string, string>>({});
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const payload: Record<string, string> = { provider: kind };
    for (const [k, v] of Object.entries(form)) if (v.trim()) payload[k] = v.trim();
    if (kind === "lever" && !payload.region) payload.region = "global";
    if (kind === "saved_search" && !payload.site) payload.site = "linkedin";
    if (kind === "jooble" && !payload.region && joobleRegions[0]) payload.region = joobleRegions[0];
    if (kind === "adzuna" && !payload.country) payload.country = "gb";
    run(() => addSource(payload), () => setForm({}));
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-[220px_1fr]">
        <div className="space-y-1.5">
          <Label htmlFor="src-kind">Source type</Label>
          <select
            id="src-kind"
            className={selectCls}
            value={kind}
            onChange={(e) => {
              setKind(e.target.value as Kind);
              setForm({});
            }}
          >
            <option value="greenhouse">Greenhouse job board</option>
            <option value="lever">Lever job site</option>
            <option value="workable">Workable job list</option>
            <option value="rss">RSS / Atom feed</option>
            <option value="career_page">Company career page</option>
            <option value="jooble">Jooble (API)</option>
            <option value="adzuna">Adzuna (API)</option>
            <option value="saved_search">LinkedIn / Indeed saved search link</option>
          </select>
        </div>
        <p className="self-end text-sm text-muted-foreground">{KIND_HELP[kind]}</p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {kind === "greenhouse" && (
          <>
            <Field id="gh-token" label="Board token" value={form.board_token} onChange={set("board_token")} placeholder="e.g. companyname" required />
            <Field id="gh-company" label="Company name (optional)" value={form.company} onChange={set("company")} />
          </>
        )}
        {kind === "lever" && (
          <>
            <Field id="lv-site" label="Site name" value={form.site} onChange={set("site")} placeholder="e.g. companyname" required />
            <div className="space-y-1.5">
              <Label htmlFor="lv-region">Region</Label>
              <select id="lv-region" className={selectCls} value={form.region ?? "global"} onChange={set("region")}>
                <option value="global">Global (jobs.lever.co)</option>
                <option value="eu">EU (jobs.eu.lever.co)</option>
              </select>
            </div>
            <Field id="lv-company" label="Company name (optional)" value={form.company} onChange={set("company")} />
          </>
        )}
        {kind === "workable" && (
          <>
            <Field id="wk-account" label="Account" value={form.account} onChange={set("account")} placeholder="e.g. companyname" required />
            <Field id="wk-company" label="Company name (optional)" value={form.company} onChange={set("company")} />
          </>
        )}
        {kind === "rss" && (
          <>
            <Field id="rss-url" label="Feed address" type="url" value={form.url} onChange={set("url")} placeholder="https://…" required />
            <Field id="rss-label" label="Name (optional)" value={form.label} onChange={set("label")} />
          </>
        )}
        {kind === "career_page" && (
          <>
            <Field id="cp-url" label="Career page address" type="url" value={form.url} onChange={set("url")} placeholder="https://…/careers" required />
            <Field id="cp-company" label="Company name (optional)" value={form.company} onChange={set("company")} />
          </>
        )}
        {kind === "saved_search" && (
          <>
            <div className="space-y-1.5">
              <Label htmlFor="ss-site">Site</Label>
              <select id="ss-site" className={selectCls} value={form.site ?? "linkedin"} onChange={set("site")}>
                <option value="linkedin">LinkedIn</option>
                <option value="indeed">Indeed</option>
                <option value="other">Other</option>
              </select>
            </div>
            <Field id="ss-url" label="Search link" type="url" value={form.url} onChange={set("url")} placeholder="https://www.linkedin.com/jobs/search/?keywords=…" required />
            <Field id="ss-label" label="Name (optional)" value={form.label} onChange={set("label")} placeholder="e.g. HSE jobs in KSA" />
          </>
        )}
        {kind === "jooble" &&
          (joobleRegions.length === 0 ? (
            <p className="text-sm text-muted-foreground sm:col-span-2">No Jooble key is set yet, so there is nothing to add.</p>
          ) : (
            <div className="space-y-1.5">
              <Label htmlFor="jb-region">Country (from your keys)</Label>
              <select id="jb-region" className={selectCls} value={form.region ?? joobleRegions[0]} onChange={set("region")}>
                {joobleRegions.map((r) => (
                  <option key={r} value={r}>
                    {r.toUpperCase()}
                  </option>
                ))}
              </select>
            </div>
          ))}
        {kind === "adzuna" && (
          <div className="space-y-1.5">
            <Label htmlFor="az-country">Country</Label>
            <select id="az-country" className={selectCls} value={form.country ?? "gb"} onChange={set("country")}>
              {Object.entries(adzunaCountries).map(([code, name]) => (
                <option key={code} value={code}>
                  {name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
      <Button type="submit" disabled={pending || (kind === "jooble" && joobleRegions.length === 0)}>
        {pending ? <Loader2 className="animate-spin" /> : <Plus />}
        Add source
      </Button>
    </form>
  );
}

function Field({ id, label, ...props }: { id: string; label: string } & React.ComponentProps<typeof Input>) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} {...props} value={props.value ?? ""} />
    </div>
  );
}

export function SourceActions({ id, enabled, link, isLink }: { id: string; enabled: boolean; link: string | null; isLink: boolean }) {
  const { pending, run } = useAction();
  return (
    <div className="flex flex-wrap gap-2">
      {isLink && link ? (
        <Button asChild size="sm" variant="outline">
          <a href={link} target="_blank" rel="noopener noreferrer nofollow">
            <ExternalLink /> Open
          </a>
        </Button>
      ) : (
        <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => testSource(id))}>
          {pending ? <Loader2 className="animate-spin" /> : <FlaskConical />} Test
        </Button>
      )}
      <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => setSourceEnabled(id, !enabled))} aria-label={enabled ? "Pause source" : "Turn source on"}>
        {enabled ? <Pause /> : <Play />} {enabled ? "Pause" : "Turn on"}
      </Button>
      <Button
        size="sm"
        variant="outline"
        disabled={pending}
        className="text-red-700"
        onClick={() => {
          if (window.confirm("Remove this source? Jobs already found from it are kept.")) run(() => deleteSource(id));
        }}
      >
        <Trash2 /> Remove
      </Button>
    </div>
  );
}

export function KeywordForm({ countries }: { countries: string[] }) {
  const { pending, run } = useAction();
  const [name, setName] = useState("");
  const [keywords, setKeywords] = useState("");
  const [excluded, setExcluded] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () => addKeywordSet({ name, keywords, excluded, countries: picked }),
          () => {
            setName("");
            setKeywords("");
            setExcluded("");
            setPicked([]);
          },
        );
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="kw-name">Name (optional)</Label>
          <Input id="kw-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Gulf HSE roles" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="kw-excluded">Words to exclude (comma separated)</Label>
          <Input id="kw-excluded" value={excluded} onChange={(e) => setExcluded(e.target.value)} placeholder="e.g. intern, trainee" />
        </div>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="kw-keywords">Job titles or keywords (one per line or comma separated)</Label>
        <Textarea id="kw-keywords" rows={3} value={keywords} onChange={(e) => setKeywords(e.target.value)} placeholder={"HSE Engineer\nEnvironmental Officer"} required />
      </div>
      <fieldset className="space-y-1.5">
        <legend className="text-sm font-semibold">Countries for Jooble/Adzuna (none ticked = all)</legend>
        <div className="flex flex-wrap gap-2">
          {countries.map((c) => (
            <label key={c} className={`cursor-pointer select-none ${picked.includes(c) ? "pill-cyan" : "pill-grey"}`}>
              <input type="checkbox" className="sr-only" checked={picked.includes(c)} onChange={(e) => setPicked((p) => (e.target.checked ? [...p, c] : p.filter((x) => x !== c)))} />
              {c}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : <Plus />} Save keywords
        </Button>
        <Button type="button" variant="outline" disabled={pending} onClick={() => run(() => addSuggestedKeywords())}>
          <Sparkles /> Add suggested HSE keywords
        </Button>
      </div>
    </form>
  );
}

export function KeywordActions({ id, enabled }: { id: string; enabled: boolean }) {
  const { pending, run } = useAction();
  return (
    <div className="flex gap-2">
      <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => setKeywordSetEnabled(id, !enabled))}>
        {enabled ? <Pause /> : <Play />} {enabled ? "Pause" : "Turn on"}
      </Button>
      <Button size="sm" variant="outline" className="text-red-700" disabled={pending} onClick={() => run(() => deleteKeywordSet(id))} aria-label="Remove keywords">
        <Trash2 />
      </Button>
    </div>
  );
}

export function RunSearchPanel({ minimumScore }: { minimumScore: number }) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<RunNowResult | null>(null);
  const router = useRouter();
  return (
    <div className="space-y-4">
      <Button
        size="default"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const res = await runSearchNow();
            setResult(res);
            if (res.ok) (res.summary.status === "failed" ? toast.error : toast.success)(res.summary.message);
            else toast.error(res.error);
            router.refresh();
          })
        }
      >
        {pending ? <Loader2 className="animate-spin" /> : <Search />}
        {pending ? "Searching all sources…" : "Run search now"}
      </Button>
      {result && !result.ok && <p className="pill-red">{result.error}</p>}
      {result?.ok && (
        <div className="space-y-3" aria-live="polite">
          <p className="font-bold text-navy-deep">{result.summary.message}</p>
          {result.summary.sources.length > 0 && (
            <ul className="divide-y divide-border rounded-xl border border-border bg-white/70 text-sm">
              {result.summary.sources.map((s) => (
                <li key={s.source_id} className="space-y-0.5 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold">{s.name}</span>
                    <span className={s.status === "ok" ? "pill-teal" : s.status === "failed" ? "pill-red" : "pill-grey"}>{s.status === "ok" ? "Searched" : s.status === "failed" ? "Failed" : "Skipped"}</span>
                  </div>
                  <p className="text-muted-foreground">
                    {s.found} relevant found · {s.new_jobs} new · {s.duplicates} already known · {s.requests} request{s.requests === 1 ? "" : "s"}
                  </p>
                  {s.error && <p className="text-red-700">{s.error}</p>}
                  {s.notes.map((n, i) => (
                    <p key={i} className="text-xs text-muted-foreground">
                      {n}
                    </p>
                  ))}
                </li>
              ))}
            </ul>
          )}
          {result.summary.newAboveMinimum > 0 && (
            <Button asChild variant="outline" size="sm">
              <Link href="/matches">See new {minimumScore}%+ matches</Link>
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
