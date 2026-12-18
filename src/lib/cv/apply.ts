/**
 * Merges what a CV states into the candidate profile.
 *
 * "fill" (used automatically on upload): empty fields are filled from the
 * CV; lists (skills, certifications, roles, education) gain the CV's items
 * that are not there yet. Nothing you typed is overwritten.
 * "replace" (a button on the CV): the CV's values win wherever the CV has
 * one; fields the CV doesn't mention are left as they are.
 */
import type { CvProfile } from "./profile-extract";
import type { CertificationEntry, EducationEntry, ExperienceEntry, Profile } from "../profile";

export type ApplyMode = "fill" | "replace";

const SCALARS = [
  ["full_name", "name"],
  ["email", "email"],
  ["phone", "phone"],
  ["city", "city"],
  ["country", "country"],
  ["nationality", "nationality"],
  ["headline", "headline"],
  ["current_position", "current position"],
  ["organisation", "organisation"],
  ["professional_summary", "summary"],
  ["linkedin_url", "LinkedIn link"],
  ["portfolio_url", "portfolio link"],
  ["total_experience_years", "years of experience"],
] as const;

const norm = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const empty = (v: unknown) => v === null || v === undefined || (typeof v === "string" && v.trim() === "");

function mergeStrings(current: string[], incoming: string[]): string[] {
  const out = [...current];
  for (const v of incoming) if (!out.some((c) => norm(c) === norm(v))) out.push(v);
  return out;
}

export interface ApplyResult {
  update: Record<string, unknown>;
  changed: string[];
}

export function mergeCvIntoProfile(profile: Profile, cv: CvProfile, mode: ApplyMode): ApplyResult {
  const update: Record<string, unknown> = {};
  const changed: string[] = [];

  for (const [key, label] of SCALARS) {
    const incoming = cv[key];
    if (empty(incoming)) continue;
    const current = profile[key];
    if (mode === "fill" && !empty(current)) continue;
    if (norm(String(current ?? "")) === norm(String(incoming))) continue;
    update[key] = incoming;
    changed.push(label);
  }

  // No "N years of experience" sentence: use the CV's own dated HSE roles.
  if (empty(cv.total_experience_years) && cv.hse_years_from_dates !== null && cv.hse_years_from_dates !== undefined) {
    const current = profile.total_experience_years;
    if (empty(current) || (mode === "replace" && Number(current) !== cv.hse_years_from_dates)) {
      update.total_experience_years = cv.hse_years_from_dates;
      changed.push("years of experience (added up from your CV's HSE role dates)");
    }
  }

  const lists: [keyof Profile & ("skills" | "experience_areas" | "sectors"), string][] = [
    ["skills", "skills"],
    ["experience_areas", "experience areas"],
    ["sectors", "sectors"],
  ];
  for (const [key, label] of lists) {
    const merged = mergeStrings(profile[key], cv[key]);
    const added = merged.length - profile[key].length;
    if (added > 0) {
      update[key] = merged;
      changed.push(`${added} ${label}`);
    }
  }

  const certs: CertificationEntry[] = [...profile.certifications];
  let certAdded = 0;
  for (const c of cv.certifications) {
    const k = norm(c.name);
    const same = certs.findIndex((x) => norm(x.name) === k || norm(x.name).includes(k) || k.includes(norm(x.name)));
    if (same === -1) {
      certs.push(c);
      certAdded++;
    } else if (!certs[same].year && c.year) {
      certs[same] = { ...certs[same], year: c.year };
      certAdded++;
    }
  }
  if (certAdded > 0) {
    update.certifications = certs;
    changed.push(`${certAdded} certification${certAdded === 1 ? "" : "s"}`);
  }

  const sameEdu = (a: EducationEntry, b: EducationEntry) => norm(a.degree) === norm(b.degree) || (!!a.field && norm(a.field) === norm(b.field));
  if (cv.education.length > 0) {
    if (mode === "replace") {
      update.education = cv.education;
      changed.push("education");
    } else {
      // A CV entry for a degree already listed adds its missing details (institution, year).
      const edu: EducationEntry[] = profile.education.map((e) => {
        const match = cv.education.find((c) => sameEdu(e, c));
        return match ? { ...e, institution: e.institution || match.institution || null, year: e.year || match.year || null, field: e.field || match.field || null } : e;
      });
      const added = cv.education.filter((c) => !profile.education.some((e) => sameEdu(e, c)));
      const detailsAdded = edu.some((e, i) => JSON.stringify(e) !== JSON.stringify(profile.education[i]));
      if (added.length || detailsAdded) {
        update.education = [...edu, ...added];
        changed.push(added.length ? `${added.length} education entr${added.length === 1 ? "y" : "ies"}` : "education details");
      }
    }
  }

  const sameRole = (a: ExperienceEntry, b: ExperienceEntry) => norm(a.title) === norm(b.title) && (!a.organisation || !b.organisation || norm(a.organisation) === norm(b.organisation));
  if (cv.experience.length > 0) {
    if (mode === "replace") {
      update.experience = cv.experience;
      changed.push(`${cv.experience.length} roles`);
    } else {
      const exp: ExperienceEntry[] = profile.experience.map((e) => {
        const match = cv.experience.find((c) => sameRole(e, c));
        return match
          ? { ...e, organisation: e.organisation || match.organisation || null, start: e.start || match.start || null, end: e.end || match.end || null, summary: e.summary || match.summary || null }
          : e;
      });
      const added = cv.experience.filter((c) => !profile.experience.some((e) => sameRole(e, c)));
      const detailsAdded = exp.some((e, i) => JSON.stringify(e) !== JSON.stringify(profile.experience[i]));
      if (added.length || detailsAdded) {
        update.experience = [...exp, ...added];
        changed.push(added.length ? `${added.length} role${added.length === 1 ? "" : "s"}` : "role dates");
      }
    }
  }

  if (changed.length > 0) {
    // The profile changed: ask the candidate to check it again.
    update.profile_verified = false;
    update.verified_at = null;
  }
  return { update, changed };
}
