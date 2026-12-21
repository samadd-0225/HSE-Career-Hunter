"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/data";
import { STARTER_PROFILE } from "@/lib/profile";

export type ActionResult = { ok: true; message?: string } | { ok: false; error: string };

const optionalText = (max: number) =>
  z.string().trim().max(max).transform((v) => (v.length ? v : null)).nullable().optional();
const optionalUrl = z
  .string()
  .trim()
  .max(500)
  .transform((v) => (v.length ? v : null))
  .nullable()
  .optional()
  .refine((v) => !v || /^https:\/\/[^\s]+$/i.test(v), "Links must start with https://");
const textList = z.array(z.string().trim().min(1).max(200)).max(100);

const profileSchema = z.object({
  full_name: optionalText(120),
  email: z.union([z.literal(""), z.email().max(254)]).nullable().optional().transform((v) => v || null),
  phone: optionalText(40),
  country: optionalText(80),
  city: optionalText(80),
  nationality: optionalText(80),
  headline: optionalText(200),
  current_position: optionalText(120),
  organisation: optionalText(160),
  professional_summary: optionalText(3000),
  portfolio_url: optionalUrl,
  linkedin_url: optionalUrl,
  total_experience_years: z.number().min(0).max(60).nullable(),
  sectors: textList,
  experience_areas: textList,
  skills: textList,
  work_authorisation: textList,
  education: z
    .array(z.object({ degree: z.string().trim().min(1).max(160), field: optionalText(160), institution: optionalText(200), year: optionalText(20) }))
    .max(20),
  certifications: z
    .array(z.object({ name: z.string().trim().min(1).max(200), status: z.enum(["obtained", "in_progress", "expired"]), year: optionalText(20) }))
    .max(40),
  experience: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(160),
        organisation: optionalText(200),
        start: optionalText(20),
        end: optionalText(20),
        summary: optionalText(2000),
      }),
    )
    .max(30),
  profile_verified: z.boolean(),
});

export type ProfileInput = z.input<typeof profileSchema>;

export async function saveProfile(input: ProfileInput): Promise<ActionResult> {
  const parsed = profileSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { ok: false, error: `${issue.path.join(".") || "Profile"}: ${issue.message}` };
  }
  const { db, user } = await requireUser();
  const { data: current } = await db.from("profiles").select("profile_verified").eq("id", user.id).single();
  const values = {
    ...parsed.data,
    verified_at: parsed.data.profile_verified && !current?.profile_verified ? new Date().toISOString() : undefined,
  };
  if (!parsed.data.profile_verified) (values as Record<string, unknown>).verified_at = null;
  const { error } = await db.from("profiles").update(values).eq("id", user.id);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/", "layout");
  return { ok: true, message: "Profile saved." };
}

/** Fills empty profile fields with what the brief states. Never overwrites existing values. */
export async function loadStarterProfile(): Promise<ActionResult> {
  const { db, user } = await requireUser();
  const { data: p, error } = await db.from("profiles").select("*").eq("id", user.id).single();
  if (error) return { ok: false, error: error.message };
  const update: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(STARTER_PROFILE)) {
    const existing = p[key];
    const empty = existing === null || existing === "" || (Array.isArray(existing) && existing.length === 0);
    if (empty) update[key] = value;
  }
  if (!p.email && user.email) update.email = user.email;
  if (Object.keys(update).length === 0) return { ok: true, message: "Your profile already has these details." };
  update.profile_verified = false;
  update.verified_at = null;
  const { error: upErr } = await db.from("profiles").update(update).eq("id", user.id);
  if (upErr) return { ok: false, error: upErr.message };
  revalidatePath("/", "layout");
  return { ok: true, message: "Starter details added. Please check them and fill in anything missing." };
}

const prefsSchema = z.object({
  minimum_match_score: z.number().int().min(0).max(100),
  show_below_minimum: z.boolean(),
  preferred_countries: z.array(z.string().trim().min(2).max(80)).max(60),
  excluded_countries: z.array(z.string().trim().min(2).max(80)).max(60),
  email_notifications: z.boolean(),
  monitoring_enabled: z.boolean(),
  monitoring_interval_minutes: z.union([z.literal(30), z.literal(60), z.literal(120), z.literal(240), z.literal(720), z.literal(1440)]),
  max_job_age_days: z.number().int().min(1).max(60),
  hide_restricted_jobs: z.boolean(),
  only_jobs_with_email: z.boolean(),
  show_company_site_jobs: z.boolean().default(true),
  excluded_title_terms: z.array(z.string().trim().min(2).max(80)).max(60),
});

export async function savePreferences(input: z.input<typeof prefsSchema>): Promise<ActionResult> {
  const parsed = prefsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const { db, user } = await requireUser();
  const { error } = await db.from("user_preferences").upsert({ user_id: user.id, ...parsed.data }, { onConflict: "user_id" });
  if (error) return { ok: false, error: error.message };
  revalidatePath("/", "layout");
  return { ok: true, message: "Settings saved." };
}
