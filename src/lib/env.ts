/**
 * Integration status derived from environment variables. Only reports
 * whether a value is present; never exposes the value itself.
 */
import "server-only";

const has = (name: string) => typeof process.env[name] === "string" && process.env[name]!.trim().length > 0;

export function isDatabaseConfigured(): boolean {
  return has("DATABASE_URL_POOLED") || has("DATABASE_URL");
}

export function isAuthReady(): boolean {
  return has("NEON_AUTH_BASE_URL") && (process.env.NEON_AUTH_COOKIE_SECRET?.trim().length ?? 0) >= 32;
}

export function isStorageConfigured(): boolean {
  return has("AWS_ENDPOINT_URL_S3") && has("AWS_ACCESS_KEY_ID") && has("AWS_SECRET_ACCESS_KEY") && has("S3_BUCKET");
}

/** Database and sign-in are both needed before anyone can use the app. */
export function isBackendConfigured(): boolean {
  return isDatabaseConfigured() && isAuthReady();
}

export type IntegrationState = "connected" | "failing" | "ready" | "configured" | "awaiting_configuration" | "not_built_yet" | "optional_off";

export interface IntegrationStatus {
  key: string;
  name: string;
  state: IntegrationState;
  detail: string;
  phase: number;
  envVars: string[];
}

/** Country codes that have a Jooble key ("ae=KEY,sa=KEY" plus the single key's region). Never returns keys. */
function joobleKeyRegions(): string[] {
  const out = new Set<string>();
  for (const part of (process.env.JOOBLE_API_KEYS ?? "").split(",")) {
    const m = /^\s*([a-z]{2})\s*=\s*\S+/i.exec(part);
    if (m) out.add(m[1].toLowerCase());
  }
  if (has("JOOBLE_API_KEY")) out.add((process.env.JOOBLE_API_KEY_REGION ?? "us").trim().toLowerCase() || "us");
  return [...out];
}

export function integrationStatuses(): IntegrationStatus[] {
  const db = isDatabaseConfigured();
  const authReady = isAuthReady();
  const storage = isStorageConfigured();
  const cronReady = (process.env.CRON_SECRET?.length ?? 0) >= 32 && db;
  const joobleConfigured = has("JOOBLE_API_KEY") || has("JOOBLE_API_KEYS");
  return [
    {
      key: "database",
      name: "Neon Postgres (database)",
      state: db ? "connected" : "awaiting_configuration",
      detail: db ? "Connection string is set. Each signed-in request runs with Row Level Security." : "Set DATABASE_URL_POOLED (and DATABASE_URL), then run npm run db:migrate.",
      phase: 1,
      envVars: ["DATABASE_URL_POOLED", "DATABASE_URL"],
    },
    {
      key: "auth",
      name: "Neon Auth (sign-in)",
      state: authReady ? "connected" : "awaiting_configuration",
      detail: authReady ? "Auth URL and cookie secret are set." : "Set NEON_AUTH_BASE_URL and NEON_AUTH_COOKIE_SECRET (32+ random characters).",
      phase: 1,
      envVars: ["NEON_AUTH_BASE_URL", "NEON_AUTH_COOKIE_SECRET"],
    },
    {
      key: "storage",
      name: "Neon Storage (CV files)",
      state: storage ? "connected" : "awaiting_configuration",
      detail: storage ? "Bucket and keys are set. CVs are private to you, up to 4 MB each." : "Set AWS_ENDPOINT_URL_S3, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, AWS_REGION and S3_BUCKET.",
      phase: 1,
      envVars: ["AWS_ENDPOINT_URL_S3", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_REGION", "S3_BUCKET"],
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
        ? `Keys for: ${joobleKeyRegions().join(", ").toUpperCase() || "one country"}. The app adds a Jooble source for each. 100 requests a day per key, counted by the app.`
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
      name: "LinkedIn, Indeed and Gulf job sites",
      state: "ready",
      detail: "Their sites can't be read by apps, so the app reads the job-alert emails they send to your Gmail (see the box above). The LinkedIn search links open in your browser.",
      phase: 2,
      envVars: [],
    },
    {
      key: "scheduler",
      name: "GitHub Actions scheduler (every 30 min)",
      state: cronReady ? "configured" : "awaiting_configuration",
      detail: cronReady
        ? "Endpoint secret and database are set. Add APP_URL and the same CRON_SECRET as GitHub repository secrets; the Monitoring Centre shows each real run."
        : "Set CRON_SECRET (32+ random characters) on the server, then add APP_URL and CRON_SECRET as GitHub repository secrets.",
      phase: 3,
      envVars: ["CRON_SECRET"],
    },
    {
      key: "gmail",
      name: "Gmail (drafts only)",
      state: has("GOOGLE_CLIENT_ID") && has("GOOGLE_CLIENT_SECRET") ? "configured" : "awaiting_configuration",
      detail: has("GOOGLE_CLIENT_ID") && has("GOOGLE_CLIENT_SECRET")
        ? "Google client is set. Connect Gmail on the Gmail page; the app only creates drafts (gmail.compose) and never sends."
        : "Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET (Google Cloud OAuth web client) in Vercel. Until then, copy or download the email text.",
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
