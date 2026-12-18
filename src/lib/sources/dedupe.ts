/**
 * Duplicate detection, in the order the brief asks for:
 *   1. same source + source job id
 *   2. same canonical URL
 *   3. same employer + title + location (all three present)
 *   4. same text fingerprint
 * Steps 3 and 4 never merge two jobs that the same source lists under
 * different ids: those are genuinely different vacancies.
 */
import { canonicaliseUrl, contentFingerprint } from "@/lib/jobs/fingerprint";
import type { NormalisedJob } from "./types";

export interface ExistingJobKey {
  id: string;
  source_name: string;
  source_job_id: string | null;
  canonical_url: string | null;
  company: string | null;
  title: string;
  location: string | null;
  content_hash: string | null;
  sources?: ProvenanceEntry[] | null;
}

export interface ProvenanceEntry {
  source_name: string;
  source_job_id: string | null;
  job_url: string | null;
  source_id?: string | null;
  first_seen_at: string;
}

export type DuplicateReason = "source_id" | "canonical_url" | "employer_title_location" | "text_fingerprint";

const norm = (s: string | null | undefined) =>
  (s ?? "")
    .toLowerCase()
    .replace(/\b(ltd|llc|inc|plc|co|company|limited|corp|corporation|gmbh|wll|fze|fzco)\b\.?/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

export function employerTitleLocationKey(company: string | null, title: string, location: string | null): string | null {
  const c = norm(company);
  const t = norm(title);
  const l = norm(location);
  return c && t && l ? `${c}|${t}|${l}` : null;
}

/** Description-based fingerprint; the first 4,000 characters are enough and stable across sources. */
export function jobFingerprint(job: Pick<NormalisedJob, "company" | "title" | "location" | "description">): string {
  return contentFingerprint([job.company, job.title, job.location, job.description.slice(0, 4000)]);
}

export class DuplicateIndex {
  private bySource = new Map<string, ExistingJobKey>();
  private byUrl = new Map<string, ExistingJobKey>();
  private byEtl = new Map<string, ExistingJobKey[]>();
  private byHash = new Map<string, ExistingJobKey[]>();

  constructor(rows: ExistingJobKey[] = []) {
    rows.forEach((r) => this.add(r));
  }

  add(r: ExistingJobKey): void {
    if (r.source_job_id) this.bySource.set(`${r.source_name}|${r.source_job_id}`, r);
    for (const p of r.sources ?? []) if (p.source_job_id) this.bySource.set(`${p.source_name}|${p.source_job_id}`, r);
    if (r.canonical_url) this.byUrl.set(r.canonical_url, r);
    const etl = employerTitleLocationKey(r.company, r.title, r.location);
    if (etl) this.byEtl.set(etl, [...(this.byEtl.get(etl) ?? []), r]);
    if (r.content_hash) this.byHash.set(r.content_hash, [...(this.byHash.get(r.content_hash) ?? []), r]);
  }

  /** A job from the same source with a different id is a different vacancy. */
  private conflicts(existing: ExistingJobKey, job: NormalisedJob): boolean {
    if (!job.sourceJobId) return false;
    const ids = [{ s: existing.source_name, id: existing.source_job_id }, ...(existing.sources ?? []).map((p) => ({ s: p.source_name, id: p.source_job_id }))];
    return ids.some((x) => x.s === job.sourceName && x.id && x.id !== job.sourceJobId);
  }

  /** True when another (different) vacancy already uses this fingerprint or URL. */
  hashTaken(hash: string): boolean {
    return (this.byHash.get(hash) ?? []).length > 0;
  }

  urlTaken(url: string | null): boolean {
    return url !== null && this.byUrl.has(url);
  }

  find(job: NormalisedJob, hash: string): { existing: ExistingJobKey; reason: DuplicateReason } | null {
    if (job.sourceJobId) {
      const hit = this.bySource.get(`${job.sourceName}|${job.sourceJobId}`);
      if (hit) return { existing: hit, reason: "source_id" };
    }
    const url = canonicaliseUrl(job.jobUrl);
    if (url) {
      const hit = this.byUrl.get(url);
      if (hit) return { existing: hit, reason: "canonical_url" };
    }
    const etl = employerTitleLocationKey(job.company, job.title, job.location);
    if (etl) {
      const hit = (this.byEtl.get(etl) ?? []).find((e) => !this.conflicts(e, job));
      if (hit) return { existing: hit, reason: "employer_title_location" };
    }
    const hit = (this.byHash.get(hash) ?? []).find((e) => !this.conflicts(e, job));
    if (hit) return { existing: hit, reason: "text_fingerprint" };
    return null;
  }
}
