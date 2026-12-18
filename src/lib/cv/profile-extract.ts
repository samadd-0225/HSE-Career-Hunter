/**
 * Turns CV text into candidate-profile fields. Only what the CV actually
 * states is returned: a field the CV doesn't contain stays null or empty,
 * and nothing is guessed. Total years of experience is taken from an
 * explicit "N years of experience"; separately, hse_years_from_dates adds up
 * the CV's own dated HSE/EHS roles (nothing is assumed for undated roles).
 */
import { CERTIFICATIONS, INDUSTRY_BUCKETS, SKILL_CONCEPTS } from "../matching/taxonomy";
import { detectCertificationIds, detectConcepts } from "../matching/requirements";
import { detectCountryAndCity } from "../sources/text";
import type { CertificationEntry, EducationEntry, ExperienceEntry } from "../profile";

export interface CvProfile {
  full_name: string | null;
  email: string | null;
  phone: string | null;
  city: string | null;
  country: string | null;
  nationality: string | null;
  headline: string | null;
  current_position: string | null;
  organisation: string | null;
  professional_summary: string | null;
  linkedin_url: string | null;
  portfolio_url: string | null;
  total_experience_years: number | null;
  /** Sum of the dated HSE/EHS/safety/environment roles, in years (1 decimal, rounded down). */
  hse_years_from_dates: number | null;
  skills: string[];
  experience_areas: string[];
  sectors: string[];
  certifications: CertificationEntry[];
  education: EducationEntry[];
  experience: ExperienceEntry[];
}

type Section = "header" | "summary" | "experience" | "education" | "certifications" | "skills" | "other";

const HEADINGS: [Section, RegExp][] = [
  ["summary", /^(?:professional |career |personal |executive )?(?:summary|profile|objective|career objective|about(?: me)?|statement|overview)$/],
  ["experience", /^(?:(?:additional|other|previous|further) )?(?:professional |work |employment |career |relevant |industry )?(?:experience|history|employment|work history|employment history|experience history)$/],
  ["education", /^(?:education|academic(?: background| qualifications?| record)?|educational (?:background|qualifications?)|education (?:and|&) (?:training|qualifications))$/],
  ["certifications", /^(?:certifications?|certificates?|licen[cs]es?(?: (?:and|&) certifications?)?|certifications? (?:and|&) (?:training|licen[cs]es?|courses|professional development)|professional (?:certifications?|qualifications?|training|development)|training(?: (?:and|&) (?:certifications?|courses))?|courses|hse (?:certifications?|training))$/],
  ["skills", /^(?:(?:key|core|technical|professional|hse|relevant) )?(?:skills|competenc(?:ies|e)|expertise|strengths)(?: (?:and|&) (?:competencies|expertise|tools))?$|^areas of expertise$/],
  ["other", /^(?:languages?|projects?|key projects|references?|achievements?|awards?|interests|hobbies|personal (?:details|information|data)|contact(?: details| information)?|publications?|volunteer(?:ing)?(?: experience)?|declaration|memberships?|professional memberships?|activities|extra[- ]curricular(?: activities)?)$/],
];

const ROLE = /\b(?:engineer|officer|consultant|specialist|advis[eo]r|supervisor|coordinator|manager|intern|associate|assistant|inspector|lead|analyst|technician|executive|trainee|auditor|representative|head|director|developer|scientist|researcher|steward|controller|practitioner)\b/i;
const MONTH = "(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?";
const DATE = `(?:${MONTH}\\s*,?\\s*\\d{4}|\\d{1,2}[/.-]\\d{4}|\\d{4})`;
const RANGE = new RegExp(`(${DATE})\\s*(?:-|–|—|to|until|till)\\s*(${DATE}|present|current|now|ongoing|date|till date|to date)`, "i");
const BULLET = /^[•●▪◦■□➢➤►\-–*·o]\s+/;
const DEGREE_WORD = /\b(?:bachelor(?:'s)?|master(?:'s)?|doctorate|diploma|ph\.?\s?d|associate degree|intermediate|matriculation|a[- ]levels?|o[- ]levels?|hssc|sssc)\b/i;
const DEGREE_ABBR = /\b(?:BS|BE|MS|BSc|MSc|BEng|MEng|MBA|MPhil|BBA|B\.\s?S\.?c?|M\.\s?S\.?c?|B\.\s?E\.?|B\.?Tech|M\.?Tech|HSC|SSC|FSc)\b/;
const INSTITUTION = /\b(?:university|college|institute|school|academy|polytechnic)\b/i;
const URL_RE = /\bhttps?:\/\/[^\s)<>|,]+|\bwww\.[^\s)<>|,]+|\blinkedin\.com\/in\/[^\s)<>|,]+|\b[a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)*\.(?:vercel\.app|netlify\.app|github\.io|wixsite\.com|carrd\.co)(?:\/[^\s)<>|,]*)?/gi;
const GENERIC_SECTOR_TERMS = new Set(["plant", "energy", "utility", "utilities", "building", "civil", "contractor", "industrial", "grid", "advisory", "consulting", "consultancy"]);

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);
const stripBullet = (l: string) => l.replace(BULLET, "").trim();
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

function headingOf(line: string): Section | null {
  // "ADDITIONAL EXPERIENCE (FREELANCE & SECONDARY)" -> "additional experience"
  const l = line.replace(/[:：|]+\s*$/, "").replace(/\s*\([^)]*\)\s*$/, "").replace(/\s+/g, " ").trim().toLowerCase();
  if (l.length === 0 || l.length > 45) return null;
  for (const [section, re] of HEADINGS) if (re.test(l)) return section;
  return null;
}

function splitSections(lines: string[]): Record<Section, string[]> {
  const out: Record<Section, string[]> = { header: [], summary: [], experience: [], education: [], certifications: [], skills: [], other: [] };
  let current: Section = "header";
  for (const line of lines) {
    const h = headingOf(line);
    if (h) {
      current = h;
      continue;
    }
    out[current].push(line);
  }
  return out;
}

function titleCase(s: string): string {
  return s.toLowerCase().replace(/(^|[\s'-])([a-z])/g, (_, a, b) => a + b.toUpperCase());
}

function findName(header: string[]): string | null {
  for (const raw of header.slice(0, 6)) {
    const line = raw.replace(/\s+/g, " ").trim();
    if (line.length < 4 || line.length > 50 || /[@\d/|:]/.test(line) || ROLE.test(line) || headingOf(line)) continue;
    const words = line.split(" ");
    if (words.length < 2 || words.length > 5) continue;
    if (!words.every((w) => /^[A-Za-z][A-Za-z.'-]*$/.test(w))) continue;
    const allCaps = line === line.toUpperCase();
    if (!allCaps && !words.every((w) => /^[A-Z]/.test(w))) continue;
    return allCaps ? titleCase(line) : line;
  }
  return null;
}

function findHeadline(header: string[], name: string | null): string | null {
  const start = name ? header.findIndex((l) => l.toLowerCase().includes(name.toLowerCase().split(" ")[0])) + 1 : 0;
  for (const raw of header.slice(Math.max(0, start), 8)) {
    const line = raw.replace(/\s+/g, " ").trim();
    if (!ROLE.test(line) || /@|https?:|www\.|\+?\d{6,}/.test(line) || RANGE.test(line)) continue;
    if (line.length > 140) continue;
    // A sentence ("EHS Engineer with 3 years...") is a summary, not a headline.
    if (/\b(?:with|have|has|am|years?|experience in)\b/i.test(line) && line.split(" ").length > 8) continue;
    return line.replace(/[.;]+$/, "");
  }
  return null;
}

function findLinks(text: string): { linkedin: string | null; portfolio: string | null } {
  const found = (text.match(URL_RE) ?? []).map((u) => u.replace(/[.,;:]+$/, ""));
  let linkedin: string | null = null;
  let portfolio: string | null = null;
  for (const u of found) {
    const full = /^https?:\/\//i.test(u) ? u : `https://${u}`;
    if (/linkedin\.com\/in\//i.test(full)) linkedin ??= full.replace(/^http:/i, "https:");
    else if (!/linkedin\.com|mailto:/i.test(full)) portfolio ??= full;
  }
  return { linkedin, portfolio };
}

function findLocation(header: string[]): { city: string | null; country: string | null } {
  for (const line of header.slice(0, 12)) {
    if (/@/.test(line) && !/[|,]/.test(line)) continue;
    const loc = detectCountryAndCity(line.replace(/\S+@\S+/g, " ").replace(URL_RE, " "));
    if (loc.country) return loc;
  }
  return { city: null, country: null };
}

function splitTitleOrg(text: string): { title: string; organisation: string | null } {
  const parts = text
    .split(/\s+\|\s+|\s+[–—-]\s+|\s+at\s+|\s*,\s+|\s+@\s+/i)
    .map((p) => p.replace(/^[\s|,–—-]+|[\s|,–—-]+$/g, "").trim())
    .filter(Boolean)
    // Drop parts that are only a place ("Riyadh", "Saudi Arabia").
    .filter((p) => !(p.split(" ").length <= 3 && detectCountryAndCity(p).country && !ROLE.test(p)));
  if (parts.length === 0) return { title: text.trim(), organisation: null };
  const titleIdx = Math.max(0, parts.findIndex((p) => ROLE.test(p)));
  const title = parts[titleIdx];
  const organisation = parts.find((_, i) => i !== titleIdx) ?? null;
  return { title, organisation };
}

function extractExperience(lines: string[]): { entries: ExperienceEntry[]; bodies: string[] } {
  const entries: ExperienceEntry[] = [];
  const bodies: string[] = [];
  const dateIdx = lines.map((l, i) => (RANGE.test(l) ? i : -1)).filter((i) => i >= 0);
  const used = new Set<number>();
  for (let k = 0; k < dateIdx.length; k++) {
    const i = dateIdx[k];
    const line = stripBullet(lines[i]);
    const m = RANGE.exec(line)!;
    const rest = line.replace(m[0], " ").replace(/\(\s*\)|\[\s*\]/g, " ").replace(/\s+/g, " ").replace(/^[\s|,–—:-]+|[\s|,–—:-]+$/g, "").trim();
    let header: { title: string; organisation: string | null } | null = null;
    if (rest && ROLE.test(rest)) header = splitTitleOrg(rest);
    // Title and employer are usually on the one or two lines just above the dates.
    // Lines that wrap the previous role's last bullet (lowercase start, ending in ".") are not titles.
    const above = [i - 1, i - 2].filter((j) => j >= 0 && !used.has(j) && !BULLET.test(lines[j]) && !RANGE.test(lines[j]) && lines[j].length <= 120 && !/^[a-z]/.test(lines[j]) && !/[.;]$/.test(lines[j]));
    if (!header) {
      const cand = above.map((j) => lines[j].trim());
      const roleLine = cand.find((c) => ROLE.test(c));
      if (roleLine) {
        const split = splitTitleOrg(roleLine);
        const other = rest || cand.find((c) => c !== roleLine && !ROLE.test(c)) || null;
        header = { title: split.title, organisation: split.organisation ?? (other ? splitTitleOrg(other).title : null) };
      }
    } else if (!header.organisation) {
      const other = above.map((j) => lines[j].trim()).find((c) => !ROLE.test(c));
      if (other) header.organisation = other;
    }
    if (!header) continue;
    above.forEach((j) => used.add(j));
    used.add(i);
    const next = dateIdx[k + 1] ?? lines.length;
    let bodyStart = i + 1;
    // Employer on the line(s) below "Title  Jan 2020 – Present", e.g.
    // "Acme Ltd – Site Projects (A, B,\nC) | City, Country". Joined until "|" or a bullet.
    if (!header.organisation && header.title && rest && bodyStart < next && !BULLET.test(lines[bodyStart])) {
      let orgText = lines[bodyStart];
      let j = bodyStart + 1;
      while (!orgText.includes("|") && j < next && j <= bodyStart + 2 && !BULLET.test(lines[j]) && orgText.length < 200) {
        orgText += ` ${lines[j]}`;
        j++;
      }
      if (orgText.includes("|") || j === bodyStart + 1) {
        const org = orgText
          .split(/\s+\|\s+/)[0]
          .replace(/\s*\([^)]*\)?\s*$/, "") // drop a trailing "(project list…)"
          .trim();
        if (org && !ROLE.test(org) && org.length <= 150) {
          header.organisation = org;
          bodyStart = j;
        }
      }
    }
    const body: string[] = [];
    for (let j = bodyStart; j < next; j++) {
      // Stop at the next entry's title lines (they sit just above its dates).
      if (j >= next - 2 && !BULLET.test(lines[j]) && ROLE.test(lines[j]) && lines[j].length <= 120) break;
      // A line without a bullet continues the previous point (PDF line wrap).
      // Also when the previous point hasn't ended its sentence ("…reporting and SEPA" / "Quarterly and Annual…").
      if (body.length && !BULLET.test(lines[j]) && (/^[a-z(]/.test(lines[j]) || (!/[.!?:]$/.test(body[body.length - 1]) && body[body.length - 1].length > 40))) body[body.length - 1] += ` ${lines[j]}`;
      else body.push(stripBullet(lines[j]));
    }
    const end = /present|current|now|ongoing|date/i.test(m[2]) ? "Present" : m[2];
    entries.push({
      title: clip(header.title, 150),
      organisation: header.organisation ? clip(header.organisation, 150) : null,
      start: m[1],
      end,
      summary: body.length ? clip(body.map((b) => b.replace(/[.;]+$/, "")).join("; "), 2500) : null,
    });
    bodies.push(body.join("\n"));
  }
  return { entries: entries.slice(0, 15), bodies };
}

function extractEducation(lines: string[]): EducationEntry[] {
  const out: EducationEntry[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = stripBullet(lines[i]);
    if (!(DEGREE_WORD.test(line) || DEGREE_ABBR.test(line)) || line.length > 200) continue;
    const parts = line.split(/\s+\|\s+|\s+[–—-]\s+|\s*,\s+/).map((p) => p.trim()).filter(Boolean);
    const degreePart = parts.find((p) => DEGREE_WORD.test(p) || DEGREE_ABBR.test(p)) ?? line;
    const degree = degreePart.replace(/\(?\b(19|20)\d{2}\b\)?/g, "").replace(/\s+/g, " ").trim();
    let institution = parts.find((p) => INSTITUTION.test(p) && p !== degreePart) ?? null;
    const neighbours = [lines[i + 1], lines[i - 1]].filter((l): l is string => !!l && !DEGREE_WORD.test(l) && !DEGREE_ABBR.test(l));
    institution ??= neighbours.find((l) => INSTITUTION.test(l))?.trim() ?? null;
    const yearSrc = [line, ...neighbours.slice(0, 1)].join(" ");
    const years = yearSrc.match(/\b(?:19|20)\d{2}\b/g);
    const field = (/\bin\s+([A-Z][A-Za-z &]+)$/.exec(degree)?.[1] ?? degree.replace(DEGREE_ABBR, "").replace(DEGREE_WORD, "").replace(/^\s*(?:of|in|\(|\.)\s*/i, "").replace(/[()]/g, "").trim()) || null;
    out.push({
      degree: clip(degree, 150),
      field: field && field.length >= 3 && field !== degree ? clip(field, 120) : null,
      institution: institution ? clip(institution.replace(/\(?\b(19|20)\d{2}\b\)?/g, "").replace(/[\s,–—|-]+$/, "").trim(), 150) : null,
      year: years ? years[years.length - 1] : null,
    });
  }
  const seen = new Set<string>();
  return out.filter((e) => (seen.has(norm(e.degree)) ? false : (seen.add(norm(e.degree)), true))).slice(0, 8);
}

function extractCertifications(sectionLines: string[], fullText: string): CertificationEntry[] {
  const out: CertificationEntry[] = [];
  const coveredIds = new Set<string>();
  for (const raw of sectionLines) {
    const line = stripBullet(raw);
    if (line.length < 3 || line.length > 160 || headingOf(line)) continue;
    const inProgress = /\b(?:in progress|pursuing|ongoing|currently studying|expected)\b/i.test(line);
    const expired = /\bexpired\b/i.test(line);
    const year = line.match(/\b(?:19|20)\d{2}\b/g)?.pop() ?? null;
    const name = line.replace(/\(?\b(?:in progress|pursuing|ongoing|expired|expected)\b\)?/gi, "").replace(/[\s,–—|-]*\(?\b(?:19|20)\d{2}\b\)?\s*$/, "").replace(/\s+/g, " ").trim();
    if (!name) continue;
    // "Vivid Institute, Karachi" under a certificate is the provider, not a certificate.
    if (INSTITUTION.test(name) && detectCertificationIds(line).length === 0 && !/\b(?:certificat|diploma|licen[cs]e|course|award|level\s*\d)/i.test(name)) continue;
    detectCertificationIds(line).forEach((id) => coveredIds.add(id));
    out.push({ name: clip(name, 150), status: inProgress ? "in_progress" : expired ? "expired" : "obtained", year });
  }
  // Well-known certifications mentioned elsewhere in the CV (e.g. in the summary).
  for (const id of detectCertificationIds(fullText)) {
    if (coveredIds.has(id)) continue;
    const label = CERTIFICATIONS.find((c) => c.id === id)?.label;
    if (label) out.push({ name: label, status: "obtained", year: null });
  }
  const seen = new Set<string>();
  return out.filter((c) => (seen.has(norm(c.name)) ? false : (seen.add(norm(c.name)), true))).slice(0, 25);
}

function extractSkillItems(lines: string[]): string[] {
  const items: string[] = [];
  for (const raw of lines) {
    // "Technical: A, B" → "A, B"
    const line = stripBullet(raw).replace(/^[A-Za-z &/]{2,30}:\s+/, "");
    for (const part of line.split(/\s*[,;|•·●▪]\s*|\s{2,}/)) {
      const p = part.replace(/^[\s.-]+|[\s.]+$/g, "").trim();
      if (p.length >= 2 && p.length <= 60 && p.split(" ").length <= 7 && !/[@]/.test(p)) items.push(p);
    }
  }
  return items;
}

function uniqCi(values: string[], max: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of values) {
    const k = norm(v);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(v);
  }
  return out.slice(0, max);
}

const HSE_ROLE = /\b(?:hse|ehs|she|hsse|qhse|hseq|safety|environment(?:al)?|health|e&s|esg|sustainability|fire|loss prevention)\b/i;
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** "Jul 2025" / "07/2025" / "2025" -> months since year 0 (a bare year counts from January). */
function monthIndex(d: string): number | null {
  const s = d.trim().toLowerCase();
  const my = /^([a-z]+)\.?\s*,?\s*(\d{4})$/.exec(s);
  if (my) {
    const m = MONTHS.indexOf(my[1].slice(0, 3));
    return m >= 0 ? Number(my[2]) * 12 + m : null;
  }
  const num = /^(\d{1,2})[/.-](\d{4})$/.exec(s);
  if (num) return Number(num[2]) * 12 + Math.min(11, Math.max(0, Number(num[1]) - 1));
  if (/^\d{4}$/.test(s)) return Number(s) * 12;
  return null;
}

/** Adds up dated HSE roles (overlaps counted once). Undated roles add nothing. */
export function hseYearsFromRoles(roles: ExperienceEntry[], now: Date = new Date()): number | null {
  const nowIdx = now.getUTCFullYear() * 12 + now.getUTCMonth();
  const months = new Set<number>();
  for (const r of roles) {
    if (!HSE_ROLE.test(r.title)) continue;
    const start = r.start ? monthIndex(r.start) : null;
    const end = r.end === "Present" ? nowIdx : r.end ? monthIndex(r.end) : null;
    if (start === null || end === null || end < start || end > nowIdx) continue;
    // Inclusive of both months, like a CV reads ("Jul 2025 – Present").
    for (let m = start; m <= end; m++) months.add(m);
  }
  if (months.size === 0) return null;
  return Math.floor((months.size / 12) * 10) / 10;
}

export function extractProfileFromCv(raw: string, now: Date = new Date()): CvProfile {
  const text = raw.replace(/\u0000/g, "").replace(/\r/g, "").replace(/[ \t]+/g, " ");
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  const sections = splitSections(lines);
  const header = sections.header;

  const full_name = findName(header);
  const email = (text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0] ?? null)?.toLowerCase() ?? null;
  const phone = text.match(/(?:\+|00)\d{1,3}[\s-]?\(?\d{1,4}\)?(?:[\s-]?\d{2,4}){2,4}|\b03\d{2}[\s-]?\d{7}\b/)?.[0]?.trim() ?? null;
  const { linkedin, portfolio } = findLinks(text);
  const { city, country } = findLocation(header);
  const nationalityMatch = /\bnationality\s*[:\-–]\s*([A-Za-z][A-Za-z ]{2,30}?)(?:\s*(?:[|,;]|$|\n))/im.exec(text);
  const headline = findHeadline(header, full_name);

  let summary = sections.summary.map(stripBullet).join(" ").trim();
  if (!summary) {
    // No "Summary" heading: use sentence-like lines in the header block.
    summary = header
      .filter((l) => l.length >= 60 && !/@|https?:|www\./.test(l) && !RANGE.test(l))
      .join(" ")
      .trim();
  }

  const { entries: experience, bodies: experienceBodies } = extractExperience(sections.experience.length ? sections.experience : lines);
  const current = experience.find((e) => e.end === "Present") ?? null;
  const education = extractEducation(sections.education.length ? sections.education : lines);
  const certifications = extractCertifications(sections.certifications, text);

  // Skills are detected in what the candidate wrote about their work, not in
  // employer names ("HESS Sustainability Consultancy" is not an ESG skill).
  const conceptText = sections.experience.length
    ? [summary, ...sections.skills, ...sections.certifications, ...experienceBodies].join("\n")
    : text;
  const concepts = detectConcepts(conceptText);
  const label = (id: string) => SKILL_CONCEPTS.find((c) => c.id === id)?.label ?? id;
  const skills = uniqCi([...extractSkillItems(sections.skills), ...concepts.technical.map(label)], 50);
  const experience_areas = uniqCi(concepts.responsibility.map(label), 30);

  const lower = ` ${text.toLowerCase().replace(/[^a-z0-9&\s]/g, " ").replace(/\s+/g, " ")} `;
  const sectors = INDUSTRY_BUCKETS.filter((b) => b.terms.some((t) => !GENERIC_SECTOR_TERMS.has(t) && lower.includes(` ${t} `))).map((b) => b.label);

  const yearsMatch = text.match(/(\d{1,2})\+?\s*(?:years?|yrs?)\s+(?:of\s+)?(?:professional\s+|hse\s+|ehs\s+|industry\s+|progressive\s+|hands-on\s+)?experience/i);

  return {
    full_name,
    email,
    phone,
    city,
    country,
    nationality: nationalityMatch ? titleCase(nationalityMatch[1].trim()) : null,
    headline,
    current_position: current?.title ?? null,
    organisation: current?.organisation ?? null,
    professional_summary: summary ? clip(summary, 2000) : null,
    linkedin_url: linkedin,
    portfolio_url: portfolio,
    total_experience_years: yearsMatch ? parseInt(yearsMatch[1], 10) : null,
    hse_years_from_dates: hseYearsFromRoles(experience, now),
    skills,
    experience_areas,
    sectors,
    certifications,
    education,
    experience,
  };
}
