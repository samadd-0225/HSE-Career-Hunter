/**
 * Minimal robots.txt check (RFC 9309 subset: user-agent groups, Allow,
 * Disallow, "*" and "$" wildcards, longest match wins, Allow wins ties).
 * Used before fetching any page that is not an official API.
 */
import { fetchText } from "./http";

const AGENT_TOKEN = "hsecareerhunter";
const cache = new Map<string, { at: number; rules: Rule[] | "allow_all" | "deny_all" }>();
const TTL_MS = 60 * 60 * 1000;

interface Rule {
  allow: boolean;
  pattern: string;
}

export function parseRobots(text: string, agent = AGENT_TOKEN): Rule[] {
  const groups: { agents: string[]; rules: Rule[] }[] = [];
  let current: { agents: string[]; rules: Rule[] } | null = null;
  let lastWasAgent = false;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    const m = /^([a-z-]+)\s*:\s*(.*)$/i.exec(line);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const value = m[2].trim();
    if (key === "user-agent") {
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
    } else if ((key === "allow" || key === "disallow") && current) {
      if (value) current.rules.push({ allow: key === "allow", pattern: value });
      lastWasAgent = false;
    } else {
      lastWasAgent = false;
    }
  }
  const specific = groups.filter((g) => g.agents.some((a) => a !== "*" && agent.includes(a)));
  const chosen = specific.length ? specific : groups.filter((g) => g.agents.includes("*"));
  return chosen.flatMap((g) => g.rules);
}

function patternMatches(pattern: string, path: string): boolean {
  const anchored = pattern.endsWith("$");
  const body = (anchored ? pattern.slice(0, -1) : pattern)
    .split("*")
    .map((p) => p.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp(`^${body}${anchored ? "$" : ""}`).test(path);
}

export function isPathAllowed(rules: Rule[], pathWithQuery: string): boolean {
  let best: Rule | null = null;
  for (const r of rules) {
    if (!patternMatches(r.pattern, pathWithQuery)) continue;
    if (!best || r.pattern.length > best.pattern.length || (r.pattern.length === best.pattern.length && r.allow)) best = r;
  }
  return best ? best.allow : true;
}

/** True when robots.txt allows this crawler to fetch the URL. */
export async function robotsAllows(url: URL): Promise<boolean> {
  const origin = url.origin;
  let entry = cache.get(origin);
  if (!entry || Date.now() - entry.at > TTL_MS) {
    let rules: Rule[] | "allow_all" | "deny_all";
    try {
      const { status, text } = await fetchText(`${origin}/robots.txt`, { label: "robots.txt", attempts: 2, timeoutMs: 8000, maxBytes: 512 * 1024 });
      // RFC 9309: 4xx means no restrictions; 5xx/unreachable means assume disallowed.
      if (status >= 400 && status < 500) rules = "allow_all";
      else if (status >= 500) rules = "deny_all";
      else rules = parseRobots(text);
    } catch {
      rules = "deny_all";
    }
    entry = { at: Date.now(), rules };
    cache.set(origin, entry);
  }
  if (entry.rules === "allow_all") return true;
  if (entry.rules === "deny_all") return false;
  return isPathAllowed(entry.rules, url.pathname + url.search);
}
