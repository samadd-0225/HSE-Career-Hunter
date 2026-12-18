import { describe, expect, it } from "vitest";
import { createDb, parseSelect, type QueryExecutor, type SchemaInfo } from "@/lib/db/query";

const schema: SchemaInfo = new Map([
  ["jobs", new Map([["id", "uuid"], ["user_id", "uuid"], ["title", "text"], ["sources", "jsonb"], ["discovered_at", "timestamptz"], ["is_demo", "bool"], ["content_hash", "text"]])],
  ["job_matches", new Map([["id", "uuid"], ["job_id", "uuid"], ["user_id", "uuid"], ["overall_score", "int4"]])],
  ["applications", new Map([["id", "uuid"], ["job_id", "uuid"], ["status", "text"], ["user_id", "uuid"]])],
  ["search_queries", new Map([["id", "uuid"], ["user_id", "uuid"], ["keywords", "_text"]])],
  ["notifications", new Map([["id", "uuid"], ["user_id", "uuid"], ["dedupe_key", "text"], ["title", "text"]])],
]);

function recorder(rows: Record<string, unknown>[] = []) {
  const calls: { sql: string; params: unknown[] }[] = [];
  const exec: QueryExecutor = { query: async (sql, params) => (calls.push({ sql, params }), { rows, rowCount: rows.length }) };
  return { db: createDb(exec, async () => schema), calls };
}

describe("parseSelect", () => {
  it("splits top-level items and embeds", () => {
    expect(parseSelect("id, jobs(title, company)")).toEqual([
      { kind: "column", name: "id" },
      { kind: "embed", name: "jobs", children: [{ kind: "column", name: "title" }, { kind: "column", name: "company" }] },
    ]);
  });
  it("rejects anything that is not a plain identifier", () => {
    expect(() => parseSelect("id; drop table jobs")).toThrow();
  });
});

describe("query builder SQL", () => {
  it("binds every filter value as a parameter", async () => {
    const { db } = recorder();
    const { sql, params } = await db.from("jobs").select("id, title").eq("user_id", "u1").eq("is_demo", false).ilike("title", "%x' or 1=1 --%").order("discovered_at", { ascending: false }).limit(5).toSQL();
    expect(sql).toBe(`select t."id", t."title" from public."jobs" t where t."user_id" = $1 and t."is_demo" = $2 and t."title" ilike $3 order by t."discovered_at" desc limit 5`);
    expect(params).toEqual(["u1", false, "%x' or 1=1 --%"]);
  });

  it("refuses unknown tables and columns", async () => {
    const { db } = recorder();
    expect((await db.from("auth_users").select("*")).error?.code).toBe("42P01");
    expect((await db.from("jobs").select("password")).error?.code).toBe("42703");
    expect((await db.from("jobs").select("*").eq("title\" = '' or true --", 1)).error).not.toBeNull();
    expect((await db.from("jobs").select("count(*)")).error?.code).toBe("PGRST200");
  });

  it("builds to-one and to-many embeds as JSON subqueries", async () => {
    const { db } = recorder();
    const one = await db.from("applications").select("id, jobs(title)").toSQL();
    expect(one.sql).toContain(`(select to_json(x) from (select t_jobs."title" from public."jobs" t_jobs where t_jobs."id" = t."job_id" limit 1) x) as "jobs"`);
    const many = await db.from("jobs").select("*, job_matches(*)").toSQL();
    expect(many.sql).toContain(`coalesce((select json_agg(to_json(x)) from (select t_job_matches.* from public."job_matches" t_job_matches where t_job_matches."job_id" = t."id") x), '[]'::json) as "job_matches"`);
  });

  it("serialises jsonb as JSON but keeps text[] as arrays", async () => {
    const { db } = recorder();
    const a = await db.from("jobs").insert({ title: "HSE", sources: [{ a: 1 }] }).select("id").toSQL();
    expect(a.sql).toBe(`insert into public."jobs" as t ("title", "sources") values ($1, $2) returning t."id"`);
    expect(a.params).toEqual(["HSE", '[{"a":1}]']);
    const b = await db.from("search_queries").insert({ keywords: ["HSE", "EHS"] }).toSQL();
    expect(b.params).toEqual([["HSE", "EHS"]]);
  });

  it("builds multi-row upserts, with do nothing for ignoreDuplicates", async () => {
    const { db } = recorder();
    const u = await db.from("notifications").upsert([{ user_id: "u", dedupe_key: "k1", title: "A" }, { user_id: "u", dedupe_key: "k2" }], { onConflict: "user_id,dedupe_key", ignoreDuplicates: true }).toSQL();
    expect(u.sql).toBe(`insert into public."notifications" as t ("user_id", "dedupe_key", "title") values ($1, $2, $3), ($4, $5, default) on conflict ("user_id", "dedupe_key") do nothing`);
    const v = await db.from("job_matches").upsert({ user_id: "u", job_id: "j", overall_score: 80 }, { onConflict: "user_id,job_id" }).toSQL();
    expect(v.sql).toContain(`on conflict ("user_id", "job_id") do update set "overall_score" = excluded."overall_score"`);
  });

  it("refuses update or delete without a filter", async () => {
    const { db, calls } = recorder();
    expect((await db.from("jobs").update({ title: "x" })).error?.message).toMatch(/Refusing/);
    expect((await db.from("jobs").delete()).error?.message).toMatch(/Refusing/);
    expect(calls).toHaveLength(0);
  });

  it("handles in(), null equality and empty lists", async () => {
    const { db } = recorder();
    expect((await db.from("jobs").select("id").in("content_hash", ["a", "b"]).toSQL()).sql).toContain(`t."content_hash" in ($1, $2)`);
    expect((await db.from("jobs").select("id").in("content_hash", []).toSQL()).sql).toContain("where false");
    expect((await db.from("jobs").select("id").eq("title", null).toSQL()).sql).toContain(`t."title" is null`);
  });
});

describe("results", () => {
  it("single() errors on zero rows; maybeSingle() returns null", async () => {
    const empty = recorder([]);
    expect((await empty.db.from("jobs").select("*").eq("id", "x").single()).error?.code).toBe("PGRST116");
    const r = await empty.db.from("jobs").select("*").eq("id", "x").maybeSingle();
    expect(r).toEqual({ data: null, error: null, count: null });
  });

  it("count with head runs only a count query", async () => {
    const { db, calls } = recorder([{ count: 3 }]);
    const r = await db.from("jobs").select("id", { count: "exact", head: true }).eq("user_id", "u");
    expect(r.count).toBe(3);
    expect(r.data).toBeNull();
    expect(calls).toEqual([{ sql: `select count(*)::int as count from public."jobs" t where t."user_id" = $1`, params: ["u"] }]);
  });

  it("returns database errors with their code instead of throwing", async () => {
    const exec: QueryExecutor = { query: async () => { throw Object.assign(new Error("duplicate key"), { code: "23505" }); } };
    const db = createDb(exec, async () => schema);
    const r = await db.from("jobs").insert({ title: "x" });
    expect(r.error).toEqual({ message: "duplicate key", code: "23505", details: undefined });
  });

  it("only allows known rpc functions, with named parameters", async () => {
    const { db, calls } = recorder([{ result: true }]);
    expect((await db.rpc("reserve_provider_request", { p_bucket: "jooble:us", p_limit: 100 })).data).toBe(true);
    expect(calls[0]).toEqual({ sql: `select public."reserve_provider_request"("p_bucket" => $1, "p_limit" => $2) as result`, params: ["jooble:us", 100] });
    expect((await db.rpc("pg_sleep", { seconds: 10 })).error).not.toBeNull();
  });
});
