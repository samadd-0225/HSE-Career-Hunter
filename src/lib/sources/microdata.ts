/**
 * schema.org JobPosting written as HTML microdata (itemprop="…") instead of
 * JSON-LD. SAP SuccessFactors career sites publish their jobs this way
 * (checked 2026-12-28 on careers.acwapower.com, jobs.alfanar.com,
 * careers.ke.com.pk and thrivecareers.fluor.com).
 * Returns the same shape as a JSON-LD JobPosting.
 */
import { decodeEntities } from "./text";

const attr = (tag: string, name: string): string | null => {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i").exec(tag);
  return m ? decodeEntities(m[1] ?? m[2] ?? "") : null;
};

/** The HTML inside the element that opens at `start`, counting nested tags of the same name. */
function innerHtml(html: string, start: number, openTag: string): string {
  const name = /^<([a-z0-9]+)/i.exec(openTag)![1];
  const re = new RegExp(`<(/?)${name}\\b[^>]*>`, "gi");
  re.lastIndex = start + openTag.length;
  let depth = 1;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    depth += m[1] ? -1 : 1;
    if (depth === 0) return html.slice(start + openTag.length, m.index);
  }
  return html.slice(start + openTag.length, start + openTag.length + 40_000);
}

export function extractMicrodataPosting(html: string): Record<string, unknown> | null {
  if (!/schema\.org\/JobPosting/i.test(html)) return null;
  const props = new Map<string, string>();
  for (const m of html.matchAll(/<[a-z0-9]+\b[^>]*\sitemprop\s*=\s*["']([A-Za-z]+)["'][^>]*>/gi)) {
    if (props.has(m[1])) continue;
    const value = /^<meta/i.test(m[0]) ? attr(m[0], "content") : innerHtml(html, m.index, m[0]);
    if (value?.trim()) props.set(m[1], value.trim());
  }
  const title = props.get("title");
  if (!title) return null;
  let locality = props.get("addressLocality") ?? null;
  let country = props.get("addressCountry") ?? null;
  // Some sites give one line instead, e.g. "Riyadh, SA" or just "SA".
  const street = props.get("streetAddress");
  if (street && !country) {
    const parts = street.split(",").map((s) => s.trim()).filter(Boolean);
    // The country code comes last, or before a postcode.
    const at = parts.findLastIndex((p) => /^[A-Z]{2}$/.test(p));
    if (at >= 0) country = parts[at];
    locality ??= (at > 0 ? parts.slice(0, at) : at === 0 ? [] : parts).join(", ") || null;
  }
  return {
    "@type": "JobPosting",
    title,
    description: props.get("description") ?? null,
    datePosted: props.get("datePosted") ?? null,
    validThrough: props.get("validThrough") ?? null,
    employmentType: props.get("employmentType") ?? null,
    jobLocation: { "@type": "Place", address: { addressLocality: locality, addressRegion: props.get("addressRegion") ?? null, addressCountry: country } },
  };
}
