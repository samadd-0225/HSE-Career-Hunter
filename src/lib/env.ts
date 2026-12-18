/**
 * Integration status derived from environment variables. Only reports
 * whether a value is present; never exposes the value itself.
 */
import "server-only";

const has = (name: string) => typeof process.env[name] === "string" && process.env[name]!.trim().length > 0;

export function isSupabaseConfigured(): boolean {
  return has("NEXT_PUBLIC_SUPABASE_URL") && has("NEXT_PUBLIC_SUPABASE_ANON_KEY");
}

export type IntegrationState = "connected" | "configured" | "awaiting_configuration" | "not_built_yet" | "optional_off";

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
      state: has("JOOBLE_API_KEY") ? "configured" : "awaiting_configuration",
      detail: has("JOOBLE_API_KEY") ? "Key present. The provider itself is built in Phase 2 and not tested yet." : "Add JOOBLE_API_KEY. Provider is built in Phase 2.",
      phase: 2,
      envVars: ["JOOBLE_API_KEY"],
    },
    {
      key: "adzuna",
      name: "Adzuna API",
      state: has("ADZUNA_APP_ID") && has("ADZUNA_APP_KEY") ? "configured" : "awaiting_configuration",
      detail: has("ADZUNA_APP_ID") && has("ADZUNA_APP_KEY") ? "Keys present. The provider is built in Phase 2 and not tested yet." : "Add ADZUNA_APP_ID and ADZUNA_APP_KEY. Provider is built in Phase 2.",
      phase: 2,
      envVars: ["ADZUNA_APP_ID", "ADZUNA_APP_KEY"],
    },
    {
      key: "ats",
      name: "Greenhouse, Lever, RSS and career pages",
      state: "not_built_yet",
      detail: "No keys needed. Built in Phase 2.",
      phase: 2,
      envVars: [],
    },
    {
      key: "scheduler",
      name: "GitHub Actions scheduler (every 30 min)",
      state: has("CRON_SECRET") ? "configured" : "not_built_yet",
      detail: "Workflow and protected collection endpoint are built in Phase 3.",
      phase: 3,
      envVars: ["CRON_SECRET", "GITHUB_ACTIONS_TOKEN"],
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
