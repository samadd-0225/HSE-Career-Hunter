/**
 * Runs the app's database layer (src/lib/db/server.ts) against a real
 * PostgreSQL built by scripts/test-db.sh. Skipped when
 * TEST_DATABASE_URL is not set.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import pg from "pg";

const url = process.env.TEST_DATABASE_URL;
const A = "aaaaaaaa-0000-4000-8000-000000000001";
const B = "bbbbbbbb-0000-4000-8000-000000000002";

describe.skipIf(!url)("database layer on PostgreSQL", () => {
  let mod: typeof import("@/lib/db/server");
  const admin = new pg.Client({ connectionString: url });

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    delete process.env.DATABASE_URL_POOLED;
    await admin.connect();
    await admin.query(`insert into neon_auth."user" (id, email, name) values ($1, 'a@example.test', 'A'), ($2, 'b@example.test', 'B') on conflict do nothing`, [A, B]);
    mod = await import("@/lib/db/server");
  });
  afterAll(async () => {
    await admin.query(`delete from neon_auth."user" where id in ($1, $2)`, [A, B]);
    await admin.end();
  });

  it("creates each user's own rows and nobody else's", async () => {
    const a = mod.createUserDb(A);
    expect((await a.from("profiles").upsert({ id: A, email: "a@example.test", full_name: "A" }, { onConflict: "id", ignoreDuplicates: true })).error).toBeNull();
    // Repeating is harmless (first-visit setup can race).
    expect((await a.from("profiles").upsert({ id: A, email: "a@example.test" }, { onConflict: "id", ignoreDuplicates: true })).error).toBeNull();
    expect((await a.from("user_preferences").upsert({ user_id: A }, { onConflict: "user_id", ignoreDuplicates: true })).error).toBeNull();
    const evil = await a.from("profiles").insert({ id: B, email: "x" });
    expect(evil.error?.code).toBe("42501");
  });

  it("returns supabase-style shapes: ISO timestamps, numbers, JSON and arrays", async () => {
    const a = mod.createUserDb(A);
    const { data: src, error } = await a
      .from("job_sources")
      .insert({ user_id: A, provider_name: "rss", source_type: "rss", display_name: "Feed A", configuration: { url: "https://example.test/feed" } })
      .select("*")
      .single();
    expect(error).toBeNull();
    expect(src.configuration).toEqual({ url: "https://example.test/feed" });
    expect(src.created_at).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
    const dup = await a.from("job_sources").insert({ user_id: A, provider_name: "rss", source_type: "rss", display_name: "Feed A", configuration: {} });
    expect(dup.error?.code).toBe("23505");

    const { data: job, error: jErr } = await a
      .from("jobs")
      .insert({ user_id: A, source_id: src.id, source_name: "rss", title: "HSE Engineer", job_url: "https://example.test/job/1", sources: [{ source_name: "rss", job_url: null }] })
      .select("id, sources")
      .single();
    expect(jErr).toBeNull();
    expect(job.sources).toEqual([{ source_name: "rss", job_url: null }]);
    expect((await a.from("job_matches").upsert({ user_id: A, job_id: job.id, score: 82, classification: "good", eligibility_status: "eligible", scoring_version: "test", matched_skills: ["ISO 45001"] }, { onConflict: "user_id,job_id" })).error).toBeNull();
    expect((await a.from("job_matches").upsert({ user_id: A, job_id: job.id, score: 85, classification: "strong", eligibility_status: "eligible", scoring_version: "test", matched_skills: ["ISO 45001"] }, { onConflict: "user_id,job_id" })).error).toBeNull();

    const { data: list } = await a.from("jobs").select("*, job_matches(*)").eq("user_id", A);
    expect(list).toHaveLength(1);
    expect(list![0].job_matches).toHaveLength(1);
    expect(list![0].job_matches[0].score).toBe(85);
    expect(list![0].job_matches[0].matched_skills).toEqual(["ISO 45001"]);

    const { error: appErr } = await a.from("applications").insert({ user_id: A, job_id: job.id });
    expect(appErr).toBeNull();
    const { data: apps } = await a.from("applications").select("id, status, jobs(title, company)");
    expect(apps![0].jobs).toEqual({ title: "HSE Engineer", company: null });

    const { count } = await a.from("jobs").select("id", { count: "exact", head: true });
    expect(count).toBe(1);

    const { data: q, error: qErr } = await a.from("search_queries").insert({ user_id: A, name: "Gulf", keywords: ["HSE Engineer", "EHS"] }).select("keywords").single();
    expect(qErr).toBeNull();
    expect(q.keywords).toEqual(["HSE Engineer", "EHS"]);
  });

  it("keeps user B away from user A's data", async () => {
    const b = mod.createUserDb(B);
    await b.from("profiles").upsert({ id: B, email: "b@example.test" }, { onConflict: "id", ignoreDuplicates: true });
    expect((await b.from("jobs").select("*")).data).toEqual([]);
    expect((await b.from("job_sources").select("*")).data).toEqual([]);
    const upd = await b.from("jobs").update({ title: "hijacked" }).eq("user_id", A).select("id");
    expect(upd.data).toEqual([]);
    const del = await b.from("job_sources").delete().eq("user_id", A).select("id");
    expect(del.data).toEqual([]);
    const { data } = await mod.createUserDb(A).from("jobs").select("title");
    expect(data![0].title).toBe("HSE Engineer");
  });

  it("counts API usage per user with the quota function", async () => {
    const a = mod.createUserDb(A);
    expect((await a.rpc("reserve_provider_request", { p_bucket: "test:x", p_limit: 2 })).data).toBe(true);
    expect((await a.rpc("reserve_provider_request", { p_bucket: "test:x", p_limit: 2 })).data).toBe(true);
    expect((await a.rpc("reserve_provider_request", { p_bucket: "test:x", p_limit: 2 })).data).toBe(false);
  });

  it("lets the owner connection list monitoring users (scheduler only)", async () => {
    const { data, error } = await mod.createOwnerDb().from("user_preferences").select("user_id").eq("monitoring_enabled", true);
    expect(error).toBeNull();
    expect(data!.map((r) => r.user_id)).toContain(A);
  });

  it("searches each planned slot once, whichever timer calls first", async () => {
    vi.stubEnv("CRON_SECRET", "s".repeat(40));
    vi.stubEnv("OWNER_EMAILS", "someone-else@example.test"); // due users stop before any real search
    // Far ahead, so older runs of other test users never count.
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2030-01-15T11:01:00Z") });
    vi.doMock("@/lib/auth/server", () => ({ getAuth: () => null })); // sign-in needs Next.js; the timer never uses it
    const { POST } = await import("@/app/api/cron/collect/route");
    const call = async (planned?: string, secret = "s".repeat(40)) => {
      const r = await POST(new Request("http://localhost/api/cron/collect", { method: "POST", headers: { authorization: `Bearer ${secret}`, ...(planned ? { "ce-vssscheduledat": planned } : {}) } }));
      return { status: r.status, ...(await r.json()) };
    };
    const a = mod.createUserDb(A);
    try {
      await a.from("monitoring_runs").delete().eq("user_id", A);
      // The last run was planned for 10:30 and started 14 minutes late.
      await a.from("monitoring_runs").insert({ user_id: A, trigger: "scheduled", status: "succeeded", scheduled_for: "2030-01-15T10:30:00Z", started_at: "2030-01-15T10:44:00Z", idempotency_key: "scheduled:2030-01-15T10:30:00.000Z" });
      expect(await call("2030-01-15T11:00:00.000Z")).toMatchObject({ status: 200, slot: "2030-01-15T11:00:00.000Z", not_due: 0 });
      // A repeat of the 10:30 call, arriving after 11:00, is not searched again.
      expect(await call("2030-01-15T10:31:30.000Z")).toMatchObject({ status: 200, slot: "2030-01-15T10:30:00.000Z", not_due: 1 });
      // The backup timer sends no planned time.
      expect(await call()).toMatchObject({ status: 200, slot: "2030-01-15T11:00:00.000Z", not_due: 0 });
      expect((await call("2030-01-15T11:00:00.000Z", "x".repeat(40))).status).toBe(401);
    } finally {
      await a.from("monitoring_runs").delete().eq("user_id", A);
      vi.useRealTimers();
      vi.doUnmock("@/lib/auth/server");
      vi.unstubAllEnvs();
    }
  });

  it("rejects a malformed user id before touching the database", () => {
    expect(() => mod.createUserDb("1'; drop table jobs; --")).toThrow("Invalid user id.");
  });

  it("shares one Jooble key between its sources and treats a used-up limit as a wait", async () => {
    const { runSources } = await import("@/lib/sources/ingest");
    const { candidate } = await import("./fixtures");
    const a = mod.createUserDb(A);
    await a.from("job_sources").delete().eq("user_id", A);
    vi.stubEnv("JOOBLE_API_KEYS", "ae=test-key");
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (_: unknown, init: { body: string }) => {
      const b = JSON.parse(init.body);
      asked.push(`${b.location}:${b.keywords}`);
      return Response.json({ totalCount: 0, jobs: [] });
    });
    for (const location of [undefined, "Qatar", "Oman"])
      await a.from("job_sources").insert({ user_id: A, provider_name: "jooble", source_type: "api", display_name: `Jooble ${location ?? "UAE"}`, configuration: { provider: "jooble", region: "ae", ...(location ? { location } : {}) }, ...(location === "Oman" ? { last_error: "today's limit of 100 requests is used up." } : {}) });
    const today = new Date().toISOString().slice(0, 10);
    const run = async () => {
      await a.from("monitoring_runs").delete().eq("user_id", A);
      const { data } = await a.from("job_sources").select("*").eq("user_id", A);
      return runSources({ db: a, userId: A, sources: data!, keywordSets: [{ keywords: ["T1", "T2", "T3", "T4", "T5", "T6"], countries: [], excluded_keywords: [] }], candidate, minimumScore: 70, trigger: "manual" });
    };
    try {
      // 97 of 100 used: one search each, then nothing left.
      await a.from("provider_usage").delete().eq("user_id", A);
      await a.from("provider_usage").insert({ user_id: A, bucket: "jooble:ae", usage_date: today, requests: 97 });
      expect((await run()).status).toBe("succeeded");
      expect(asked.sort()).toEqual(["Oman:T1", "Qatar:T1", "United Arab Emirates:T1"]);
      const r = await run();
      expect(asked).toHaveLength(3);
      expect(r.sources.filter((s) => s.status === "failed")).toEqual([]);
      const { data: left } = await a.from("job_sources").select("last_error, last_result").eq("user_id", A);
      expect(left!.map((s: { last_error: string | null }) => s.last_error)).toEqual([null, null, null]);
      expect(left!.map((s: { last_result: { next_title: number } }) => s.last_result.next_title)).toEqual([1, 1, 1]);
      // After the reset each one continues from its second title.
      await a.from("provider_usage").update({ requests: 97 }).eq("user_id", A);
      await run();
      expect(asked.slice(3).sort()).toEqual(["Oman:T2", "Qatar:T2", "United Arab Emirates:T2"]);
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });

  it("saves only HSE jobs from a search, and re-scores jobs saved under older rules", async () => {
    const { runSources } = await import("@/lib/sources/ingest");
    const { rescoreOutdated } = await import("@/lib/matching/rescore");
    const { candidate } = await import("./fixtures");
    const a = mod.createUserDb(A);
    for (const t of ["jobs", "job_sources", "monitoring_runs", "provider_usage"]) await a.from(t).delete().eq("user_id", A);
    vi.stubEnv("JOOBLE_API_KEYS", "sa=test-key");
    const snippet = "HSE procedures, permit to work, audits, inspections and regulatory compliance at a solar power plant with health and safety standards.";
    vi.stubGlobal("fetch", async () =>
      Response.json({ totalCount: 3, jobs: ["HSE Officer", "Mechanical Engineer", "Nurse Manager: Quality, Safety"].map((title, i) => ({ title, snippet, location: "Riyadh", company: `Co ${i}`, link: `https://sa.jooble.org/jdp/${i + 1}`, updated: new Date().toISOString(), id: i + 1 })) }),
    );
    try {
      await a.from("job_sources").insert({ user_id: A, provider_name: "jooble", source_type: "api", display_name: "Jooble", configuration: { provider: "jooble", region: "sa" } });
      const { data } = await a.from("job_sources").select("*").eq("user_id", A);
      const r = await runSources({ db: a, userId: A, sources: data!, keywordSets: [{ keywords: ["HSE Officer"], countries: [], excluded_keywords: [] }], candidate, minimumScore: 70, trigger: "manual" });
      expect(r.newJobs).toBe(1);
      expect(r.sources[0].notes).toContain("2 not HSE jobs skipped.");
      expect((await a.from("jobs").select("title").eq("user_id", A)).data).toEqual([{ title: "HSE Officer" }]);

      // A job an earlier version saved at 84%, with its alert.
      const { data: old } = await a.from("jobs").insert({ user_id: A, source_id: data![0].id, source_name: "Jooble", title: "I&C Engineer", description: snippet, job_url: "https://sa.jooble.org/jdp/99" }).select("id").single();
      await a.from("job_matches").insert({ user_id: A, job_id: old.id, score: 84, classification: "good", eligibility_status: "eligible", scoring_version: "deterministic-v2", feedback: "kept" });
      await a.from("notifications").insert({ user_id: A, title: "New 84% match", notification_type: "new_match", related_job_id: old.id, dedupe_key: "old" });
      expect(await rescoreOutdated(a, A, candidate)).toBe(1);
      expect(await rescoreOutdated(a, A, candidate)).toBe(0);
      const { data: m } = await a.from("job_matches").select("score, feedback").eq("job_id", old.id).single();
      expect(m.score).toBeLessThanOrEqual(40);
      expect(m.feedback).toBe("kept");
      expect((await a.from("notifications").select("read_at").eq("dedupe_key", "old").single()).data.read_at).not.toBeNull();
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });
});
