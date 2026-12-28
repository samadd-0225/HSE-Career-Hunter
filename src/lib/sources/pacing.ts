/**
 * Spreads each API key's daily requests over the whole day. Several sources can
 * share one key (the UAE Jooble key also searches Qatar, Oman, Kuwait and
 * Bahrain), so the budget belongs to the key, not to the source.
 */
import type { SourceConfig } from "./registry";

/** The daily-limit bucket a source counts against; null when it has no daily limit. */
export function quotaBucket(config: SourceConfig): string | null {
  if (config.provider === "jooble") return `jooble:${config.region.toLowerCase()}`;
  return config.provider === "adzuna" ? "adzuna" : null;
}

/**
 * Requests a scheduled run may use now: the day's share up to the next run,
 * minus what is already used. Works however often the runs really happen.
 */
export function scheduledAllowance(limit: number, used: number, intervalMinutes: number, now = new Date()): number {
  const minutes = now.getUTCHours() * 60 + now.getUTCMinutes();
  const share = Math.min(1, (minutes + intervalMinutes) / 1440);
  return Math.max(0, Math.floor(limit * share) - used);
}

/** One source's part of the allowance when others on the same key still wait; 0 = its turn comes in a later run. */
export function sourceShare(allowance: number, sourcesLeft: number, maxPerSource: number): number {
  return Math.min(maxPerSource, Math.ceil(allowance / Math.max(1, sourcesLeft)));
}
