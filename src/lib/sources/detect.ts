/**
 * Works out how to read a company's jobs from what the owner typed: a careers
 * page address, a company name, or both ("Alfanar | https://jobs.alfanar.com").
 *
 *  - An address on a known job-board system (Greenhouse, Lever, Workable,
 *    Recruitee, SmartRecruiters) uses that system's public job API.
 *  - Any other address: the page is opened (if robots.txt allows) and checked
 *    for a link to one of those systems, then for structured job data on the
 *    page itself, and otherwise the site's sitemap is used (Workday,
 *    SuccessFactors, Oracle, Taleo and home-made sites).
 *  - A name alone is looked up on the job-board systems' public APIs, and only
 *    accepted when the board's own company name matches the name typed.
 * Nothing is guessed silently: every result says how it was found.
 */
import { baseUrl, fetchJson, fetchText, validatePublicUrl } from "./http";
import { robotsAllows } from "./robots";
import { cleanLine, decodeEntities } from "./text";
import { extractJobPostings } from "./providers/career-page";
import { BOARD_TOKEN_RE } from "./providers/greenhouse";
import { LEVER_SITE_RE } from "./providers/lever";
import { WORKABLE_ACCOUNT_RE } from "./providers/workable";
import { RECRUITEE_COMPANY_RE } from "./providers/recruitee";
import { SMARTRECRUITERS_COMPANY_RE } from "./providers/smartrecruiters";
import { oracleSiteFromUrl } from "./providers/oracle-cx";
import { manatalSlugFromUrl } from "./providers/manatal";
import { SELECTMINDS_HOST_RE } from "./providers/selectminds";
import { feedJobs, jobFeedLinksInHtml } from "./providers/json-feed";
import type { SourceConfig } from "./registry";

export interface CompanyLine {
  name: string | null;
  url: string | null;
}

/** "Alfanar | https://jobs.alfanar.com", "https://...", "Alfanar" -> parts. */
export function parseCompanyLine(line: string): CompanyLine | null {
  const t = line.trim().replace(/^[-*•\d.)\s]+/, "");
  if (!t) return null;
  const m = /(https?:\/\/[^\s|,;]+)/i.exec(t) ?? /\b((?:www\.|jobs\.|careers?\.)[a-z0-9.-]+\.[a-z]{2,}[^\s|,;]*)/i.exec(t);
  const url = m ? (m[1].startsWith("http") ? m[1] : `https://${m[1]}`).replace(/[).,]+$/, "") : null;
  const name = cleanLine(t.replace(m?.[0] ?? "", "").replace(/[|,;:–—-]+\s*$/, "").replace(/^\s*[|,;:–—-]+/, "")) ?? null;
  if (!url && !name) return null;
  return { name: name && name.length <= 120 ? name : name?.slice(0, 120) ?? null, url };
}

/** A known job-board system, read from its address. */
export function boardFromUrl(input: string, company?: string): SourceConfig | null {
  let u: URL;
  try {
    u = new URL(input);
  } catch {
    return null;
  }
  const host = u.hostname.toLowerCase();
  const first = u.pathname.split("/").filter(Boolean)[0] ?? "";
  const co = company ?? undefined;
  if ((host === "boards.greenhouse.io" || host === "job-boards.greenhouse.io" || host === "job-boards.eu.greenhouse.io") && BOARD_TOKEN_RE.test(first)) return { provider: "greenhouse", board_token: first, company: co };
  if (host === "boards-api.greenhouse.io") {
    const t = u.pathname.split("/").filter(Boolean)[2];
    if (t && BOARD_TOKEN_RE.test(t)) return { provider: "greenhouse", board_token: t, company: co };
  }
  if ((host === "jobs.lever.co" || host === "jobs.eu.lever.co") && LEVER_SITE_RE.test(first)) return { provider: "lever", site: first, region: host === "jobs.eu.lever.co" ? "eu" : "global", company: co };
  if (host === "apply.workable.com" && WORKABLE_ACCOUNT_RE.test(first) && first !== "api") return { provider: "workable", account: first, company: co };
  const wk = /^([a-z0-9][a-z0-9-]*)\.workable\.com$/.exec(host);
  if (wk && !["apply", "www", "jobs"].includes(wk[1])) return { provider: "workable", account: wk[1], company: co };
  const rc = /^([a-z0-9][a-z0-9-]*)\.recruitee\.com$/.exec(host);
  if (rc && RECRUITEE_COMPANY_RE.test(rc[1]) && rc[1] !== "www") return { provider: "recruitee", company_slug: rc[1], company: co };
  const oracle = oracleSiteFromUrl(input);
  if (oracle) return { provider: "oracle_cx", host: oracle.host, site: oracle.site, company: co };
  if ((host === "jobs.smartrecruiters.com" || host === "careers.smartrecruiters.com") && SMARTRECRUITERS_COMPANY_RE.test(first)) return { provider: "smartrecruiters", company_id: first, company: co };
  const manatal = manatalSlugFromUrl(input);
  if (manatal) return { provider: "manatal", slug: manatal, company: co };
  if (SELECTMINDS_HOST_RE.test(host)) return { provider: "selectminds", host, company: co };
  return null;
}

/** Links on a careers page that point at a known job-board system. */
export function boardLinksInHtml(html: string): string[] {
  const out: string[] = [];
  const re = /(?:href|src|data-url)\s*=\s*["']([^"']+)["']/gi;
  for (const m of html.matchAll(re)) {
    const href = decodeEntities(m[1]);
    if (/greenhouse\.io|lever\.co|workable\.com\/(?!candidate-privacy)|[a-z0-9-]\.workable\.com|recruitee\.com|smartrecruiters\.com|careers-page\.com\/[a-z0-9]|selectminds\.com|oraclecloud\.com\/hcmUI\/CandidateExperience/i.test(href) && /^https?:\/\//i.test(href)) out.push(href);
    if (out.length > 50) break;
  }
  return out;
}

function pageTitle(html: string): string | null {
  const og = /<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']+)["']/i.exec(html)?.[1];
  const title = /<title[^>]*>([^<]{1,200})<\/title>/i.exec(html)?.[1];
  const t = cleanLine(decodeEntities(og ?? title ?? ""));
  return t ? t.replace(/\s*[|–—-]\s*(?:careers?|jobs|job search|home).*$/i, "").slice(0, 80) || null : null;
}

export type Detection =
  | { ok: true; config: SourceConfig; how: string }
  | { ok: false; reason: string };

/** From a careers page address. */
export async function detectFromUrl(input: string, company: string | null): Promise<Detection> {
  const v = validatePublicUrl(input);
  if (!v.ok) return { ok: false, reason: v.error };
  const direct = boardFromUrl(v.url.toString(), company ?? undefined);
  if (direct) return { ok: true, config: direct, how: `job board on ${v.url.hostname}` };
  if (!(await robotsAllows(v.url))) return { ok: false, reason: `${v.url.hostname} doesn't allow automated reading (robots.txt), so it can't be added. Set a job alert on the site instead.` };
  let html = "";
  let finalUrl = v.url.toString();
  try {
    const res = await fetchText(v.url.toString(), { label: v.url.hostname, attempts: 2, headers: { Accept: "text/html,application/xhtml+xml" } });
    if (res.status === 403 && /cloudflare|attention required|access denied|captcha/i.test(res.text.slice(0, 5000)))
      return { ok: false, reason: `${v.url.hostname} blocks automated reading, so the app can't read it. Set a job alert on the site instead, sent to your Gmail.` };
    if (res.status >= 400) return { ok: false, reason: `${v.url.hostname} answered HTTP ${res.status}. Check the address.` };
    html = res.text;
    finalUrl = res.url ?? v.url.toString();
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : `${v.url.hostname} could not be opened.` };
  }
  const name = company ?? pageTitle(html);
  for (const link of boardLinksInHtml(html)) {
    const board = boardFromUrl(link, name ?? undefined);
    if (board) return { ok: true, config: board, how: `the careers page links to its job board (${new URL(link).hostname})` };
  }
  // A jobs page that loads its whole job list from one JSON file on the same site.
  for (const feed of jobFeedLinksInHtml(html, finalUrl)) {
    try {
      const fv = validatePublicUrl(feed);
      if (!fv.ok || !(await robotsAllows(fv.url))) continue;
      const jobs = feedJobs(await fetchJson<unknown>(fv.url.toString(), { label: fv.url.hostname, attempts: 1, timeoutMs: 10_000, maxBytes: 10 * 1024 * 1024 }));
      if (jobs) return { ok: true, config: { provider: "json_feed", url: fv.url.toString(), company: name ?? undefined }, how: "the jobs page loads its job list from one file, which the app reads" };
    } catch {
      // Not a job list; keep looking.
    }
  }
  if (extractJobPostings(html).length > 0) return { ok: true, config: { provider: "career_page", url: v.url.toString(), company: name ?? undefined }, how: "the page publishes structured job data" };
  // Keep a company path (multi-brand or shared career hosts); drop search pages and query strings.
  let path = v.url.pathname.split(/\/(?:search|jobs?|go|job-invite)(?:\/|$)/i)[0];
  if (/\.[a-z0-9]+$/i.test(path)) path = path.replace(/[^/]*$/, "");
  if (!path.endsWith("/")) path += "/";
  return { ok: true, config: { provider: "career_site", url: `${v.url.origin}${path}`, company: name ?? undefined }, how: "read through the site's sitemap and job pages" };
}

/** Lower-case letters and digits only, without company suffixes. */
export function normName(s: string): string {
  return s
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/\b(?:company|co|ltd|limited|llc|l\.l\.c|plc|inc|group|holding|holdings|est|establishment|wll|w\.l\.l|spc|fze|fzco|pjsc|psc|jsc|saudi arabia|ksa|uae|careers?|jobs)\b/g, " ")
    .replace(/[^a-z0-9]+/g, "");
}

export function namesMatch(typed: string, found: string | null | undefined): boolean {
  if (!found) return false;
  const a = normName(typed);
  const b = normName(found);
  if (!a || !b) return false;
  return a === b || (a.length >= 5 && b.startsWith(a)) || (b.length >= 5 && a.startsWith(b));
}

export function slugCandidates(name: string): string[] {
  const base = name.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9\s-]/g, " ").trim();
  const words = base.split(/\s+/).filter(Boolean);
  const out = [words.join(""), words.join("-"), words[0]].filter((s) => s && s.length >= 3);
  return [...new Set(out)].slice(0, 3);
}

/** From a company name: public job-board APIs, accepted only when the board's company name matches. */
export async function detectFromName(name: string): Promise<Detection> {
  const tries = slugCandidates(name);
  for (const slug of tries) {
    const attempts: (() => Promise<Detection | null>)[] = [
      async () => {
        const r = await fetchJson<{ name?: string }>(`${baseUrl("GREENHOUSE_BASE_URL", "https://boards-api.greenhouse.io")}/v1/boards/${encodeURIComponent(slug)}`, { label: "Greenhouse", attempts: 1, timeoutMs: 8000 });
        return namesMatch(name, r.name) ? { ok: true, config: { provider: "greenhouse", board_token: slug, company: name }, how: `found on Greenhouse as "${r.name}"` } : null;
      },
      async () => {
        const r = await fetchJson<{ name?: string }>(`${baseUrl("WORKABLE_BASE_URL", "https://apply.workable.com")}/api/v1/widget/accounts/${encodeURIComponent(slug)}`, { label: "Workable", attempts: 1, timeoutMs: 8000 });
        return namesMatch(name, r.name) ? { ok: true, config: { provider: "workable", account: slug, company: name }, how: `found on Workable as "${r.name}"` } : null;
      },
      async () => {
        const r = await fetchJson<{ offers?: { company_name?: string }[] }>(`${baseUrl("RECRUITEE_BASE_URL", "") ? `${baseUrl("RECRUITEE_BASE_URL", "")}/${encodeURIComponent(slug)}` : `https://${encodeURIComponent(slug)}.recruitee.com`}/api/offers/`, { label: "Recruitee", attempts: 1, timeoutMs: 8000 });
        const n = r.offers?.[0]?.company_name;
        return namesMatch(name, n) ? { ok: true, config: { provider: "recruitee", company_slug: slug, company: name }, how: `found on Recruitee as "${n}"` } : null;
      },
      async () => {
        const r = await fetchJson<{ content?: { company?: { name?: string } }[] }>(`${baseUrl("SMARTRECRUITERS_BASE_URL", "https://api.smartrecruiters.com")}/v1/companies/${encodeURIComponent(slug)}/postings?limit=1`, { label: "SmartRecruiters", attempts: 1, timeoutMs: 8000 });
        const n = r.content?.[0]?.company?.name;
        return namesMatch(name, n) ? { ok: true, config: { provider: "smartrecruiters", company_id: slug, company: name }, how: `found on SmartRecruiters as "${n}"` } : null;
      },
    ];
    for (const a of attempts) {
      try {
        const d = await a();
        if (d) return d;
      } catch {
        // Not on that system under this name; try the next.
      }
    }
  }
  return { ok: false, reason: `"${name}" wasn't found on Greenhouse, Workable, Recruitee or SmartRecruiters under that name. Paste the company's careers page address instead (for example from the "Careers" link on its website).` };
}

export async function detectCompany(line: CompanyLine): Promise<Detection> {
  return line.url ? detectFromUrl(line.url, line.name) : detectFromName(line.name!);
}
