/**
 * One-click LinkedIn job searches the user opens in their own browser
 * (signed in as themselves). The app never opens or reads these pages.
 * f_TPR=r604800 is LinkedIn's "Past week" filter and sortBy=DD is "Most recent",
 * the same parameters LinkedIn's own search page puts in its address.
 */
export interface LinkedInSearchLink {
  label: string;
  url: string;
}

export const LINKEDIN_PAST_WEEK = "r604800";

export function linkedInSearchUrl(keyword: string, location: string | null): string {
  const p = new URLSearchParams({ keywords: keyword.trim(), f_TPR: LINKEDIN_PAST_WEEK, sortBy: "DD" });
  if (location?.trim()) p.set("location", location.trim());
  return `https://www.linkedin.com/jobs/search/?${p.toString()}`;
}

/** Title x country links, best titles and countries first, capped so the list stays short. */
export function linkedInSearchLinks(keywords: string[], countries: string[], max = 9): LinkedInSearchLink[] {
  const titles = [...new Set(keywords.map((k) => k.trim()).filter(Boolean))].slice(0, 3);
  const places: (string | null)[] = countries.length ? [...new Set(countries.map((c) => c.trim()).filter(Boolean))].slice(0, 3) : [null];
  const out: LinkedInSearchLink[] = [];
  for (const place of places) {
    for (const t of titles) {
      if (out.length >= max) return out;
      out.push({ label: place ? `${t} · ${place}` : t, url: linkedInSearchUrl(t, place) });
    }
  }
  return out;
}
