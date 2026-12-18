import "server-only";
import { Pool, types, type PoolClient } from "pg";
import { createDb, type Db, type QueryExecutor, type SchemaInfo } from "./query";

// Return values in the same shapes supabase-js did: timestamps as ISO
// strings, numeric and bigint as numbers, dates as YYYY-MM-DD strings.
types.setTypeParser(1184, (v) => new Date(v).toISOString()); // timestamptz
types.setTypeParser(1114, (v) => new Date(`${v}Z`).toISOString()); // timestamp
types.setTypeParser(1082, (v) => v); // date
types.setTypeParser(1700, (v) => Number(v)); // numeric
types.setTypeParser(20, (v) => Number(v)); // int8

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isDatabaseConfigured(): boolean {
  return !!(process.env.DATABASE_URL_POOLED?.trim() || process.env.DATABASE_URL?.trim());
}

const globalForPool = globalThis as unknown as { __hseDbPool?: Pool; __hseDbSchema?: Promise<SchemaInfo> };

function pool(): Pool {
  if (!globalForPool.__hseDbPool) {
    const connectionString = process.env.DATABASE_URL_POOLED?.trim() || process.env.DATABASE_URL?.trim();
    if (!connectionString) throw new Error("DATABASE_URL is not set.");
    globalForPool.__hseDbPool = new Pool({ connectionString, max: 5, idleTimeoutMillis: 10_000, connectionTimeoutMillis: 10_000 });
    // An idle client can drop (for example when Neon scales to zero); don't crash the process.
    globalForPool.__hseDbPool.on("error", (err) => console.error("Database pool error:", err.message));
  }
  return globalForPool.__hseDbPool;
}

/** Table and column types of the public schema, loaded once per server process. */
function loadSchema(): Promise<SchemaInfo> {
  if (!globalForPool.__hseDbSchema) {
    globalForPool.__hseDbSchema = pool()
      .query<{ table_name: string; column_name: string; udt_name: string }>(
        "select table_name, column_name, udt_name from information_schema.columns where table_schema = 'public'",
      )
      .then((res) => {
        const info: SchemaInfo = new Map();
        for (const r of res.rows) {
          if (!info.has(r.table_name)) info.set(r.table_name, new Map());
          info.get(r.table_name)!.set(r.column_name, r.udt_name);
        }
        return info;
      })
      .catch((e) => {
        globalForPool.__hseDbSchema = undefined;
        throw e;
      });
  }
  return globalForPool.__hseDbSchema;
}

async function inTransaction<T>(setup: string | null, run: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool().connect();
  try {
    await client.query(setup ? `begin; ${setup}` : "begin");
    const result = await run(client);
    await client.query("commit");
    return result;
  } catch (e) {
    await client.query("rollback").catch(() => undefined);
    throw e;
  } finally {
    client.release();
  }
}

/**
 * Database access as one signed-in user. Each query runs in its own
 * transaction as the app_user role with app.user_id set, so the Row Level
 * Security policies decide what the user can read and change.
 */
export function createUserDb(userId: string): Db {
  if (!UUID.test(userId)) throw new Error("Invalid user id.");
  // userId is a validated UUID, so it is safe as a literal here.
  const setup = `set local role app_user; select set_config('app.user_id', '${userId.toLowerCase()}', true);`;
  const exec: QueryExecutor = {
    query: (sql, params) => inTransaction(setup, async (c) => {
      const r = await c.query(sql, params);
      return { rows: r.rows, rowCount: r.rowCount };
    }),
  };
  return createDb(exec, loadSchema);
}

/**
 * Database access as the owner, for the scheduled collector only. It is
 * not limited by Row Level Security, so every query must filter by user.
 */
export function createOwnerDb(): Db {
  const exec: QueryExecutor = {
    query: async (sql, params) => {
      const r = await pool().query(sql, params);
      return { rows: r.rows, rowCount: r.rowCount };
    },
  };
  return createDb(exec, loadSchema);
}
