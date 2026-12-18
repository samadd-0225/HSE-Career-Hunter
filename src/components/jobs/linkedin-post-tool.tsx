"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ClipboardPaste, Copy, Loader2, Save, ScanSearch, ShieldAlert, Eye, EyeOff, CheckCircle2, CircleHelp, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { analyseLinkedInPost, saveLinkedInJob, type AnalyseResult, type AnalysedRole } from "@/app/actions/jobs";
import { ClassificationPill, EligibilityPill, ScoreRing } from "./score";
import { CV_TYPE_LABELS } from "@/lib/matching/engine";

export function StatusIcon({ status }: { status: string }) {
  if (status === "met") return <CheckCircle2 className="size-4 shrink-0 text-teal-ink" aria-label="Met" />;
  if (status === "not_met") return <XCircle className="size-4 shrink-0 text-red-600" aria-label="Not met" />;
  return <CircleHelp className="size-4 shrink-0 text-yellow-ink" aria-label="Needs checking" />;
}

function copy(text: string, what: string) {
  navigator.clipboard.writeText(text).then(
    () => toast.success(`${what} copied`),
    () => toast.error("Couldn't copy. Select the text and copy it manually."),
  );
}

function RoleResult({ role, onSave, saving }: { role: AnalysedRole; onSave: () => void; saving: boolean }) {
  const m = role.match;
  return (
    <div className="glass space-y-5 p-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
        <ScoreRing score={m.score} size={76} />
        <div className="flex-1 space-y-1.5">
          <div className="flex flex-wrap gap-2">
            <ClassificationPill score={m.score} />
            <EligibilityPill status={m.eligibility} />
            {!role.hseRelevant && <span className="pill-grey">Not an HSE title</span>}
          </div>
          <h3 className="text-xl">{role.title}</h3>
          <p className="text-sm text-muted-foreground">{m.explanation}</p>
          <p className="text-sm font-semibold text-navy-deep">{m.recommendedAction}</p>
        </div>
        <div className="flex flex-col gap-2">
          {role.duplicateJobId ? (
            <Button variant="outline" asChild><a href={`/jobs/${role.duplicateJobId}`}>Already saved: open</a></Button>
          ) : (
            <Button onClick={onSave} disabled={saving}>{saving ? <Loader2 className="animate-spin" /> : <Save />}Save to opportunities</Button>
          )}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div>
          <h4 className="mb-2 text-sm font-extrabold">Score breakdown</h4>
          <ul className="space-y-2">
            {m.breakdown.map((b) => (
              <li key={b.key} className="text-sm">
                <div className="flex justify-between font-semibold"><span>{b.label}</span><span>{b.points}/{b.max}</span></div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-grey"><div className="h-full rounded-full bg-gradient-to-r from-yellow to-cyan" style={{ width: `${(100 * b.points) / b.max}%` }} /></div>
                <p className="mt-1 text-xs text-muted-foreground">{b.reasons.join(" ")}</p>
              </li>
            ))}
          </ul>
        </div>
        <div className="space-y-4">
          <div>
            <h4 className="mb-2 text-sm font-extrabold">Mandatory requirements</h4>
            {m.mandatory.length === 0 ? (
              <p className="text-sm text-muted-foreground">No mandatory requirements found in the post.</p>
            ) : (
              <ul className="space-y-2">
                {m.mandatory.map((r, i) => (
                  <li key={i} className="flex gap-2 text-sm">
                    <StatusIcon status={r.status} />
                    <span><b>{r.requirement}.</b> <span className="text-muted-foreground">{r.detail}</span></span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <h4 className="mb-2 text-sm font-extrabold">Skills matched</h4>
            <div className="flex flex-wrap gap-1.5">{m.matchedSkills.length ? m.matchedSkills.map((s) => <span key={s} className="pill-teal">{s}</span>) : <span className="text-sm text-muted-foreground">None found</span>}</div>
          </div>
          <div>
            <h4 className="mb-2 text-sm font-extrabold">Missing or not shown in your profile</h4>
            <div className="flex flex-wrap gap-1.5">{m.missingSkills.length ? m.missingSkills.map((s) => <span key={s} className="pill-grey">{s}</span>) : <span className="text-sm text-muted-foreground">Nothing missing</span>}</div>
          </div>
          <p className="text-sm"><span className="text-muted-foreground">Suggested CV:</span> <b>{CV_TYPE_LABELS[m.suggestedCv]}</b></p>
        </div>
      </div>

      <div className="rounded-2xl border border-border bg-[#f7f9fc] p-4">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm font-extrabold">Application email (draft)</h4>
          <div className="flex gap-2">
            <Button size="xs" variant="outline" onClick={() => copy(role.email.subject, "Subject")}><Copy />Subject</Button>
            <Button size="xs" variant="outline" onClick={() => copy(role.email.body, "Email")}><Copy />Email</Button>
          </div>
        </div>
        {role.email.warnings.map((w) => <p key={w} className="mb-2 text-xs font-semibold text-yellow-ink">{w}</p>)}
        <p className="text-sm"><span className="text-muted-foreground">Subject:</span> {role.email.subject}</p>
        <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap font-sans text-sm text-ink">{role.email.body}</pre>
      </div>
    </div>
  );
}

export function LinkedInPostTool() {
  const router = useRouter();
  const [text, setText] = useState("");
  const [url, setUrl] = useState("");
  const [manualTitle, setManualTitle] = useState("");
  const [posterName, setPosterName] = useState("");
  const [posterProfileUrl, setPosterProfileUrl] = useState("");
  const [result, setResult] = useState<AnalyseResult | null>(null);
  const [showBelow, setShowBelow] = useState(false);
  const [analysing, startAnalyse] = useTransition();
  const [savingTitle, setSavingTitle] = useState<string | null>(null);

  const analyse = () =>
    startAnalyse(async () => {
      const res = await analyseLinkedInPost({ text, url: url || undefined, manualTitle: manualTitle || undefined });
      setResult(res);
      if (!res.ok) toast.error(res.error);
    });

  const paste = async () => {
    try {
      const t = await navigator.clipboard.readText();
      if (t) setText(t);
    } catch {
      toast.error("Your browser blocked clipboard access. Press Ctrl+V in the box instead.");
    }
  };

  const save = async (title: string) => {
    setSavingTitle(title);
    const res = await saveLinkedInJob({ text, url: url || undefined, title, posterName: posterName || undefined, posterProfileUrl: posterProfileUrl || undefined });
    setSavingTitle(null);
    if (!res.ok) return toast.error(res.error);
    toast.success(res.message ?? "Saved");
    if (res.jobId) router.push(`/jobs/${res.jobId}`);
  };

  const roles = result?.ok ? result.roles : [];
  const min = result?.ok ? result.minimumScore : 70;
  const visible = roles.filter((r) => showBelow || r.match.score >= min);
  const hidden = roles.length - visible.length;

  return (
    <div className="space-y-6">
      <div className="glass space-y-4 p-5 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-xl">Paste a LinkedIn vacancy post</h2>
            <p className="text-sm text-muted-foreground">Copy the text of a hiring post from your LinkedIn feed and paste it here. The app reads the text you paste; it never opens or scrapes LinkedIn.</p>
          </div>
          <Button variant="outline" size="sm" onClick={paste}><ClipboardPaste />Paste</Button>
        </div>
        <div className="space-y-2">
          <Label htmlFor="post-text">Post text</Label>
          <Textarea id="post-text" value={text} onChange={(e) => setText(e.target.value)} rows={9} maxLength={20000} placeholder={"We're hiring! HSE Engineer for a wind project in Riyadh…\nNEBOSH IGC required, 3+ years…\nSend CV to …"} />
          <p className="text-right text-xs text-muted-foreground">{text.length.toLocaleString()} / 20,000</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="post-url">Post link (optional)</Label>
            <Input id="post-url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://www.linkedin.com/posts/…" maxLength={1000} />
            <p className="text-xs text-muted-foreground">Saved as a reference so you can reopen the post. It isn&apos;t fetched.</p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="manual-title">Job title (only if not detected)</Label>
            <Input id="manual-title" value={manualTitle} onChange={(e) => setManualTitle(e.target.value)} placeholder="e.g. HSE Officer" maxLength={120} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="poster-name">Who posted it (optional)</Label>
            <Input id="poster-name" value={posterName} onChange={(e) => setPosterName(e.target.value)} placeholder="Name shown on the post" maxLength={120} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="poster-url">Poster&apos;s LinkedIn profile link (optional)</Label>
            <Input id="poster-url" value={posterProfileUrl} onChange={(e) => setPosterProfileUrl(e.target.value)} placeholder="https://www.linkedin.com/in/…" maxLength={500} />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={analyse} disabled={analysing || text.trim().length < 40} size="lg">
            {analysing ? <Loader2 className="animate-spin" /> : <ScanSearch />}Analyse and score
          </Button>
          {text && <Button variant="ghost" onClick={() => { setText(""); setUrl(""); setManualTitle(""); setPosterName(""); setPosterProfileUrl(""); setResult(null); }}>Clear</Button>}
        </div>
      </div>

      {result?.ok && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-xl">{roles.length} role{roles.length === 1 ? "" : "s"} found</h2>
              <p className="text-sm text-muted-foreground">
                {[result.post.company, result.post.location].filter(Boolean).join(" · ") || "Company and location not stated"}
                {result.post.emails.length > 0 && ` · Contact in post: ${result.post.emails.join(", ")}`}
              </p>
            </div>
            {hidden > 0 || showBelow ? (
              <Button variant="outline" size="sm" onClick={() => setShowBelow((v) => !v)}>
                {showBelow ? <EyeOff /> : <Eye />}{showBelow ? `Hide roles below ${min}%` : `Show ${hidden} role${hidden === 1 ? "" : "s"} below ${min}%`}
              </Button>
            ) : null}
          </div>
          {!result.post.isLikelyJobPost && (
            <p className="flex items-center gap-2 rounded-xl bg-yellow/15 px-4 py-3 text-sm text-yellow-ink"><ShieldAlert className="size-4" />This doesn&apos;t clearly read as a vacancy post. Check it before saving.</p>
          )}
          {visible.length === 0 ? (
            <div className="glass p-6 text-center text-sm text-muted-foreground">
              No role in this post reaches your {min}% minimum. The best scored {Math.max(...roles.map((r) => r.match.score))}%.
            </div>
          ) : (
            visible.map((r) => <RoleResult key={r.title} role={r} saving={savingTitle === r.title} onSave={() => save(r.title)} />)
          )}
        </div>
      )}
    </div>
  );
}
