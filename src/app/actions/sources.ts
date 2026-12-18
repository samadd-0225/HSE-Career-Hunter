"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getPreferences, getProfile, requireUser } from "@/lib/data";
import { toCandidate } from "@/lib/profile";
import { displayNameFor, parseStoredConfig, providerFor, sourceConfigSchema, SOURCE_TYPE_FOR, type StoredSource } from "@/lib/sources/registry";
import { quotaContext, runSources, type RunSummary } from "@/lib/sources/ingest";
import { ProviderError } from "@/lib/sources/types";
import type { ActionResult } from "./profile";

const uuid = z.uuid();

/** Adds a job source. Keys are never accepted here; they come from environment variables. */
export async function addSource(input: unknown): Promise<ActionResult> {
  const parsed = sourceConfigSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the details and try again." };
  const { supabase, user } = await requireUser();
  const { provider, ...configuration } = parsed.data;
  const display_name = displayNameFor(parsed.data);
  const { error } = await supabase.from("job_sources").insert({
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
  const { supabase, user } = await requireUser();
  const { error } = await supabase.from("job_sources").update({ enabled }).eq("id", id).eq("user_id", user.id);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/sources");
  return { ok: true, message: enabled ? "Source turned on." : "Source paused." };
}

export async function deleteSource(id: string): Promise<ActionResult> {
  if (!uuid.safeParse(id).success) return { ok: false, error: "Invalid source." };
  const { supabase, user } = await requireUser();
  // Jobs keep their data; their source_id is cleared by the foreign key.
  const { error } = await supabase.from("job_sources").delete().eq("id", id).eq("user_id", user.id);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/sources");
  return { ok: true, message: "Source removed. Jobs already found from it are kept." };
}

/** Makes one real request to the source and reports what happened. */
export async function testSource(id: string): Promise<ActionResult> {
  if (!uuid.safeParse(id).success) return { ok: false, error: "Invalid source." };
  const { supabase, user } = await requireUser();
  const { data: source, error } = await supabase.from("job_sources").select("*").eq("id", id).single();
  if (error || !source) return { ok: false, error: "Source not found." };
  const parsed = parseStoredConfig(source as StoredSource);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  const provider = providerFor(parsed.config, quotaContext(supabase));
  if (!provider) return { ok: true, message: "This is a saved link. It is opened by you, not searched by the app." };
  const now = new Date().toISOString();
  try {
    const res = await provider.healthCheck();
    await supabase.from("job_sources").update({ last_checked_at: now, last_result: { health: res }, ...(res.ok ? { last_error: null } : { last_error: res.message }) }).eq("id", id).eq("user_id", user.id);
    revalidatePath("/sources");
    return res.ok ? { ok: true, message: res.message } : { ok: false, error: res.message };
  } catch (e) {
    const message = e instanceof ProviderError || e instanceof Error ? e.message : "The test failed.";
    await supabase.from("job_sources").update({ last_checked_at: now, last_error: message.slice(0, 500) }).eq("id", id).eq("user_id", user.id);
    revalidatePath("/sources");
    return { ok: false, error: message };
  }
}

export type RunNowResult = { ok: true; summary: RunSummary } | { ok: false; error: string };

/** Searches every enabled source now. */
export async function runSearchNow(): Promise<RunNowResult> {
  const { supabase, user } = await requireUser();
  const [profile, prefs] = await Promise.all([getProfile(), getPreferences()]);
  const [{ data: sources, error: sErr }, { data: sets, error: kErr }] = await Promise.all([
    supabase.from("job_sources").select("*").eq("enabled", true).order("created_at"),
    supabase.from("search_queries").select("keywords, countries, excluded_keywords").eq("enabled", true),
  ]);
  if (sErr || kErr) return { ok: false, error: (sErr ?? kErr)!.message };
  try {
    const summary = await runSources({
      supabase,
      userId: user.id,
      sources: (sources ?? []) as StoredSource[],
      keywordSets: sets ?? [],
      candidate: toCandidate(profile, prefs),
      minimumScore: prefs.minimum_match_score,
      trigger: "manual",
    });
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
  const { supabase, user } = await requireUser();
  const { error } = await supabase.from("search_queries").insert({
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
  const { supabase, user } = await requireUser();
  const { error } = await supabase.from("search_queries").delete().eq("id", id).eq("user_id", user.id);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/sources");
  return { ok: true, message: "Keywords removed." };
}

export async function setKeywordSetEnabled(id: string, enabled: boolean): Promise<ActionResult> {
  if (!uuid.safeParse(id).success) return { ok: false, error: "Invalid keyword set." };
  const { supabase, user } = await requireUser();
  const { error } = await supabase.from("search_queries").update({ enabled }).eq("id", id).eq("user_id", user.id);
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
  const { supabase, user } = await requireUser();
  const { data: existing } = await supabase.from("search_queries").select("name");
  const have = new Set((existing ?? []).map((r) => r.name));
  const rows = SUGGESTED_KEYWORD_SETS.filter((s) => !have.has(s.name)).map((s) => ({ user_id: user.id, name: s.name, keywords: [...s.keywords], countries: [], excluded_keywords: ["intern", "internship"] }));
  if (rows.length === 0) return { ok: true, message: "The suggested keywords are already in your list." };
  const { error } = await supabase.from("search_queries").insert(rows);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/sources");
  return { ok: true, message: `Added ${rows.length} keyword set${rows.length === 1 ? "" : "s"}.` };
}
