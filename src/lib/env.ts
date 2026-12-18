/**
 * Integration status derived from environment variables. Only reports
 * whether a value is present; never exposes the value itself.
 */
import "server-only";

const has = (name: string) => typeof process.env[name] === "string" && process.env[name]!.trim().length > 0;

export function isSupabaseConfigured(): boolean {
  return has("NEXT_PUBLIC_SUPABASE_URL") && has("NEXT_PUBLIC_SUPABASE_ANON_KEY");
}

export type IntegrationState = "connected" | "ready" | "configured" | "awaiting_configuration" | "not_built_yet" | "optional_off";

export interface IntegrationStatus {
  key: string;
  name: string;
  state: IntegrationState;
  detail: string;
  phase: number;
  envVars: string[];
}

export function integrationStatuses(): IntegrationStatus[] {
  const supabase = isSupabaseConfigured();
  const cronReady = (process.env.CRON_SECRET?.length ?? 0) >= 32 && has("SUPABASE_SERVICE_ROLE_KEY");
  const joobleConfigured = has("JOOBLE_API_KEY") || has("JOOBLE_API_KEYS");
  return [
    {
      key: "supabase",
      name: "Supabase (database, auth, storage)",
      state: supabase ? "connected" : "awaiting_configuration",
      detail: supabase ? "URL and anon key are set. Sign-in works." : "Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY, then run the migrations.",
      phase: 1,
      envVars: ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY"],
    },
    {
      key: "linkedin_post",
      name: "LinkedIn posts (paste text)",
      state: "connected",
      detail: "Works without any key: you paste a post, the app parses and scores it. LinkedIn is never scraped.",
      phase: 1,
      envVars: [],
    },
    {
      key: "jooble",
      name: "Jooble API",
      state: joobleConfigured ? "configured" : "awaiting_configuration",
      detail: joobleConfigured
        ? "Key present. Add a Jooble source for each country your keys cover. 100 requests a day per key, counted by the app."
        : "Add JOOBLE_API_KEY (and JOOBLE_API_KEY_REGION) or JOOBLE_API_KEYS=\"ae=KEY,sa=KEY\". Each Jooble country site issues its own key.",
      phase: 2,
      envVars: ["JOOBLE_API_KEY", "JOOBLE_API_KEY_REGION", "JOOBLE_API_KEYS"],
    },
    {
      key: "adzuna",
      name: "Adzuna API",
      state: has("ADZUNA_APP_ID") && has("ADZUNA_APP_KEY") ? "configured" : "awaiting_configuration",
      detail: has("ADZUNA_APP_ID") && has("ADZUNA_APP_KEY")
        ? "Keys present. Adzuna covers the UK, Australia, Europe, the Americas, India, Singapore and South Africa, but not the Gulf or Pakistan."
        : "Add ADZUNA_APP_ID and ADZUNA_APP_KEY. Adzuna does not cover the Gulf or Pakistan.",
      phase: 2,
      envVars: ["ADZUNA_APP_ID", "ADZUNA_APP_KEY", "ADZUNA_DAILY_LIMIT"],
    },
    {
      key: "ats",
      name: "Greenhouse, Lever, RSS/Atom and career pages",
      state: "ready",
      detail: "No keys needed. Add a company's board token, Lever site, feed address or career page below. Career pages are read only when they publish structured job data and robots.txt allows it.",
      phase: 2,
      envVars: [],
    },
    {
      key: "saved_search",
      name: "LinkedIn and Indeed saved searches",
      state: "ready",
      detail: "Not directly integrated. They are saved as links that you open yourself, because LinkedIn and Indeed don't allow automated collection.",
      phase: 2,
      envVars: [],
    },
    {
      key: "scheduler",
      name: "GitHub Actions scheduler (every 30 min)",
      state: cronReady ? "configured" : "awaiting_configuration",
      detail: cronReady
        ? "Endpoint secret and service key are set. Add APP_URL and the same CRON_SECRET as GitHub repository secrets; the Monitoring Centre shows each real run."
        : "Set CRON_SECRET (32+ random characters) and SUPABASE_SERVICE_ROLE_KEY on the server, then add APP_URL and CRON_SECRET as GitHub repository secrets.",
      phase: 3,
      envVars: ["CRON_SECRET", "SUPABASE_SERVICE_ROLE_KEY"],
    },
    {
      key: "gmail",
      name: "Gmail (drafts only)",
      state: has("GOOGLE_CLIENT_ID") && has("GOOGLE_CLIENT_SECRET") ? "configured" : "not_built_yet",
      detail: "OAuth with the gmail.compose scope is built in Phase 7. Until then, copy the email text from each job.",
      phase: 7,
      envVars: ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_REDIRECT_URI"],
    },
    {
      key: "anthropic",
      name: "Claude API (optional)",
      state: has("ANTHROPIC_API_KEY") ? "configured" : "optional_off",
      detail: "Off by default. All core features work without it.",
      phase: 6,
      envVars: ["ANTHROPIC_API_KEY"],
    },
  ];
}
