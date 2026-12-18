# HSE Career Hunter

**Discover. Analyse. Apply. Track.**

A personal job-hunting web app for HSE, EHS, environmental, sustainability and occupational-safety roles. It scores every vacancy against your own verified profile, shows only the best matches (70% and above by default), and prepares application emails that always include your portfolio link. It never sends anything on its own.

The look follows the candidate's portfolio site: Plus Jakarta Sans, a light background with a faint navy grid, safety-yellow buttons, navy panels and cyan/teal accents.

## Status

| Phase | What | State |
|---|---|---|
| 1 | Foundation: auth, database + RLS, dashboard, profile, CV upload, LinkedIn post scoring | **Done** |
| 2 | Job discovery: Jooble, Adzuna, Greenhouse, Lever, RSS, career pages | **Done** (live API checks: see below) |
| 3 | Scheduled monitoring (GitHub Actions, every 30 min) | **Done** (goes live once deployed and the secrets are set) |
| 4 | Job intelligence: filters, saved searches (scoring engine already built in Phase 1) | Partly done |
| 5 | Recruiter discovery | Not started (contacts stated in pasted posts are already captured) |
| 6 | Application writer: cover letters, recruiter messages | Not started (short email already works) |
| 7 | Gmail drafts (gmail.compose only) | Not started |
| 8 | Tracking and notifications | Not started |
| 9 | Production readiness | Not started |

The in-app **Settings** and **Job Sources** pages show which integrations are working, which have keys set, and which are still to be built.

## What works now

- **Sign up / sign in** with Supabase Auth (email + password). Every page and server action re-checks the user; Row Level Security protects every table and the CV bucket.
- **Candidate profile**: every field editable. "Load starter profile" fills empty fields from the brief (role, organisation, NEBOSH IGC, degree, experience areas). Dates, phone, years of experience and nationality are left empty for you to add; nothing is invented.
- **CV versions**: upload PDF or .docx (10 MB max) to a private bucket. Files are checked by content, read, and the skills/certifications found are offered for you to tick before anything is added to your profile. Four CV types (HSE Engineer, Environmental / Sustainability, HSE Compliance, International HSE), one default, download via a 60-second signed link, delete.
- **LinkedIn posts** (Discover Jobs): paste the text of a vacancy someone typed as a normal LinkedIn post. The app finds the role(s), company, location, salary, accommodation, visa, rotation, email/phone and requirements, scores each role, and drafts an application email. LinkedIn is **not** scraped and the app never logs in to it, as LinkedIn's terms forbid that; the post link is stored only as a reference.
- **Matching engine** (no AI key needed): Experience 25, Qualifications 20, Technical 20, Responsibilities 15, Industry 10, Location 10. Mandatory requirements (degree, certifications, years, nationality, right to work, registration) are shown separately as met / not met / needs checking. An unmet mandatory requirement caps the score at 69 so it drops below the 70% line. Unknown facts are never assumed.
- **70% focus**: Best Matches, the dashboard feed and the Application Writer show only jobs at or above your minimum (default 70, editable in Settings). Lower jobs stay in All Opportunities behind a "Show jobs below 70%" toggle.
- **Manual score correction** and notes per job; your score wins for ranking and filtering.
- **Duplicate detection** for pasted posts (text fingerprint + title, and post URL + title).
- **Job sources** (Job Sources page). You add sources, keywords and filters, can test each source on its own, and press "Run search now":
  - **Jooble** API: one key per Jooble country site (`JOOBLE_API_KEYS="ae=KEY,sa=KEY"`, or `JOOBLE_API_KEY` + `JOOBLE_API_KEY_REGION`). Each key allows 100 requests a day; the app counts them per UTC day and stops at the limit.
  - **Adzuna** API (`ADZUNA_APP_ID`, `ADZUNA_APP_KEY`). It covers 15 countries (UK, US, Australia, Canada, much of Europe, India, Singapore, South Africa, Brazil, Mexico) but not the Gulf or Pakistan. Daily cap: `ADZUNA_DAILY_LIMIT` (default 200).
  - **Greenhouse** board tokens and **Lever** site names (global or EU), using their public APIs. **RSS/Atom** feeds. **Company career pages**, read only when they publish schema.org `JobPosting` data and robots.txt allows it.
  - **LinkedIn / Indeed saved searches** are stored as links you open yourself. They are marked "not directly integrated", and the app never fetches them.
  - Each source fails on its own, and the run summary shows which sources failed and why. Company boards, feeds and career pages return every vacancy, so the app keeps those that match a keyword or have an HSE title.
  - Jobs are de-duplicated in this order: source + id, canonical URL, employer + title + location, text fingerprint. A job found on several sources keeps every source ("Also found on"). Two different ids from the same source are never merged.
  - New jobs are scored straight away, and each run is recorded in the Monitoring Centre.
- **Scheduled monitoring**:
  - `.github/workflows/monitor.yml` calls `POST /api/cron/collect` at minutes 7 and 37 of every hour (UTC), and can also be started by hand from the Actions tab.
  - The endpoint needs `Authorization: Bearer $CRON_SECRET`, compared in constant time.
  - It runs each user whose monitoring is on and due (Settings: every 30 min up to once a day). Each user's run is idempotent per 30-minute slot.
  - Runs that never finished are closed after 30 minutes, and runs can't overlap.
  - Jooble and Adzuna searches per run are sized so a full day of runs stays inside their daily limits.
  - New jobs at or above your minimum score become in-app notifications, listed in the Monitoring Centre.
  - The endpoint's response and the workflow log contain counts only, never job or personal details.
- **Dashboard** statistics are computed from your own records only. Monitoring, Gmail and later-phase cards show honest "not set up yet" states.

## Setup

Requires Node.js 22+.

```bash
npm install
cp .env.example .env.local      # PowerShell: Copy-Item .env.example .env.local
```

### Option A: Supabase cloud (free tier)

1. Create a project at supabase.com.
2. In the SQL editor, run the three files in `supabase/migrations/` in name order (or `npx supabase link` then `npx supabase db push`).
3. Put the project URL and anon key in `.env.local`.
4. Authentication > URL configuration: set the Site URL to your app URL and add `<app-url>/auth/callback` as a redirect URL. With email confirmation on (the default), new users confirm by email before signing in.

### Option B: local Supabase (needs Docker)

```bash
npx supabase start        # applies supabase/migrations automatically
```

Use the printed API URL and anon key in `.env.local`.

### Run

```bash
npm run dev               # http://localhost:3000
```

## Turning on scheduled monitoring

1. On the server (e.g. Vercel project settings): set `CRON_SECRET` to 32+ random characters (`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`) and `SUPABASE_SERVICE_ROLE_KEY`. The service key is used only by the collection endpoint.
2. In GitHub, under Settings > Secrets and variables > Actions, add `APP_URL` (the deployed address) and `CRON_SECRET` (the same value).
3. In the Actions tab, run "Job monitoring" once by hand and check the Monitoring Centre.

Notes: GitHub can start scheduled runs late or skip them when it is busy; the Monitoring Centre shows the planned slot next to the real start. Because this repository is **public**, GitHub turns off scheduled workflows after 60 days without repository activity (re-enable them in the Actions tab). Until the secrets exist, the workflow exits with a notice instead of failing.

## Tests

```bash
npm test                  # unit tests: parser, matching engine, email, CV parsing, URL canonicalisation, job sources
npm run typecheck
npm run lint
npm run build
ADMIN_DATABASE_URL=postgres://postgres@localhost/postgres npm run test:db   # migrations + RLS on plain PostgreSQL
```

`test:db` applies the migrations to a throwaway database with a small stand-in for Supabase's `auth` and `storage` schemas, then checks that one user can never read, insert into or attach to another user's rows or files.

Job source providers are tested against a stubbed `fetch` with payloads shaped like the documented and live responses. To run the app end to end against a local mock of every source, set `ALLOW_SOURCE_BASE_URL_OVERRIDE=true` together with `GREENHOUSE_BASE_URL`, `LEVER_BASE_URL`, `JOOBLE_BASE_URL` and `ADZUNA_BASE_URL`. This also allows `http://` and local addresses, so **never set it in production**.

## Project layout

```
src/app/(auth)/            sign-in and sign-up
src/app/(app)/             signed-in pages (Overview, Discover Jobs, Best Matches, …)
src/app/actions/           server actions (all input validated with zod)
src/lib/matching/          taxonomy, requirement extraction, scoring engine
src/lib/linkedin/          LinkedIn post parser
src/lib/application/       application email builder (always adds the portfolio link)
src/lib/cv/                CV text extraction and analysis
src/lib/monitoring/        cron schedule helpers and the scheduled collector
src/app/api/cron/collect/  protected collection endpoint
src/lib/sources/           job source providers, HTTP/robots helpers, de-duplication, ingest pipeline
src/proxy.ts               session refresh and signed-out redirect
supabase/migrations/       schema, RLS policies, private CV bucket
supabase/tests/            RLS test (plain PostgreSQL)
```

## Security notes

- All keys are server-side environment variables; `.env*` files are git-ignored (except `.env.example`).
- `job_sources.configuration` rejects credential-like keys at the database level.
- Job descriptions and posts are rendered as plain text; links in them are not followed and instructions in them are ignored.
- CV files live in a private bucket under `<user_id>/`; storage policies restrict each user to their own folder.
- Source requests have timeouts, bounded retries (429/5xx), a response size cap and no logging of URLs, because some APIs carry keys in the URL. Addresses you type in (feeds, career pages) must be public `https://` URLs; private and local addresses are refused.
- Drafts only: `user_preferences.automation_mode` can only be `draft_only`.

## Troubleshooting

- **Redirected to /setup**: `NEXT_PUBLIC_SUPABASE_URL` or `NEXT_PUBLIC_SUPABASE_ANON_KEY` is missing. Restart the dev server after editing `.env.local`.
- **"Check your inbox" after sign-up**: email confirmation is on in Supabase. Click the link, or turn confirmation off for local testing.
- **CV "couldn't read"**: scanned PDFs have no text layer. Upload a text-based PDF or a .docx.
- **"No job title found"** on a post: type the job title in the box under the post and analyse again.
