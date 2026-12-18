#!/usr/bin/env node
// Applies db/migrations/*.sql in order to DATABASE_URL (direct, not pooled),
// each in its own transaction, recording applied files in app.schema_migrations.
// Usage: node --env-file=.env.local scripts/migrate.mjs [--status]
import fs from "node:fs";
import path from "node:path";
import pg from "pg";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is not set.");
  process.exit(1);
}
const dir = path.join(import.meta.dirname, "..", "db", "migrations");
const files = fs.readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  await client.query("create schema if not exists app; create table if not exists app.schema_migrations (name text primary key, applied_at timestamptz not null default now())");
  const { rows } = await client.query("select name from app.schema_migrations");
  const done = new Set(rows.map((r) => r.name));
  if (process.argv.includes("--status")) {
    for (const f of files) console.log(`${done.has(f) ? "applied" : "pending"}  ${f}`);
    process.exit(0);
  }
  for (const f of files) {
    if (done.has(f)) continue;
    process.stdout.write(`applying ${f} ... `);
    await client.query("begin");
    try {
      await client.query(fs.readFileSync(path.join(dir, f), "utf8"));
      await client.query("insert into app.schema_migrations (name) values ($1)", [f]);
      await client.query("commit");
      console.log("ok");
    } catch (e) {
      await client.query("rollback");
      console.log("FAILED");
      throw e;
    }
  }
  console.log("Database is up to date.");
} finally {
  await client.end();
}
