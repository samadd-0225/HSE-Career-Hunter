/**
 * Outbound HTTP for job sources: timeouts, bounded retries with backoff,
 * response size limits and basic SSRF protection for user-supplied URLs.
 *
 * Nothing here logs request URLs, because some APIs (Jooble, Adzuna) carry
 * the API key in the URL.
 */
import { ProviderError } from "./types";

export const USER_AGENT = "HSECareerHunter/1.0 (personal job search; respects robots.txt)";
const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_MAX_BYTES = 5 * 1024 * 1024;

export interface FetchOptions {
  method?: "GET" | "POST";
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
  /** Total attempts including the first one. */
  attempts?: number;
  maxBytes?: number;
  /** Short label used in error messages instead of the URL. */
  label: string;
}

/**
 * Test hook: when ALLOW_SOURCE_BASE_URL_OVERRIDE=true, providers read
 * *_BASE_URL env vars and local/http addresses are allowed, so the whole
 * pipeline can be exercised against a local mock server. Never set it in
 * production.
 */
export function overridesAllowed(): boolean {
  return process.env.ALLOW_SOURCE_BASE_URL_OVERRIDE === "true";
}

export function baseUrl(envName: string, fallback: string): string {
  const v = process.env[envName];
  return overridesAllowed() && v ? v.replace(/\/+$/, "") : fallback;
}

const PRIVATE_HOST = /^(localhost|.*\.localhost|.*\.local|.*\.internal|0\.0\.0\.0|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|169\.254\.\d+\.\d+|\[?::1\]?|\[?f[cd][0-9a-f]{2}:.*|\[?fe80:.*)$/i;

/**
 * Validates a URL a person typed in (RSS feed, career page, saved search).
 * Returns the normalised URL or an error message.
 */
export function validatePublicUrl(input: string): { ok: true; url: URL } | { ok: false; error: string } {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return { ok: false, error: "That is not a valid web address." };
  }
  const local = overridesAllowed();
  if (url.protocol !== "https:" && !(local && url.protocol === "http:")) return { ok: false, error: "Use an https:// address." };
  if (url.username || url.password) return { ok: false, error: "Addresses with a user name or password are not allowed." };
  if (!local && PRIVATE_HOST.test(url.hostname)) return { ok: false, error: "Private or local network addresses are not allowed." };
  if (!local && url.port && url.port !== "443") return { ok: false, error: "Only the standard https port is allowed." };
  return { ok: true, url };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function retryAfterMs(res: Response): number | null {
  const h = res.headers.get("retry-after");
  if (!h) return null;
  const secs = Number(h);
  if (Number.isFinite(secs)) return secs * 1000;
  const at = Date.parse(h);
  return Number.isFinite(at) ? Math.max(0, at - Date.now()) : null;
}

async function readCapped(res: Response, maxBytes: number, label: string): Promise<string> {
  const declared = Number(res.headers.get("content-length") ?? "0");
  if (declared > maxBytes) throw new ProviderError("invalid_response", `${label}: response too large (${declared} bytes).`);
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new ProviderError("invalid_response", `${label}: response larger than ${Math.round(maxBytes / 1024 / 1024)} MB.`);
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

/** Fetches text with timeout, retries on network errors, 429 and 5xx, and a size cap. */
export async function fetchText(url: string, opts: FetchOptions): Promise<{ status: number; text: string; headers: Headers; url?: string }> {
  const attempts = Math.max(1, opts.attempts ?? 3);
  const maxBytes = opts.maxBytes ?? DEFAULT_MAX_BYTES;
  let lastError: ProviderError | null = null;

  for (let attempt = 1; attempt <= attempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    try {
      const res = await fetch(url, {
        method: opts.method ?? "GET",
        headers: { "User-Agent": USER_AGENT, ...opts.headers },
        body: opts.body,
        signal: controller.signal,
        redirect: "follow",
        cache: "no-store",
      });
      if (res.status === 429 || res.status >= 500) {
        const wait = res.status === 429 ? retryAfterMs(res) : null;
        lastError = new ProviderError(res.status === 429 ? "rate_limited" : "http", `${opts.label}: HTTP ${res.status}${res.status === 429 ? " (rate limited)" : ""}.`, res.status);
        await res.body?.cancel();
        // Don't wait longer than 20 s for a Retry-After; report instead.
        if (attempt < attempts && (wait === null || wait <= 20_000)) {
          await sleep(wait ?? 500 * 2 ** (attempt - 1));
          continue;
        }
        throw lastError;
      }
      const text = await readCapped(res, maxBytes, opts.label);
      return { status: res.status, text, headers: res.headers, url: res.url || undefined };
    } catch (err) {
      if (err instanceof ProviderError) throw err;
      const aborted = err instanceof Error && err.name === "AbortError";
      lastError = new ProviderError(aborted ? "timeout" : "network", `${opts.label}: ${aborted ? "timed out" : "could not connect"}.`);
      if (attempt < attempts) {
        await sleep(500 * 2 ** (attempt - 1));
        continue;
      }
      throw lastError;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError ?? new ProviderError("network", `${opts.label}: request failed.`);
}

/** Maps non-2xx statuses that are not retried to clear errors. */
export function assertOk(status: number, label: string, body = ""): void {
  if (status >= 200 && status < 300) return;
  if (status === 401 || status === 403) throw new ProviderError("auth", `${label}: the source refused the request (HTTP ${status}). Check the key or that the board is public.`, status);
  if (status === 404) throw new ProviderError("not_found", `${label}: not found (HTTP 404). Check the board token, site name or address.`, status);
  const hint = body.slice(0, 160).replace(/\s+/g, " ").trim();
  throw new ProviderError("http", `${label}: HTTP ${status}${hint ? ` (${hint})` : ""}.`, status);
}

export async function fetchJson<T = unknown>(url: string, opts: FetchOptions): Promise<T> {
  const { status, text } = await fetchText(url, { ...opts, headers: { Accept: "application/json", ...opts.headers } });
  assertOk(status, opts.label, text);
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new ProviderError("invalid_response", `${opts.label}: the response was not valid JSON.`);
  }
}
