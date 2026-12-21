"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getPreferences, getProfile, requireUser } from "@/lib/data";
import { displayNameFor, parseStoredConfig, providerFor, sourceConfigSchema, SOURCE_TYPE_FOR, type StoredSource } from "@/lib/sources/registry";
import { quotaContext, type RunSummary } from "@/lib/sources/ingest";
import { ensureAutopilot, runUserSearch } from "@/lib/autopilot/setup";
import { ProviderError } from "@/lib/sources/types";
import type { ActionResult } from "./profile";

const uuid = z.uuid();

/** Adds a job source. Keys are never accepted here; they come from environment variables. */
export async function addSource(input: unknown): Promise<ActionResult> {
  const parsed = sourceConfigSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the details and try again." };
  const { db, user } = await requireUser();
  const { provider, ...configuration } = parsed.data;
  const display_name = displayNameFor(parsed.data);
  const { error } = await db.from("job_sources").insert({
    user_id: user.id,
    provider_name: provider,
    display_name,
    source_type: SOURCE_TYPE_FOR[provider],
    configuration,
  });
  if (error) return { ok: false, error: error.code === "23505" ? `"${display_name}" is already in your sources.` : error.message };
  revalidatePath("/sources");
  return { ok: true, message: `Added ${display_name}.` };
}

export async function setSourceEnabled(id: string, enabled: boolean): Promise<ActionResult> {
  if (!uuid.safeParse(id).success) return { ok: false, error: "Invalid source." };
  const { db, user } = await requireUser();
  const { error } = await db.from("job_sources").update({ enabled }).eq("id", id).eq("user_id", user.id);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/sources");
  return { ok: true, message: enabled ? "Source turned on." : "Source paused." };
}

export async function deleteSource(id: string): Promise<ActionResult> {
  if (!uuid.safeParse(id).success) return { ok: false, error: "Invalid source." };
  const { db, user } = await requireUser();
  // Jobs keep their data; their source_id is cleared by the foreign key.
  const { error } = await db.from("job_sources").delete().eq("id", id).eq("user_id", user.id);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/sources");
  return { ok: true, message: "Source removed. Jobs already found from it are kept." };
}

/** Makes one real request to the source and reports what happened. */
export async function testSource(id: string): Promise<ActionResult> {
  if (!uuid.safeParse(id).success) return { ok: false, error: "Invalid source." };
  const { db, user } = await requireUser();
  const { data: source, error } = await db.from("job_sources").select("*").eq("id", id).single();
  if (error || !source) return { ok: false, error: "Source not found." };
  const parsed = parseStoredConfig(source as StoredSource);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  const provider = providerFor(parsed.config, quotaContext(db, user.id));
  if (!provider) return { ok: true, message: "This is a saved link. It is opened by you, not searched by the app." };
  const now = new Date().toISOString();
  try {
    const res = await provider.healthCheck();
    await db.from("job_sources").update({ last_checked_at: now, last_result: { health: res }, ...(res.ok ? { last_error: null } : { last_error: res.message }) }).eq("id", id).eq("user_id", user.id);
    revalidatePath("/sources");
    return res.ok ? { ok: true, message: res.message } : { ok: false, error: res.message };
  } catch (e) {
    const message = e instanceof ProviderError || e instanceof Error ? e.message : "The test failed.";
    await db.from("job_sources").update({ last_checked_at: now, last_error: message.slice(0, 500) }).eq("id", id).eq("user_id", user.id);
    revalidatePath("/sources");
    return { ok: false, error: message };
  }
}

export type RunNowResult = { ok: true; summary: RunSummary } | { ok: false; error: string };

/** Searches every enabled source now. */
export async function runSearchNow(): Promise<RunNowResult> {
  const { db, user } = await requireUser();
  const [profile, prefs] = await Promise.all([getProfile(), getPreferences()]);
  try {
    await ensureAutopilot(db, user.id, profile, prefs);
    const summary = await runUserSearch(db, user.id, profile, prefs, "manual");
    revalidatePath("/", "layout");
    return { ok: true, summary };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "The search failed." };
  }
}

const list = (max: number) =>
  z
    .string()
    .max(4000)
    .transform((v) => [...new Set(v.split(/[\n,;]/).map((s) => s.trim()).filter(Boolean))])
    .pipe(z.array(z.string().max(80)).max(max));

const keywordSetSchema = z.object({
  name: z.string().trim().max(80).optional(),
  keywords: list(40).refine((a) => a.length > 0, "Add at least one keyword or job title."),
  countries: z.array(z.string().trim().max(60)).max(30).default([]),
  excluded: list(40).default([]),
});

export async function addKeywordSet(input: z.input<typeof keywordSetSchema>): Promise<ActionResult> {
  const parsed = keywordSetSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the keywords." };
  const { db, user } = await requireUser();
  const { error } = await db.from("search_queries").insert({
    user_id: user.id,
    name: parsed.data.name || null,
    keywords: parsed.data.keywords,
    countries: parsed.data.countries,
    excluded_keywords: parsed.data.excluded,
  });
  if (error) return { ok: false, error: error.message };
  revalidatePath("/sources");
  return { ok: true, message: "Keywords saved." };
}

export async function deleteKeywordSet(id: string): Promise<ActionResult> {
  if (!uuid.safeParse(id).success) return { ok: false, error: "Invalid keyword set." };
  const { db, user } = await requireUser();
  const { error } = await db.from("search_queries").delete().eq("id", id).eq("user_id", user.id);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/sources");
  return { ok: true, message: "Keywords removed." };
}

export async function setKeywordSetEnabled(id: string, enabled: boolean): Promise<ActionResult> {
  if (!uuid.safeParse(id).success) return { ok: false, error: "Invalid keyword set." };
  const { db, user } = await requireUser();
  const { error } = await db.from("search_queries").update({ enabled }).eq("id", id).eq("user_id", user.id);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/sources");
  return { ok: true, message: enabled ? "Keywords turned on." : "Keywords paused." };
}

/** Starter keyword sets for HSE and environmental roles. They are search terms only. */
const SUGGESTED_KEYWORD_SETS = [
  { name: "HSE roles", keywords: ["HSE Engineer", "HSE Officer", "HSE Advisor", "EHS Engineer", "QHSE Engineer", "Health and Safety Officer", "Safety Engineer", "Safety Officer"] },
  { name: "Environmental and sustainability", keywords: ["Environmental Engineer", "Environmental Officer", "Environmental Specialist", "Sustainability Officer", "ESG Analyst", "E&S Specialist"] },
] as const;

export async function addSuggestedKeywords(): Promise<ActionResult> {
  const { db, user } = await requireUser();
  const { data: existing } = await db.from("search_queries").select("name");
  const have = new Set((existing ?? []).map((r) => r.name));
  const rows = SUGGESTED_KEYWORD_SETS.filter((s) => !have.has(s.name)).map((s) => ({ user_id: user.id, name: s.name, keywords: [...s.keywords], countries: [], excluded_keywords: ["intern", "internship"] }));
  if (rows.length === 0) return { ok: true, message: "The suggested keywords are already in your list." };
  const { error } = await db.from("search_queries").insert(rows);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/sources");
  return { ok: true, message: `Added ${rows.length} keyword set${rows.length === 1 ? "" : "s"}.` };
}

export interface CompanyAddResult {
  line: string;
  status: "added" | "exists" | "failed";
  message: string;
}

export type AddCompaniesResult = { ok: true; results: CompanyAddResult[] } | { ok: false; error: string };

const MAX_COMPANY_LINES = 25;

/**
 * Adds companies' own career sites from lines like "Alfanar | https://jobs.alfanar.com",
 * a careers address, or a company name. Each is checked live before it is added.
 */
export async function addCompanies(text: unknown): Promise<AddCompaniesResult> {
  if (typeof text !== "string" || text.length > 20_000) return { ok: false, error: "Paste one company or careers address per line." };
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0) return { ok: false, error: "Paste one company or careers address per line." };
  if (lines.length > MAX_COMPANY_LINES) return { ok: false, error: `Up to ${MAX_COMPANY_LINES} companies at a time, please.` };
  const { db, user } = await requireUser();
  const results = await mapLimit(lines, 4, (line) => addOneCompany(db, user.id, line));
  revalidatePath("/sources");
  return { ok: true, results };
}

/** The starter list of Gulf and Pakistan employers (see src/lib/sources/starter-companies.ts). */
export async function addStarterCompanies(): Promise<AddCompaniesResult> {
  const { STARTER_COMPANIES } = await import("@/lib/sources/starter-companies");
  return addCompanies(STARTER_COMPANIES.map((c) => `${c.name} | ${c.url}`).join("\n"));
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    }),
  );
  return out;
}

async function addOneCompany(db: Awaited<ReturnType<typeof requireUser>>["db"], userId: string, line: string): Promise<CompanyAddResult> {
  const { parseCompanyLine, detectCompany } = await import("@/lib/sources/detect");
  const parsedLine = parseCompanyLine(line);
  if (!parsedLine) return { line, status: "failed", message: "Couldn't read a company name or address on this line." };
  try {
    const found = await detectCompany(parsedLine);
    if (!found.ok) return { line, status: "failed", message: found.reason };
    const parsed = sourceConfigSchema.safeParse(found.config);
    if (!parsed.success) return { line, status: "failed", message: parsed.error.issues[0]?.message ?? "Not a usable address." };
    const provider = providerFor(parsed.data, quotaContext(db, userId));
    if (!provider) return { line, status: "failed", message: "Not a source the app can search." };
    const health = await provider.healthCheck();
    if (!health.ok) return { line, status: "failed", message: health.message };
    const { provider: providerName, ...configuration } = parsed.data;
    const display_name = displayNameFor(parsed.data);
    const { error } = await db.from("job_sources").insert({ user_id: userId, provider_name: providerName, display_name, source_type: SOURCE_TYPE_FOR[providerName], configuration });
    if (error?.code === "23505") return { line, status: "exists", message: `${display_name} is already in your sources.` };
    if (error) return { line, status: "failed", message: error.message };
    return { line, status: "added", message: `${display_name}: ${found.how}. ${health.message}` };
  } catch (e) {
    return { line, status: "failed", message: e instanceof Error ? e.message : "The site could not be checked." };
  }
}
