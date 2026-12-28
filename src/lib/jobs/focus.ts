/**
 * What the owner sees first: jobs in their top target countries, best score
 * first, and no single employer filling the list (Sam, 2026-12-28).
 */
import { companyKey } from "./apply";

/** The first countries in "Target countries" are the focus. */
export const FOCUS_COUNTRIES = 3;
/** Jobs of one company shown before the rest are folded away. */
export const MAX_PER_COMPANY = 3;

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** 0 = a focus country, 1 = another target country, 2 = elsewhere or not stated. */
export function focusRank(country: string | null, preferred: string[]): 0 | 1 | 2 {
  const i = country ? preferred.findIndex((p) => same(p, country)) : -1;
  return i < 0 ? 2 : i < FOCUS_COUNTRIES ? 0 : 1;
}

export function byFocusThenScore<T extends { country: string | null }>(jobs: T[], preferred: string[], score: (j: T) => number): T[] {
  return [...jobs].sort((a, b) => focusRank(a.country, preferred) - focusRank(b.country, preferred) || score(b) - score(a));
}

/** Keeps the first `max` jobs of each company (in list order) and counts the rest. */
export function limitPerCompany<T extends { company: string | null }>(jobs: T[], max = MAX_PER_COMPANY): { shown: T[]; more: { company: string; count: number }[] } {
  const seen = new Map<string, number>();
  const more = new Map<string, { company: string; count: number }>();
  const shown = jobs.filter((j) => {
    const key = companyKey(j.company);
    if (!key) return true;
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    if (n <= max) return true;
    more.set(key, { company: more.get(key)?.company ?? j.company!, count: n - max });
    return false;
  });
  return { shown, more: [...more.values()].sort((a, b) => b.count - a.count) };
}
