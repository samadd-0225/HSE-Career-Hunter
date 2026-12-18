"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, Plus, Save, Trash2, Wand2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { loadStarterProfile, saveProfile } from "@/app/actions/profile";
import type { CertificationEntry, EducationEntry, ExperienceEntry, Profile } from "@/lib/profile";

const toLines = (v: string[]) => v.join("\n");
const fromLines = (v: string) => v.split(/\n|,(?![^()]*\))/).map((s) => s.trim()).filter(Boolean);

function Field({ id, label, children, hint }: { id: string; label: string; children: React.ReactNode; hint?: string }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

function Section({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <section className="glass space-y-4 p-5 sm:p-6">
      <div>
        <h2 className="text-lg">{title}</h2>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
      {children}
    </section>
  );
}

export function ProfileForm({ profile }: { profile: Profile }) {
  const router = useRouter();
  const [p, setP] = useState(profile);
  const [lists, setLists] = useState({
    sectors: toLines(profile.sectors),
    experience_areas: toLines(profile.experience_areas),
    skills: toLines(profile.skills),
    work_authorisation: toLines(profile.work_authorisation),
  });
  const [years, setYears] = useState(profile.total_experience_years?.toString() ?? "");
  const [saving, startSave] = useTransition();
  const [loading, startLoad] = useTransition();

  const set = <K extends keyof Profile>(k: K, v: Profile[K]) => setP((prev) => ({ ...prev, [k]: v }));
  const text = (k: keyof Profile) => ({
    id: k,
    value: (p[k] as string | null) ?? "",
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => set(k, e.target.value as never),
  });

  const isEmpty = !profile.current_position && profile.experience_areas.length === 0 && profile.certifications.length === 0;

  const submit = () =>
    startSave(async () => {
      const y = years.trim() === "" ? null : Number(years);
      if (y !== null && (Number.isNaN(y) || y < 0 || y > 60)) {
        toast.error("Years of experience must be a number between 0 and 60.");
        return;
      }
      const res = await saveProfile({
        full_name: p.full_name ?? "",
        email: p.email ?? "",
        phone: p.phone ?? "",
        country: p.country ?? "",
        city: p.city ?? "",
        nationality: p.nationality ?? "",
        headline: p.headline ?? "",
        current_position: p.current_position ?? "",
        organisation: p.organisation ?? "",
        professional_summary: p.professional_summary ?? "",
        portfolio_url: p.portfolio_url ?? "",
        linkedin_url: p.linkedin_url ?? "",
        total_experience_years: y,
        sectors: fromLines(lists.sectors),
        experience_areas: fromLines(lists.experience_areas),
        skills: fromLines(lists.skills),
        work_authorisation: fromLines(lists.work_authorisation),
        education: p.education.filter((e) => e.degree.trim()),
        certifications: p.certifications.filter((c) => c.name.trim()),
        experience: p.experience.filter((e) => e.title.trim()),
        profile_verified: p.profile_verified,
      });
      if (res.ok) toast.success(res.message ?? "Saved");
      else toast.error(res.error);
      router.refresh();
    });

  const loadStarter = () =>
    startLoad(async () => {
      const res = await loadStarterProfile();
      if (res.ok) {
        toast.success(res.message ?? "Loaded");
        window.location.reload();
      } else toast.error(res.error);
    });

  const updateItem = <T,>(key: "education" | "certifications" | "experience", i: number, patch: Partial<T>) =>
    setP((prev) => ({ ...prev, [key]: (prev[key] as T[]).map((x, j) => (j === i ? { ...x, ...patch } : x)) }));
  const removeItem = (key: "education" | "certifications" | "experience", i: number) =>
    setP((prev) => ({ ...prev, [key]: (prev[key] as unknown[]).filter((_, j) => j !== i) }));

  return (
    <form
      className="space-y-6"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {isEmpty && (
        <div className="navy-panel flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
          <div className="flex-1">
            <p className="font-extrabold">Start from your brief</p>
            <p className="text-sm text-white/70">Fills empty fields with the details you gave (role, organisation, NEBOSH IGC, degree, experience areas). Dates, phone and years stay empty for you to add.</p>
          </div>
          <Button type="button" onClick={loadStarter} disabled={loading}>{loading ? <Loader2 className="animate-spin" /> : <Wand2 />}Load starter profile</Button>
        </div>
      )}

      <Section title="Personal details">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="full_name" label="Full name"><Input {...text("full_name")} maxLength={120} /></Field>
          <Field id="email" label="Email for applications"><Input type="email" {...text("email")} maxLength={254} /></Field>
          <Field id="phone" label="Phone"><Input {...text("phone")} maxLength={40} placeholder="+92 …" /></Field>
          <Field id="nationality" label="Nationality" hint="Used only to check nationality-restricted vacancies. Leave empty to have those flagged for you to check."><Input {...text("nationality")} maxLength={80} /></Field>
          <Field id="country" label="Country of residence"><Input {...text("country")} maxLength={80} /></Field>
          <Field id="city" label="City"><Input {...text("city")} maxLength={80} /></Field>
          <Field id="portfolio_url" label="Portfolio link" hint="Added to every application email."><Input {...text("portfolio_url")} maxLength={500} placeholder="https://" /></Field>
          <Field id="linkedin_url" label="LinkedIn profile link"><Input {...text("linkedin_url")} maxLength={500} placeholder="https://www.linkedin.com/in/…" /></Field>
        </div>
      </Section>

      <Section title="Professional summary">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="current_position" label="Current position"><Input {...text("current_position")} maxLength={120} /></Field>
          <Field id="organisation" label="Organisation"><Input {...text("organisation")} maxLength={160} /></Field>
          <Field id="headline" label="Headline"><Input {...text("headline")} maxLength={200} /></Field>
          <Field id="years" label="Total years of HSE experience" hint="Only enter what your CV supports. Empty means jobs asking for X years are flagged to check.">
            <Input id="years" type="number" min={0} max={60} step={0.5} value={years} onChange={(e) => setYears(e.target.value)} />
          </Field>
        </div>
        <Field id="professional_summary" label="Summary"><Textarea {...text("professional_summary")} rows={4} maxLength={3000} /></Field>
      </Section>

      <Section title="Skills and experience areas" description="One per line. These drive the match score, so keep them to what you have actually done.">
        <div className="grid gap-4 md:grid-cols-2">
          <Field id="experience_areas" label="Experience areas"><Textarea id="experience_areas" rows={10} value={lists.experience_areas} onChange={(e) => setLists({ ...lists, experience_areas: e.target.value })} /></Field>
          <Field id="skills" label="Additional skills"><Textarea id="skills" rows={10} value={lists.skills} onChange={(e) => setLists({ ...lists, skills: e.target.value })} placeholder="e.g. ISO 45001, HIRA, GRI reporting" /></Field>
          <Field id="sectors" label="Sectors"><Textarea id="sectors" rows={3} value={lists.sectors} onChange={(e) => setLists({ ...lists, sectors: e.target.value })} /></Field>
          <Field id="work_authorisation" label="Countries you can already work in" hint="e.g. Pakistan. Used for 'right to work' checks."><Textarea id="work_authorisation" rows={3} value={lists.work_authorisation} onChange={(e) => setLists({ ...lists, work_authorisation: e.target.value })} /></Field>
        </div>
      </Section>

      <Section title="Certifications">
        {p.certifications.map((c, i) => (
          <div key={i} className="grid gap-2 sm:grid-cols-[1fr_160px_110px_auto]">
            <Input aria-label="Certification" value={c.name} onChange={(e) => updateItem<CertificationEntry>("certifications", i, { name: e.target.value })} maxLength={200} />
            <select aria-label="Status" className="h-9 rounded-xl border border-input bg-white px-3 text-sm" value={c.status} onChange={(e) => updateItem<CertificationEntry>("certifications", i, { status: e.target.value as CertificationEntry["status"] })}>
              <option value="obtained">Obtained</option><option value="in_progress">In progress</option><option value="expired">Expired</option>
            </select>
            <Input aria-label="Year" placeholder="Year" value={c.year ?? ""} onChange={(e) => updateItem<CertificationEntry>("certifications", i, { year: e.target.value })} maxLength={20} />
            <Button type="button" variant="ghost" size="icon" aria-label="Remove certification" onClick={() => removeItem("certifications", i)}><Trash2 /></Button>
          </div>
        ))}
        <Button type="button" variant="outline" size="sm" onClick={() => set("certifications", [...p.certifications, { name: "", status: "obtained", year: null }])}><Plus />Add certification</Button>
      </Section>

      <Section title="Education">
        {p.education.map((e, i) => (
          <div key={i} className="grid gap-2 sm:grid-cols-[1fr_1fr_110px_auto]">
            <Input aria-label="Degree" placeholder="Degree" value={e.degree} onChange={(ev) => updateItem<EducationEntry>("education", i, { degree: ev.target.value })} maxLength={160} />
            <Input aria-label="Institution" placeholder="Institution" value={e.institution ?? ""} onChange={(ev) => updateItem<EducationEntry>("education", i, { institution: ev.target.value })} maxLength={200} />
            <Input aria-label="Year" placeholder="Year" value={e.year ?? ""} onChange={(ev) => updateItem<EducationEntry>("education", i, { year: ev.target.value })} maxLength={20} />
            <Button type="button" variant="ghost" size="icon" aria-label="Remove education" onClick={() => removeItem("education", i)}><Trash2 /></Button>
          </div>
        ))}
        <Button type="button" variant="outline" size="sm" onClick={() => set("education", [...p.education, { degree: "", field: null, institution: null, year: null }])}><Plus />Add education</Button>
      </Section>

      <Section title="Employment history" description="Filled from your CV when it states roles and dates. Check them and add anything it missed.">
        {p.experience.map((e, i) => (
          <div key={i} className="space-y-2 rounded-xl border border-border p-3">
            <div className="grid gap-2 sm:grid-cols-[1fr_1fr_110px_110px_auto]">
              <Input aria-label="Job title" placeholder="Job title" value={e.title} onChange={(ev) => updateItem<ExperienceEntry>("experience", i, { title: ev.target.value })} maxLength={160} />
              <Input aria-label="Organisation" placeholder="Organisation" value={e.organisation ?? ""} onChange={(ev) => updateItem<ExperienceEntry>("experience", i, { organisation: ev.target.value })} maxLength={200} />
              <Input aria-label="Start" placeholder="Start (MM/YYYY)" value={e.start ?? ""} onChange={(ev) => updateItem<ExperienceEntry>("experience", i, { start: ev.target.value })} maxLength={20} />
              <Input aria-label="End" placeholder="End or Present" value={e.end ?? ""} onChange={(ev) => updateItem<ExperienceEntry>("experience", i, { end: ev.target.value })} maxLength={20} />
              <Button type="button" variant="ghost" size="icon" aria-label="Remove role" onClick={() => removeItem("experience", i)}><Trash2 /></Button>
            </div>
            <Textarea aria-label="Summary" placeholder="What you did in this role" rows={2} value={e.summary ?? ""} onChange={(ev) => updateItem<ExperienceEntry>("experience", i, { summary: ev.target.value })} maxLength={2000} />
          </div>
        ))}
        <Button type="button" variant="outline" size="sm" onClick={() => set("experience", [...p.experience, { title: "", organisation: null, start: null, end: null, summary: null }])}><Plus />Add role</Button>
      </Section>

      <div className="glass sticky bottom-3 z-10 flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
        <label className="flex flex-1 items-center gap-3 text-sm">
          <Switch checked={p.profile_verified} onCheckedChange={(v) => set("profile_verified", v)} aria-label="I have checked my profile" />
          <span><b>I have checked these details.</b> Application emails warn you until this is on.</span>
        </label>
        <Button type="submit" size="lg" disabled={saving}>{saving ? <Loader2 className="animate-spin" /> : <Save />}Save profile</Button>
      </div>
    </form>
  );
}
