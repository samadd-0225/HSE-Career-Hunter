/**
 * Phase 6: the application writer. Builds a cover letter, the application
 * email, a recruiter LinkedIn message and a CV recommendation for one job.
 *
 * Deterministic and grounded: every claim comes from the candidate's own
 * profile (filled from their CV) or from the advert. Experience points are
 * the CV's own wording, picked by how well they fit the advert. Nothing the
 * CV doesn't state is claimed; unmet requirements are reported to the user,
 * never written around. "Regenerate" picks other wording and other points.
 * UK English, no stock AI openings.
 */
import { CV_TYPE_LABELS, type CvType } from "../matching/engine";
import { DEFAULT_PORTFOLIO_URL, type Profile } from "../profile";
import { buildApplicationEmail } from "./email";

export interface WriterJob {
  title: string;
  company: string | null;
  location: string | null;
  description: string | null;
  source: string;
}

export interface WriterMatch {
  matchedSkills: string[];
  mandatory: { kind: string; requirement: string; status: string; detail: string }[];
  suggestedCv: CvType;
}

export interface WriterDocument {
  id: string;
  document_type: string;
  version_label: string | null;
  file_name: string;
  is_default: boolean;
}

export interface ApplicationPack {
  coverLetter: string;
  emailSubject: string;
  emailBody: string;
  recruiterMessage: string;
  cv: { documentId: string | null; label: string; reason: string };
  /** Points the user should know before sending (never hidden inside the letter). */
  cautions: string[];
  /** The CV points the letter uses, for transparency. */
  evidence: string[];
}

const STOP = new Set(["with", "will", "your", "from", "that", "this", "have", "they", "their", "about", "which", "would", "other", "within", "should", "must", "such", "including", "ensure", "ensuring", "work", "working", "role", "team", "company", "experience", "years", "candidate", "required", "requirements", "responsibilities", "skills", "ability", "strong", "good"]);

const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9&+ ]+/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !STOP.has(w));

function listify(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

const lowerFirst = (s: string) => (/^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);
const sentence = (s: string) => {
  const t = s.trim().replace(/[;,.\s]+$/, "");
  return t ? t.charAt(0).toUpperCase() + t.slice(1) + "." : "";
};

/** CV points (from the profile's roles) that best fit the advert. */
export function pickEvidence(profile: Pick<Profile, "experience">, job: WriterJob, matched: string[], variant: number, max = 3): string[] {
  const advert = new Set(words(`${job.title} ${job.description ?? ""} ${matched.join(" ")}`));
  const points: { text: string; score: number; order: number }[] = [];
  let order = 0;
  for (const role of profile.experience) {
    for (const raw of (role.summary ?? "").split(/;\s+/)) {
      const text = raw.replace(/…$/, "").trim();
      // Skip fragments (a wrapped employer line, a cut-off point) and very long ones.
      if (text.length < 40 || text.length > 320 || /\|/.test(text)) continue;
      const w = new Set(words(text));
      let score = 0;
      for (const x of w) if (advert.has(x)) score++;
      if (score > 0) points.push({ text, score, order: order++ });
    }
  }
  points.sort((a, b) => b.score - a.score || a.order - b.order);
  // Regenerate: keep the strongest point and rotate the others through the next-best ones.
  const pool = points.slice(0, Math.max(max, Math.min(points.length, max * 2)));
  if (pool.length <= max) return pool.map((p) => sentence(p.text));
  const rest = pool.slice(1);
  const start = (variant * (max - 1)) % rest.length;
  return [pool[0], ...Array.from({ length: max - 1 }, (_, i) => rest[(start + i) % rest.length])].map((p) => sentence(p.text));
}

function currentRole(profile: Profile) {
  return profile.experience.find((e) => e.end === "Present") ?? profile.experience[0] ?? null;
}

export function recommendCv(docs: WriterDocument[], suggested: CvType): ApplicationPack["cv"] {
  const label = CV_TYPE_LABELS[suggested];
  const sameType = docs.filter((d) => d.document_type === suggested);
  const pick = sameType.find((d) => d.is_default) ?? sameType[0] ?? docs.find((d) => d.is_default) ?? docs[0] ?? null;
  if (!pick) return { documentId: null, label, reason: `Upload a CV first. This job suits your ${label}.` };
  const name = pick.version_label || pick.file_name;
  return {
    documentId: pick.id,
    label: name,
    reason: sameType.length ? `This job suits your ${label}, and "${name}" is that version.` : `This job suits ${/^(?:[aeiou]|HSE|EHS)/i.test(label) ? "an" : "a"} ${label}. You don't have one tagged that way, so your default CV ("${name}") is suggested.`,
  };
}

export function writeApplication(
  profile: Profile,
  job: WriterJob,
  match: WriterMatch,
  docs: WriterDocument[],
  recipient: { name: string | null } | null,
  variant = 0,
): ApplicationPack {
  const v = Math.abs(Math.trunc(variant)) % 3;
  const name = profile.full_name?.trim() || "";
  const portfolio = profile.portfolio_url?.trim() || DEFAULT_PORTFOLIO_URL;
  const role = currentRole(profile);
  const position = profile.current_position?.trim() || role?.title || null;
  const org = profile.organisation?.trim() || role?.organisation || null;
  const at = job.company ? ` at ${job.company}` : "";
  const where = job.location ? ` in ${job.location}` : "";
  const sectors = profile.sectors.map((s) => s.toLowerCase());
  const nebosh = profile.certifications.find((c) => /nebosh/i.test(c.name) && c.status === "obtained");
  const otherCerts = profile.certifications.filter((c) => c !== nebosh && c.status === "obtained").map((c) => c.name).slice(0, 2);
  const degree = profile.education[0];
  const advertText = `${job.title} ${job.description ?? ""}`.toLowerCase();
  const evidence = pickEvidence(profile, job, match.matchedSkills, variant);
  const skills = match.matchedSkills.filter((s) => !/nebosh/i.test(s)).slice(0, 4);

  const cautions: string[] = [];
  if (!name) cautions.push("Add your full name to your profile.");
  for (const m of match.mandatory.filter((r) => r.status === "not_met")) cautions.push(`The advert requires: ${m.requirement}. ${m.detail} The letter doesn't claim otherwise.`);
  for (const m of match.mandatory.filter((r) => r.status === "unverified").slice(0, 3)) cautions.push(`Check before sending: ${m.requirement} (${m.detail})`);
  if (evidence.length === 0) cautions.push("Your profile has no role descriptions that fit this advert, so the letter keeps to your title, sectors and certificates.");

  // Opening: what, where, and who is applying, without stock phrases.
  const since = role?.start ? ` since ${role.start}` : "";
  const who = position ? `${/^[aeiou]/i.test(position) ? "an" : "a"} ${position}${org ? ` with ${org}` : ""}` : null;
  const openings = [
    `I am writing to apply for the ${job.title} role${at}${where}.${who ? ` I have worked as ${who}${since}${sectors.length ? `, on ${listify(sectors)} projects` : ""}.` : ""}`,
    `Please accept my application for the ${job.title} position${at}${where}.${who ? ` I am currently ${who}${sectors.length ? `, where my work is on ${listify(sectors)} projects` : ""}.` : ""}`,
    `I would like to be considered for the ${job.title} vacancy${at}${where}.${who ? ` My current role is ${who.replace(/^an? /, "")}${since}${sectors.length ? ` (${listify(sectors)})` : ""}.` : ""}`,
  ];

  const fitLead = skills.length
    ? [
        `The advert asks for ${listify(skills.map(lowerFirst))}, which is the work I do day to day. In my current role I:`,
        `Your requirements for ${listify(skills.map(lowerFirst))} match my site experience. For example:`,
        `${skills.length > 1 ? "Several of the duties in the advert" : "The duties in the advert"} (${listify(skills.map(lowerFirst))}) are part of my current work:`,
      ][v]
    : "Relevant points from my current role:";

  const quals: string[] = [];
  if (nebosh) quals.push(`I hold the ${nebosh.name}${/nebosh/.test(advertText) ? ", which the advert lists" : ""}`);
  if (otherCerts.length) quals.push(`${quals.length ? "as well as" : "I hold"} ${listify(otherCerts)}`);
  let qualLine = quals.length ? `${quals.join(", ")}.` : "";
  if (degree?.degree) qualLine += `${qualLine ? " " : ""}I studied for a ${degree.degree}${degree.institution ? ` at ${degree.institution.split(",")[0]}` : ""}${degree.year ? ` (${degree.year})` : ""}.`;

  const closings = [
    `I have attached my CV, and my portfolio shows examples of my field work: ${portfolio}. I would welcome the chance to discuss the role.`,
    `My CV is attached, and you can see my project work in my portfolio at ${portfolio}. I would be glad to talk about how I could support your HSE team.`,
    `Please find my CV attached. My portfolio (${portfolio}) has more detail on the projects I have worked on. Thank you for considering my application.`,
  ];

  const letter: string[] = [];
  letter.push(recipient?.name ? `Dear ${recipient.name.trim()},` : "Dear Hiring Manager,");
  letter.push("", openings[v]);
  if (evidence.length) {
    letter.push("", fitLead, ...evidence.map((e) => `• ${e}`));
  }
  if (qualLine) letter.push("", qualLine);
  letter.push("", closings[v], "", "Yours sincerely,");
  if (name) letter.push(name);
  if (profile.phone) letter.push(profile.phone);
  if (profile.email) letter.push(profile.email);

  const email = buildApplicationEmail(profile, { title: job.title, company: job.company, location: job.location, source: job.source }, { matchedSkills: match.matchedSkills, suggestedCv: match.suggestedCv }, recipient?.name ?? null);

  // LinkedIn connection notes are limited to 300 characters.
  const first = recipient?.name?.trim().split(/\s+/).find((w) => !/^(?:mr|ms|mrs|dr)\.?$/i.test(w)) ?? null;
  const credential = nebosh ? "NEBOSH IGC" : otherCerts[0] ?? null;
  const background = [position, credential ? `with ${credential}` : null, sectors[0] ? `in ${sectors[0]}` : null].filter(Boolean).join(" ");
  const variants = [
    `Hello ${first ?? "there"}, I've applied for the ${job.title} role${at}. I'm ${background ? `${/^[aeiou]/i.test(background) ? "an" : "a"} ${background}` : "an HSE professional"}. I'd be glad to share my CV. Portfolio: ${portfolio}${name ? ` – ${name}` : ""}`,
    `Hi ${first ?? "there"}, I saw the ${job.title} opening${at} and have applied. ${background ? `I work as ${/^[aeiou]/i.test(background) ? "an" : "a"} ${background}.` : ""} Happy to send my CV. ${portfolio}${name ? ` – ${name}` : ""}`,
    `Hello ${first ?? "there"}, I'm interested in the ${job.title} role${at} and have sent my application. ${background ? `Background: ${background}.` : ""} Portfolio: ${portfolio}${name ? ` – ${name}` : ""}`,
  ];
  let recruiterMessage = variants[v].replace(/\s{2,}/g, " ").trim();
  if (recruiterMessage.length > 300) recruiterMessage = variants[0].replace(/ I'd be glad to share my CV\./, "").replace(/\s{2,}/g, " ").slice(0, 300);

  return {
    coverLetter: letter.join("\n"),
    emailSubject: email.subject,
    emailBody: email.body,
    recruiterMessage,
    cv: recommendCv(docs, match.suggestedCv),
    cautions: [...cautions, ...email.warnings.filter((w) => !cautions.includes(w))],
    evidence,
  };
}
