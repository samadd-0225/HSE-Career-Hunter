/**
 * Builds the short application email (subject + body). Deterministic and
 * grounded only in the profile and the job advert: no invented claims.
 * Every email includes the candidate's portfolio link.
 */
import type { MatchResult } from "../matching/engine";
import { CV_TYPE_LABELS } from "../matching/engine";
import { DEFAULT_PORTFOLIO_URL, type Profile } from "../profile";

export interface EmailJob {
  title: string;
  company: string | null;
  location: string | null;
  source: string;
}

export interface EmailDraft {
  subject: string;
  body: string;
  portfolioUrl: string;
  warnings: string[];
}

function listify(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

export function buildApplicationEmail(profile: Profile, job: EmailJob, match: Pick<MatchResult, "matchedSkills" | "suggestedCv">, recipientName?: string | null): EmailDraft {
  const warnings: string[] = [];
  const name = profile.full_name?.trim() || "";
  if (!name) warnings.push("Add your full name to your profile.");
  if (!profile.profile_verified) warnings.push("Your profile isn't verified yet. Check it before sending anything.");
  const portfolioUrl = profile.portfolio_url?.trim() || DEFAULT_PORTFOLIO_URL;

  const role = job.title.trim();
  const subject = `Application for ${role}${job.company ? ` – ${job.company}` : ""}${name ? ` – ${name}` : ""}`;

  const position = profile.current_position?.trim();
  const org = profile.organisation?.trim();
  const sectors = profile.sectors.map((s) => s.toLowerCase());
  const nebosh = profile.certifications.find((c) => /nebosh/i.test(c.name) && c.status === "obtained");

  const intro = position
    ? `I am ${/^[aeiou]/i.test(position) ? "an" : "a"} ${position}${org ? ` at ${org}` : ""}${sectors.length ? `, working on ${listify(sectors)} projects` : ""}.`
    : null;

  // Only skills that both the advert asks for AND the profile shows
  const relevant = match.matchedSkills.filter((s) => !/nebosh/i.test(s)).slice(0, 5);

  const lines: string[] = [];
  lines.push(recipientName ? `Dear ${recipientName.trim()},` : "Dear Hiring Manager,");
  lines.push("");
  lines.push(`I would like to apply for the ${role} position${job.company ? ` at ${job.company}` : ""}${job.location ? ` in ${job.location}` : ""}${job.source === "LinkedIn post" ? ", which I saw in your LinkedIn post" : ""}.`);
  lines.push("");
  const para: string[] = [];
  if (intro) para.push(intro);
  if (relevant.length) para.push(`My work covers ${listify(relevant.map((s) => (/^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s)))}, which matches what this role asks for.`);
  if (nebosh) para.push(`I hold the ${nebosh.name}.`);
  if (para.length) {
    lines.push(para.join(" "));
    lines.push("");
  }
  lines.push(`I have attached my CV (${CV_TYPE_LABELS[match.suggestedCv]}). You can also see my projects and field work in my portfolio: ${portfolioUrl}`);
  lines.push("");
  lines.push("I would welcome the chance to discuss how I can support your team. Thank you for your time.");
  lines.push("");
  lines.push("Kind regards,");
  if (name) lines.push(name);
  if (profile.phone) lines.push(profile.phone);
  if (profile.email) lines.push(profile.email);
  lines.push(`Portfolio: ${portfolioUrl}`);
  if (profile.linkedin_url) lines.push(`LinkedIn: ${profile.linkedin_url}`);

  return { subject, body: lines.join("\n"), portfolioUrl, warnings };
}
