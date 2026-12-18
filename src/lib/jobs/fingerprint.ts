import { createHash } from "node:crypto";

/** Canonical form of a job URL used for duplicate detection. */
export function canonicaliseUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url.trim());
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    u.hash = "";
    const drop = [...u.searchParams.keys()].filter((k) => /^(utm_|ref|refid|trk|tracking|src|source|fbclid|gclid|mc_)/i.test(k));
    drop.forEach((k) => u.searchParams.delete(k));
    u.hostname = u.hostname.toLowerCase().replace(/^www\./, "");
    u.protocol = "https:";
    if (u.pathname.length > 1 && u.pathname.endsWith("/")) u.pathname = u.pathname.replace(/\/+$/, "");
    let s = u.toString();
    if (s.endsWith("/")) s = s.slice(0, -1);
    return s;
  } catch {
    return null;
  }
}

/** Normalised text fingerprint (secondary duplicate check). */
export function contentFingerprint(parts: (string | null | undefined)[]): string {
  const norm = parts
    .map((p) => (p ?? "").toLowerCase().replace(/https?:\/\/\S+/g, "").replace(/[^a-z0-9]+/g, " ").trim())
    .join("|");
  return createHash("sha256").update(norm).digest("hex");
}
