# HSE Career Hunter

**Discover. Analyse. Apply. Track.**

A personal job-hunting web app for HSE, EHS, environmental, sustainability and occupational-safety roles. It scores every vacancy against your own verified profile, shows only the best matches (70% and above by default), and prepares application emails that always include your portfolio link. It never sends anything on its own.

The look follows the candidate's portfolio site: Plus Jakarta Sans, a light background with a faint navy grid, safety-yellow buttons, navy panels and cyan/teal accents.

## Status

## Autopilot (personal, zero-setup)

This is a single-owner app. `OWNER_EMAILS` (comma-separated, set in the hosting env) names who may have an account; without it the first account ever created is the owner and sign-up closes. Once the owner uploads a CV, the app fills the profile from it, builds the search titles ("From your CV"), adds the job sources that need no input (Jooble for keyed countries, Adzuna for the best-ranked covered country, checked Gulf employers and agencies on Workable and Recruitee, and job-alert emails from LinkedIn, Indeed, GulfTalent, Bayt, NaukriGulf and Rozee.pk read from Gmail, see `src/lib/autopilot/plan.ts`), and starts a first search. Manual source forms are still there under "Advanced" on Job Sources, but nothing needs them.

**Saudi Arabia, Pakistan and Australia first.** The first three target countries come first in every list, one company shows at most three jobs before the rest fold away (`src/lib/jobs/focus.ts`), and a job known only by its title scores at most 70. `CURATED_SITES` in `src/lib/autopilot/plan.ts` lists the employers and agencies added automatically, each checked live on 2026-12-28; `workable_search` searches Workable's public job board per target country. Career sites are read from JSON-LD or microdata JobPosting only, within robots.txt and its Crawl-delay. HSE Blog allows short quotes, so only an excerpt is kept. Sites that refuse apps (a bot check, robots.txt or their terms) are not worked around: BEOE, careers.sa, GulfTalent and SEEK are links on Job Sources, and KBR jobs show a title only. Email addresses are only ever taken from adverts, never guessed.

**Fresh jobs only.** Only vacancies posted in the last `max_job_age_days` (Settings, default 15, 1 to 60) are saved and shown. Adzuna is asked for `max_days_old` and sorted by date; every other source is filtered on its posting date (or its last-updated date when that is all it gives). Older jobs already saved stay in the database but are hidden from every list.

**Indonesia, Malaysia and Singapore (migration 0012)** come right after the first three target countries, with their own employers and agencies in `CURATED_SITES` (live-checked 2027-01-02, except PETRONAS, whose host the build machine can't reach) and Adzuna for Singapore. JobStreet is a link on Job Sources. "Assistant HSE Manager" is searched everywhere, and the hidden HSE-manager titles never hide an assistant manager.

**Owner filters (Settings).** Lists hide, by default: jobs whose advert is not open to the owner's nationality or region ("Saudi nationals only", "locals only" abroad, "must already be in the UAE", "Pakistani nationals not accepted"; nationality from the profile, else the owner's country), optionally jobs with no email address to apply to (advert text, `application_email` or a saved contact), titles containing any "Hide job titles containing" phrase, and jobs in excluded countries (United Kingdom also matches London, England and other UK places). Each list says how many jobs were hidden, with a link to show them. Since migration 0011 jobs with no email are shown by default, marked with where to apply; "only jobs with an email" is a switch in Settings. Migration 0009 set the owner's titles to HSE manager variants and excluded the UK, and paused the Adzuna GB source (`src/lib/jobs/availability.ts`).

**LinkedIn, without scraping.** LinkedIn doesn't allow apps to read its site, so the app never opens, scrapes or logs in to linkedin.com. Instead:
- The owner turns on LinkedIn job alerts (LinkedIn emails new jobs daily), and on Job Sources or Gmail presses **Allow LinkedIn job alerts**. That re-runs the Google consent asking for `gmail.compose` plus `gmail.readonly`.
- Each run, the "LinkedIn (job alerts in Gmail)" source searches Gmail for `from:(jobalerts-noreply@linkedin.com OR jobs-noreply@linkedin.com) newer_than:<N>d` (25 emails at most) and reads the title, company, location and job link from each alert (`src/lib/linkedin/alerts.ts`). No other email is read. Jobs are de-duplicated by LinkedIn job id; the description stays empty because the alert doesn't carry it.
- Without the read permission the source is "skipped" with a note, never an error.
- Job Sources also lists one-click LinkedIn searches (CV titles x preferred countries, past week, newest first) to open in your own browser.
- The alert parser was written from LinkedIn's documented alert layout (title linked to `/jobs/view/<id>`, then company and location) and tested on synthetic emails; if LinkedIn changes the layout, the run notes say "alert emails had no jobs the app could read". The scheduler keeps it all in place every 30 minutes. `AUTOPILOT_DISABLED=true` switches this off.

| Phase | What | State |
|---|---|---|
| 1 | Foundation: auth, database + RLS, dashboard, profile, CV upload, LinkedIn post scoring | **Done** |
| 2 | Job discovery: Jooble, Adzuna, Greenhouse, Lever, RSS, career pages | **Done** (live API checks: see below) |
| 3 | Scheduled monitoring (Vercel Schedules, every 30 min) | **Done** (goes live once deployed and the secrets are set) |
| 4 | Job intelligence: filters, saved searches (scoring engine already built in Phase 1) | Done (filters, 70% focus, autopilot search titles) |
| 5 | Recruiter discovery: contacts stated in adverts, recruitment addresses on employers' own careers pages, each with its source | **Done** |
| 6 | Application writer: cover letter, email, LinkedIn message, CV choice; edit, regenerate, save | **Done** |
| 7 | Gmail drafts (gmail.compose, never sends; optional gmail.readonly for job-alert emails) | **Done** (needs the Google client in the host env) |
| 8 | Tracking and notifications | **Done** (in-app alerts; email alerts deliberately off) |
| 9 | Production readiness: tests, failure handling, RLS, mobile, docs | **Done** |

The in-app **Settings** and **Job Sources** pages show which integrations are working, which have keys set, and which are still to be built.

## What works now

- **Sign up / sign in** with Neon Auth (email + password). Every page and server action re-checks the user. Every database query runs as a limited `app_user` role with your user id set, so Row Level Security decides what you can read and change.
- **Candidate profile**: every field editable. "Load starter profile" fills empty fields from the brief (role, organisation, NEBOSH IGC, degree, experience areas). Dates, phone, years of experience and nationality are left empty for you to add; nothing is invented.
- **CV versions**: upload PDF or .docx (4 MB max, because Vercel limits request bodies to 4.5 MB) to a private Neon Storage bucket. Files are checked by content, read, and the skills/certifications found are offered for you to tick before anything is added to your profile. Four CV types (HSE Engineer, Environmental / Sustainability, HSE Compliance, International HSE), one default, download via a 60-second signed link, delete.
- **LinkedIn posts** (Discover Jobs): paste the text of a vacancy someone typed as a normal LinkedIn post. The app finds the role(s), company, location, salary, accommodation, visa, rotation, email/phone and requirements, scores each role, and drafts an application email. LinkedIn is **not** scraped and the app never logs in to it, as LinkedIn's terms forbid that; the post link is stored only as a reference.
- **Matching engine** (no AI key needed): Experience 25, Qualifications 20, Technical 20, Responsibilities 15, Industry 10, Location 10. Mandatory requirements (degree, certifications, years, nationality, right to work, registration) are shown separately as met / not met / needs checking. An unmet mandatory requirement caps the score at 69 so it drops below the 70% line. Unknown facts are never assumed.
- **70% focus**: Best Matches, the dashboard feed and the Application Writer show only jobs at or above your minimum (default 70, editable in Settings). Lower jobs stay in All Opportunities behind a "Show jobs below 70%" toggle.
- **Refresh jobs** button on Overview, Best Matches and All Opportunities: searches every source straight away (2 to 4 minutes), says how many new jobs it found and shows when the last search finished. Only one search runs at a time. **Newest first** lists the most recently found jobs at the top.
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
  - Vercel Schedules (`vercel.json`) calls `POST /api/cron/collect` every 30 minutes. On the free plan a run starts up to 15 minutes after its planned time, so due checks use the planned 30-minute slot, not the start time.
  - `.github/workflows/monitor.yml` is the backup: it calls the same endpoint at minutes 7 and 37 (UTC), and can be started by hand from the Actions tab. Whichever timer comes second finds the slot already done and stops.
  - The endpoint needs `Authorization: Bearer $CRON_SECRET`, compared in constant time.
  - It runs each user whose monitoring is on and due (Settings: every 30 min up to once a day). Each user's run is idempotent per 30-minute slot.
  - Runs that never finished are closed after 30 minutes, and runs can't overlap.
  - Jooble and Adzuna searches are spread over the UTC day per API key (`src/lib/sources/pacing.ts`): sources sharing a key take turns, longest-waiting first, and each continues from the search title where it stopped. A used-up daily limit is a wait, not a failure.
  - New jobs at or above your minimum score become in-app notifications, listed in the Monitoring Centre.
  - The endpoint's response and the workflow log contain counts only, never job or personal details.
- **Dashboard** statistics are computed from your own records only, with a "Needs your attention" list of unread alerts.
- **Gmail drafts** (Gmail Integration page and the writer):
  - "Connect Gmail" runs Google's OAuth web flow asking only for `https://www.googleapis.com/auth/gmail.compose`, with `access_type=offline`. The state value is random, kept in a 10-minute httpOnly cookie and signed with the user id, so a forged or replayed callback is refused. If the drafts permission is unticked on Google's screen, nothing is stored.
  - Tokens are encrypted with AES-256-GCM before they are stored (`gmail_connections`, own-row RLS). The key is `TOKEN_ENCRYPTION_KEY`, or derived from `NEON_AUTH_COOKIE_SECRET`. Tokens are never logged or shown. Expired access tokens are refreshed; a revoked or expired grant (`invalid_grant`) marks the connection "needs reconnecting".
  - "Create Gmail draft" saves your edits, builds an RFC 822 message (UTF-8 body, encoded subject, the selected CV attached as base64) and uploads it with `users.drafts.create` (`uploadType=media`, `message/rfc822`). The draft id is saved against the application and the application moves to "Awaiting approval".
  - One live draft per application (a database unique index covers pending and created drafts). A second click explains that a draft exists; "I deleted it, create a new one" replaces it.
  - The app has no send code at all. You open Gmail, check the draft and press Send.
  - Without Gmail, every application still has Copy and Download buttons.
- **Application tracker** (My Applications):
  - Board (Considering, Preparing, Applied, Interview / assessment, Offer, Closed) and list views, with status, search and "follow-up due" filters.
  - Each application page has the status, notes, follow-up date, outcome, recruiter contact, and a record of the applied date, CV version, cover letter and Gmail draft.
  - **Applied** is only set when you tick "I confirm I submitted this application myself" and give the date (not in the future). Creating a draft never marks a job Applied.
  - History is written by database triggers (`application_events`): created, status changes, follow-up dates, notes, outcome and Gmail drafts.
- **Alerts** (bell at the top, Notifications page, Overview). Each alert has a dedupe key, so it appears once: new matches at or above your minimum (the title names the country when it is one of your preferred countries), closing dates within 3 days for good matches you haven't applied to, a newly found recruiter contact on a good match, a failed source (once per source per day), a failed scheduled run, a Gmail draft created, and a follow-up date reached. Email alerts are off on purpose: they would need a separate sending service, and the app never sends from your Gmail.

## Setup

Requires Node.js 22+.

```bash
npm install
cp .env.example .env.local      # PowerShell: Copy-Item .env.example .env.local
```

### Neon (database, sign-in and CV storage)

1. In the Neon console, create a project (free plan) and turn on **Auth** for its branch. Create a private storage bucket (the app expects `uploads`).
2. Fill in `.env.local` from the console: `DATABASE_URL` (direct) and `DATABASE_URL_POOLED`, `NEON_AUTH_BASE_URL`, the storage values, and a random 32+ character `NEON_AUTH_COOKIE_SECRET`.
3. Create the tables, roles and security rules:

   ```bash
   npm run db:migrate          # applies db/migrations in order; safe to re-run
   npm run db:status           # shows applied and pending files
   ```

4. Before deploying, add the site's address (for example `https://your-app.vercel.app`) to the trusted domains under Neon Auth, otherwise sign-in fails with "Invalid origin". Set the same environment variables on the host; `NEON_AUTH_COOKIE_SECRET` must also be present at build time.

How the data stays private: the app connects as the database owner, but for each signed-in request it runs `set local role app_user` and sets `app.user_id` inside a short transaction, so the Row Level Security policies in `db/migrations/0002_rls.sql` apply to every query. Only the scheduled collector uses the owner connection, and only to list who has monitoring on; each user's collection then runs as that user.

### Run

```bash
npm run dev               # http://localhost:3000
```

### Gmail (Google Cloud OAuth)

1. In [Google Cloud console](https://console.cloud.google.com/), create a project (or pick one) and enable the **Gmail API** (APIs & Services > Library).
2. Google Auth platform > **Branding**: app name, your email as support and developer contact. **Audience**: User type **External**, keep it in **Testing**, and add your Gmail address under **Test users**.
3. **Data Access** > Add or remove scopes: add `https://www.googleapis.com/auth/gmail.compose`, and for LinkedIn job alerts also `https://www.googleapis.com/auth/gmail.readonly`.
4. **Clients** > Create client > **Web application**. Authorised redirect URI: `https://<your-site>/api/gmail/callback` (for this deployment `https://hse-career-hunter.vercel.app/api/gmail/callback`; for local use also `http://localhost:3000/api/gmail/callback`).
5. Put the client id and secret in the host's environment as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` (never in the repo or chat) and redeploy. `GOOGLE_REDIRECT_URI` is optional; it defaults to the site's own `/api/gmail/callback`.
6. In the app: Gmail Integration > Connect Gmail. Google shows "Google hasn't verified this app" for apps in Testing: choose Continue, and tick the drafts permission.
7. For LinkedIn jobs: press **Allow LinkedIn job alerts** (Job Sources or Gmail page) and tick "Read your email messages" as well.

While the Google app is in **Testing**, Google ends the access after 7 days. To stop that, press **Publish app** on the Audience page (status "In production") and connect Gmail once more. Google still shows "Google hasn't verified this app" when you connect; that is expected for a personal app, which Google limits to 100 users ([Manage App Audience](https://support.google.com/cloud/answer/15549945), [When is verification not needed](https://support.google.com/cloud/answer/13464323)). Nobody else can use this site, because `OWNER_EMAILS` locks it.

## Turning on scheduled monitoring

1. On the server (e.g. Vercel project settings): set `CRON_SECRET` to 32+ random characters (`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`) next to the database settings, then deploy. Vercel reads `vercel.json`, switches the schedule on in production only, and sends the secret by itself. Check it under Observability > Schedules.
2. For the backup, in GitHub, under Settings > Secrets and variables > Actions, add `APP_URL` (the deployed address) and `CRON_SECRET` (the same value).
3. In the Actions tab, run "Job monitoring" once by hand and check the Monitoring Centre.

Notes: GitHub often starts scheduled runs hours late or skips them, which is why it is only the backup; the Monitoring Centre shows the planned slot next to the real start. Because this repository is **public**, GitHub turns off scheduled workflows after 60 days without repository activity (re-enable them in the Actions tab). Until the secrets exist, the workflow exits with a notice instead of failing.

## Tests

```bash
npm test                  # unit tests: parser, matching, email, CV, sources, writer, Gmail MIME/crypto/OAuth, tracking rules
npm run typecheck
npm run lint
npm run build
ADMIN_DATABASE_URL=postgres://postgres@localhost/postgres npm run test:db   # migrations + RLS on plain PostgreSQL
TEST_DATABASE_URL=<printed by test:db> npx vitest run tests/db.integration.test.ts   # the app's database layer
```

`test:db` builds a throwaway database the way Neon is set up: a non-superuser owner runs `scripts/migrate.mjs`, with a small stand-in for Neon Auth's `neon_auth."user"` table. It then checks that one user can never read, insert into or attach to another user's rows. The integration test runs the app's own query layer against that database.

Coverage by area (Phase 9):

| Area | Where it is tested |
|---|---|
| Integrations | Provider unit tests with live-shaped payloads; end-to-end runs against local stand-ins for Jooble, Adzuna, Greenhouse, Lever, Workable, RSS, career pages, Neon Auth, S3 storage and Google OAuth/Gmail |
| API failures | A failing source doesn't stop the others; quota caps; Google `invalid_grant`, cancelled consent, unticked scope, forged state, unreachable Gmail |
| Database security | `npm run test:db`: every table's RLS, including Gmail tokens and application history; the integration test of the query layer |
| Mobile layout | Every page at 390 px wide, checked for sideways scrolling |
| OAuth and draft attachment | The MIME message is decoded and checked (recipient, subject, PDF attachment, portfolio link) and no send endpoint is ever called |
| Scheduled workflow | Cron secret, idempotent 30-minute slots, overlapping runs, stale runs |
| Duplicate detection | Job de-duplication order, pasted-post fingerprints, one Gmail draft per application, alerts once per dedupe key |
| Empty states | A fresh account on every page |

Job source providers are tested against a stubbed `fetch` with payloads shaped like the documented and live responses. To run the app end to end against a local mock of every source, set `ALLOW_SOURCE_BASE_URL_OVERRIDE=true` together with `GREENHOUSE_BASE_URL`, `LEVER_BASE_URL`, `WORKABLE_BASE_URL`, `RECRUITEE_BASE_URL`, `JOOBLE_BASE_URL` and `ADZUNA_BASE_URL`. This also allows `http://` and local addresses, so **never set it in production**.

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
src/lib/db/                query builder over node-postgres; per-user transactions with RLS
src/lib/auth/              Neon Auth setup
src/lib/storage.ts         private CV files on Neon Storage (S3-compatible)
src/lib/gmail/             OAuth, token encryption, MIME builder, Gmail drafts client
src/app/api/gmail/         connect and callback routes
src/lib/tracking/          application statuses and rules (Applied needs confirmation)
src/lib/notifications/     alerts with dedupe keys, deadline and follow-up reminders
db/migrations/             roles, schema and RLS policies (applied by scripts/migrate.mjs)
db/tests/                  RLS test (plain PostgreSQL)
```

## Security notes

- All keys are server-side environment variables; `.env*` files are git-ignored (except `.env.example`).
- `job_sources.configuration` rejects credential-like keys at the database level.
- Job descriptions and posts are rendered as plain text; links in them are not followed and instructions in them are ignored.
- CV files live in a private bucket under `<user_id>/`. Only the server reads and writes them, after checking the session; downloads use 60-second signed links.
- Source requests have timeouts, bounded retries (429/5xx), a response size cap and no logging of URLs, because some APIs carry keys in the URL. Addresses you type in (feeds, career pages) must be public `https://` URLs; private and local addresses are refused.
- Drafts only: `user_preferences.automation_mode` can only be `draft_only`, and the Gmail client has no send call.
- Gmail tokens are AES-256-GCM encrypted at rest, never logged, and revoked at Google on disconnect. OAuth state is signed and bound to the signed-in user.
- Personal app: only `OWNER_EMAILS` (or the first account) can sign up or use the app; the scheduler skips anyone else.

## Troubleshooting

- **Redirected to /setup**: `DATABASE_URL`, `NEON_AUTH_BASE_URL` or `NEON_AUTH_COOKIE_SECRET` (32+ characters) is missing. Restart the dev server after editing `.env.local`.
- **"Invalid origin" on sign-in**: add the site's address to the trusted domains under Neon Auth.
- **"Check your inbox" after sign-up**: "Verify email at sign-up" is on in Neon Auth. Click the link, or turn it off for local testing.
- **CV "couldn't read"**: scanned PDFs have no text layer. Upload a text-based PDF or a .docx.
- **"No job title found"** on a post: type the job title in the box under the post and analyse again.
- **"This is a private app"**: you signed in with an address that isn't in `OWNER_EMAILS`. Sign out and use the owner's address, or add it to `OWNER_EMAILS` on the host and redeploy.
- **Gmail: "not set up on the server"**: `GOOGLE_CLIENT_ID` or `GOOGLE_CLIENT_SECRET` is missing on the host, or the site wasn't redeployed after adding them.
- **Google error "redirect_uri_mismatch"**: the redirect URI in the Google client must match exactly, including `https://` and `/api/gmail/callback`, with no trailing slash.
- **Google error "access_denied" / "has not completed the Google verification process"**: your Gmail address isn't a Test user under Google Auth platform > Audience.
- **Gmail "needs reconnecting"**: Testing-mode access ends after 7 days, or access was removed at myaccount.google.com/permissions. Press Connect Gmail again.
- **Gmail HTTP 403**: the Gmail API isn't enabled in the Google Cloud project, or the drafts permission wasn't ticked.
- **"A Gmail draft already exists"**: open Gmail drafts. If you deleted it there, use "I deleted it, create a new one".
- **No jobs from Jooble for the Gulf or Pakistan**: Jooble keys only search their own country site. Get keys from ae.jooble.org, sa.jooble.org, qa.jooble.org or pk.jooble.org and set `JOOBLE_API_KEYS="ae=KEY,sa=KEY"`.
- **"Job search problem" alerts**: open the Monitoring Centre for the source's error. A daily-cap message clears at midnight UTC; a 404 means the board or account name changed.
- **Scheduled runs stopped**: in Vercel, open the project, then Observability > Schedules, and check that `job-monitoring` is enabled and its last runs returned 200. For the backup: GitHub pauses scheduled workflows after 60 days without repository activity; re-enable "Job monitoring" in the Actions tab. Check that `APP_URL` and `CRON_SECRET` repo secrets match the host.
- **Build fails at `db:migrate`**: the host's `DATABASE_URL` is wrong or the database is unreachable; the build log shows which migration failed. Migrations are additive and safe to re-run.

### Job-alert emails

Most job sites offer no public API and don't allow scraping, so the app never fetches them for this. The owner sets up alerts on each site, sent to the connected Gmail, and the `board_alerts` source (`src/lib/sources/providers/board-alerts.ts`) reads only those emails with the optional `gmail.readonly` permission. The parser is `src/lib/alerts/job-alerts.ts`.

- **Known layouts**, built from real alert emails: Indeed, GulfTalent, Bayt, NaukriGulf, Jooble, beBee, JobLeads, Adzuna, Mustakbil, Glassdoor, and SAP career sites (`jobs2web.com`: Alfanar, K-Electric, ACWA Power). LinkedIn has its own source. Rozee.pk, RigJobsDirect, JobStreet and SEEK are matched by their public job links only; no real email was available.
- **Other alert emails** (GulfJobs, HSE Blog, Google Alerts, Google job alerts, or a subject such as "new jobs"): only a link whose text is an HSE job title, or a "View job" button under one, is taken.
- Mail about the owner's own applications is left out of the searches.
- Only what the email states is kept: title, company, location, link, and the posting age ("3d", "17 Sep") when shown. Stored links drop tracking; sign-in tokens are never kept for the known sites.
- Each site gets its turn (40 emails per run) and read emails are remembered in `job_sources.last_result.state`. Raise `READER_VERSION` after changing the parser so recent emails are read again.
- Jooble's daily summary emails hold only counts and a link, no jobs.
