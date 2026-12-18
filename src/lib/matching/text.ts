/** Small text helpers shared by the parser and the matching engine. */

export function normaliseText(input: string): string {
  return input
    .normalize("NFKC")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u00a0/g, " ")
    .toLowerCase();
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const termRegexCache = new Map<string, RegExp>();

/** Case-insensitive whole-phrase match (letters/digits on either side break the match). */
export function termRegex(term: string): RegExp {
  let re = termRegexCache.get(term);
  if (!re) {
    const body = escapeRegExp(term.toLowerCase()).replace(/\s+/g, "[\\s\\-/]+");
    re = new RegExp(`(?<![a-z0-9])${body}(?![a-z0-9])`, "i");
    termRegexCache.set(term, re);
  }
  return re;
}

export function containsTerm(normalisedText: string, term: string): boolean {
  return termRegex(term).test(normalisedText);
}

export function containsAny(normalisedText: string, terms: string[]): boolean {
  return terms.some((t) => containsTerm(normalisedText, t));
}

/** Split text into sentence-ish chunks (lines, bullets and full stops). */
export function splitSentences(text: string): string[] {
  return text
    .split(/\n+|(?<=[.!?;])\s+|\s+[•●▪◦·]\s*|^\s*[-*•]\s+/m)
    .flatMap((s) => s.split(/\s[•●▪]\s/))
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

export function uniq<T>(items: T[]): T[] {
  return Array.from(new Set(items));
}

export function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}
