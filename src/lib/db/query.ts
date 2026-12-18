/**
 * A small query builder over node-postgres with the same call shape the app
 * used with supabase-js: from().select().eq().order().limit().single(),
 * insert/update/upsert/delete, rpc, and { count: "exact", head: true }.
 *
 * Every identifier is checked against the live schema (tables, columns,
 * relations) and every value is sent as a bind parameter, so nothing a user
 * types is ever spliced into SQL text. Errors come back as { error } in the
 * same way supabase-js returned them; nothing is thrown for a failed query.
 */

export interface DbError {
  message: string;
  code: string;
  details?: string;
}

export interface DbResult<T> {
  data: T | null;
  error: DbError | null;
  count: number | null;
}

export interface QueryExecutor {
  query(sql: string, params: unknown[]): Promise<{ rows: Record<string, unknown>[]; rowCount: number | null }>;
}

/** Column name → Postgres type name (udt_name), per table. */
export type SchemaInfo = Map<string, Map<string, string>>;

export interface Relation {
  /** "one": this row points at the other table; "many": the other table points at this row. */
  kind: "one" | "many";
  table: string;
  localColumn: string;
  foreignColumn: string;
}

/** Embedded relations the app uses, as supabase-js resolved them from foreign keys. */
export const RELATIONS: Record<string, Relation> = {
  "applications.jobs": { kind: "one", table: "jobs", localColumn: "job_id", foreignColumn: "id" },
  "recruiter_contacts.jobs": { kind: "one", table: "jobs", localColumn: "job_id", foreignColumn: "id" },
  "email_drafts.applications": { kind: "one", table: "applications", localColumn: "application_id", foreignColumn: "id" },
  "job_matches.jobs": { kind: "one", table: "jobs", localColumn: "job_id", foreignColumn: "id" },
  "jobs.job_matches": { kind: "many", table: "job_matches", localColumn: "id", foreignColumn: "job_id" },
};

/** Database functions the app may call with rpc(). */
export const RPC_FUNCTIONS = new Set(["reserve_provider_request"]);

const IDENT = /^[a-z_][a-z0-9_]*$/;

class QueryError extends Error {
  constructor(message: string, readonly code = "APP01") {
    super(message);
  }
}

function q(ident: string): string {
  if (!IDENT.test(ident)) throw new QueryError(`Invalid identifier: ${ident}`);
  return `"${ident}"`;
}

type FilterOp = "eq" | "neq" | "gt" | "gte" | "lt" | "lte" | "in" | "ilike" | "is";
interface Filter {
  column: string;
  op: FilterOp;
  value: unknown;
}

type Operation = "select" | "insert" | "update" | "upsert" | "delete";

interface SelectItem {
  kind: "star" | "column" | "embed";
  name?: string;
  children?: SelectItem[];
}

/** Splits a select string such as "id, jobs(title, company)" at top-level commas. */
export function parseSelect(input: string): SelectItem[] {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const ch of input) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (depth < 0) throw new QueryError("Unbalanced parentheses in select");
    if (ch === "," && depth === 0) {
      parts.push(current);
      current = "";
    } else current += ch;
  }
  if (depth !== 0) throw new QueryError("Unbalanced parentheses in select");
  parts.push(current);
  return parts
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p): SelectItem => {
      if (p === "*") return { kind: "star" };
      const embed = /^([a-z_][a-z0-9_]*)\s*\(([\s\S]*)\)$/.exec(p);
      if (embed) return { kind: "embed", name: embed[1], children: parseSelect(embed[2]) };
      if (!IDENT.test(p)) throw new QueryError(`Unsupported select item: ${p}`);
      return { kind: "column", name: p };
    });
}

// Rows are untyped by default, as they were with supabase-js without generated types.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export class QueryBuilder<Row = any, Result = Row[]> implements PromiseLike<DbResult<Result>> {
  private op: Operation = "select";
  private columns = "*";
  private returning: string | null = null;
  private filters: Filter[] = [];
  private orders: { column: string; ascending: boolean }[] = [];
  private limitCount: number | null = null;
  private mode: "many" | "single" | "maybeSingle" = "many";
  private countMode = false;
  private headOnly = false;
  private values: Record<string, unknown>[] = [];
  private onConflict: string[] = [];
  private ignoreDuplicates = false;

  constructor(
    private readonly table: string,
    private readonly exec: QueryExecutor,
    private readonly schema: () => Promise<SchemaInfo>,
  ) {}

  select(columns = "*", opts?: { count?: "exact"; head?: boolean }): QueryBuilder<Row, Result> {
    if (this.op === "select") {
      this.columns = columns;
      this.countMode = opts?.count === "exact";
      this.headOnly = !!opts?.head;
    } else {
      this.returning = columns;
    }
    return this;
  }

  insert(values: Record<string, unknown> | Record<string, unknown>[]): QueryBuilder<Row, Result> {
    this.op = "insert";
    this.values = Array.isArray(values) ? values : [values];
    return this;
  }

  upsert(values: Record<string, unknown> | Record<string, unknown>[], opts?: { onConflict?: string; ignoreDuplicates?: boolean }): QueryBuilder<Row, Result> {
    this.op = "upsert";
    this.values = Array.isArray(values) ? values : [values];
    this.onConflict = (opts?.onConflict ?? "id").split(",").map((s) => s.trim());
    this.ignoreDuplicates = !!opts?.ignoreDuplicates;
    return this;
  }

  update(values: Record<string, unknown>): QueryBuilder<Row, Result> {
    this.op = "update";
    this.values = [values];
    return this;
  }

  delete(): QueryBuilder<Row, Result> {
    this.op = "delete";
    return this;
  }

  private filter(column: string, op: FilterOp, value: unknown): QueryBuilder<Row, Result> {
    this.filters.push({ column, op, value });
    return this;
  }
  eq(column: string, value: unknown) { return this.filter(column, "eq", value); }
  neq(column: string, value: unknown) { return this.filter(column, "neq", value); }
  gt(column: string, value: unknown) { return this.filter(column, "gt", value); }
  gte(column: string, value: unknown) { return this.filter(column, "gte", value); }
  lt(column: string, value: unknown) { return this.filter(column, "lt", value); }
  lte(column: string, value: unknown) { return this.filter(column, "lte", value); }
  in(column: string, values: readonly unknown[]) { return this.filter(column, "in", [...values]); }
  ilike(column: string, pattern: string) { return this.filter(column, "ilike", pattern); }
  is(column: string, value: null | boolean) { return this.filter(column, "is", value); }

  order(column: string, opts?: { ascending?: boolean }): QueryBuilder<Row, Result> {
    this.orders.push({ column, ascending: opts?.ascending ?? true });
    return this;
  }

  limit(n: number): QueryBuilder<Row, Result> {
    if (!Number.isInteger(n) || n < 0) throw new QueryError("limit must be a non-negative integer");
    this.limitCount = n;
    return this;
  }

  single<R = Row>(): QueryBuilder<Row, R> {
    this.mode = "single";
    return this as unknown as QueryBuilder<Row, R>;
  }

  maybeSingle<R = Row>(): QueryBuilder<Row, R | null> {
    this.mode = "maybeSingle";
    return this as unknown as QueryBuilder<Row, R | null>;
  }

  then<R1 = DbResult<Result>, R2 = never>(
    onfulfilled?: ((value: DbResult<Result>) => R1 | PromiseLike<R1>) | null,
    onrejected?: ((reason: unknown) => R2 | PromiseLike<R2>) | null,
  ): PromiseLike<R1 | R2> {
    return this.execute().then(onfulfilled, onrejected);
  }

  /** Builds the SQL without running it (used by tests). */
  async toSQL(): Promise<{ sql: string; params: unknown[] }> {
    const schema = await this.schema();
    return new SqlBuilder(this.table, schema).build(this.state());
  }

  private state(): BuildState {
    return {
      op: this.op,
      columns: this.columns,
      returning: this.returning,
      filters: this.filters,
      orders: this.orders,
      limit: this.limitCount,
      mode: this.mode,
      countMode: this.countMode,
      headOnly: this.headOnly,
      values: this.values,
      onConflict: this.onConflict,
      ignoreDuplicates: this.ignoreDuplicates,
    };
  }

  private async execute(): Promise<DbResult<Result>> {
    try {
      const schema = await this.schema();
      const state = this.state();
      const builder = new SqlBuilder(this.table, schema);
      if (state.op === "select" && state.countMode) {
        const countSql = builder.buildCount(state);
        const res = await this.exec.query(countSql.sql, countSql.params);
        const count = Number(res.rows[0]?.count ?? 0);
        if (state.headOnly) return { data: null, error: null, count };
        const main = await this.runMain(builder, state);
        return { ...main, count };
      }
      return await this.runMain(builder, state);
    } catch (e) {
      return { data: null, error: toDbError(e), count: null };
    }
  }

  private async runMain(builder: SqlBuilder, state: BuildState): Promise<DbResult<Result>> {
    const { sql, params } = builder.build(state);
    const res = await this.exec.query(sql, params);
    const rows = res.rows;
    const wantsRows = state.op === "select" || state.returning !== null;
    if (!wantsRows) return { data: null, error: null, count: null };
    if (state.mode === "many") return { data: rows as Result, error: null, count: null };
    if (rows.length > 1) {
      return { data: null, error: { message: "More than one row was returned where one was expected.", code: "PGRST116" }, count: null };
    }
    if (rows.length === 0) {
      if (state.mode === "maybeSingle") return { data: null, error: null, count: null };
      return { data: null, error: { message: "No matching row was found.", code: "PGRST116" }, count: null };
    }
    return { data: rows[0] as Result, error: null, count: null };
  }
}

interface BuildState {
  op: Operation;
  columns: string;
  returning: string | null;
  filters: Filter[];
  orders: { column: string; ascending: boolean }[];
  limit: number | null;
  mode: "many" | "single" | "maybeSingle";
  countMode: boolean;
  headOnly: boolean;
  values: Record<string, unknown>[];
  onConflict: string[];
  ignoreDuplicates: boolean;
}

class SqlBuilder {
  private params: unknown[] = [];
  constructor(
    private readonly table: string,
    private readonly schema: SchemaInfo,
  ) {
    if (!schema.has(table)) throw new QueryError(`Unknown table: ${table}`, "42P01");
  }

  private param(value: unknown): string {
    this.params.push(value);
    return `$${this.params.length}`;
  }

  private columnsOf(table: string): Map<string, string> {
    const cols = this.schema.get(table);
    if (!cols) throw new QueryError(`Unknown table: ${table}`, "42P01");
    return cols;
  }

  private col(table: string, column: string): string {
    if (!this.columnsOf(table).has(column)) throw new QueryError(`Column ${table}.${column} does not exist`, "42703");
    return q(column);
  }

  /** Converts a JS value for a column: JSON for json/jsonb, otherwise as-is. */
  private valueFor(table: string, column: string, value: unknown): unknown {
    const type = this.columnsOf(table).get(column);
    if ((type === "jsonb" || type === "json") && value !== null && value !== undefined) return JSON.stringify(value);
    if (value instanceof Date) return value.toISOString();
    return value;
  }

  private selectList(table: string, alias: string, items: SelectItem[]): string {
    const out: string[] = [];
    for (const item of items) {
      if (item.kind === "star") out.push(`${alias}.*`);
      else if (item.kind === "column") out.push(`${alias}.${this.col(table, item.name!)}`);
      else {
        const rel = RELATIONS[`${table}.${item.name}`];
        if (!rel) throw new QueryError(`No relation ${table} → ${item.name}`, "PGRST200");
        const sub = `${alias}_${item.name}`;
        const inner = this.selectList(rel.table, sub, item.children ?? [{ kind: "star" }]);
        const join = `${sub}.${this.col(rel.table, rel.foreignColumn)} = ${alias}.${this.col(table, rel.localColumn)}`;
        if (rel.kind === "one") {
          out.push(`(select to_json(x) from (select ${inner} from public.${q(rel.table)} ${sub} where ${join} limit 1) x) as ${q(item.name!)}`);
        } else {
          out.push(`coalesce((select json_agg(to_json(x)) from (select ${inner} from public.${q(rel.table)} ${sub} where ${join}) x), '[]'::json) as ${q(item.name!)}`);
        }
      }
    }
    return out.join(", ");
  }

  private where(filters: Filter[], alias: string): string {
    if (filters.length === 0) return "";
    const parts = filters.map((f) => {
      const c = `${alias}.${this.col(this.table, f.column)}`;
      switch (f.op) {
        case "eq":
          return f.value === null ? `${c} is null` : `${c} = ${this.param(this.valueFor(this.table, f.column, f.value))}`;
        case "neq":
          return f.value === null ? `${c} is not null` : `${c} is distinct from ${this.param(this.valueFor(this.table, f.column, f.value))}`;
        case "gt":
          return `${c} > ${this.param(f.value)}`;
        case "gte":
          return `${c} >= ${this.param(f.value)}`;
        case "lt":
          return `${c} < ${this.param(f.value)}`;
        case "lte":
          return `${c} <= ${this.param(f.value)}`;
        case "in": {
          const list = f.value as unknown[];
          if (list.length === 0) return "false";
          return `${c} in (${list.map((v) => this.param(v)).join(", ")})`;
        }
        case "ilike":
          return `${c} ilike ${this.param(f.value)}`;
        case "is":
          if (f.value === null) return `${c} is null`;
          if (f.value === true) return `${c} is true`;
          if (f.value === false) return `${c} is false`;
          throw new QueryError("is() accepts null, true or false");
      }
    });
    return ` where ${parts.join(" and ")}`;
  }

  private orderBy(orders: { column: string; ascending: boolean }[], alias: string): string {
    if (orders.length === 0) return "";
    return ` order by ${orders.map((o) => `${alias}.${this.col(this.table, o.column)} ${o.ascending ? "asc" : "desc"}`).join(", ")}`;
  }

  private returningClause(state: BuildState): string {
    if (state.returning === null) return "";
    const list = this.selectList(this.table, "t", parseSelect(state.returning));
    return list;
  }

  buildCount(state: BuildState): { sql: string; params: unknown[] } {
    this.params = [];
    const sql = `select count(*)::int as count from public.${q(this.table)} t${this.where(state.filters, "t")}`;
    return { sql, params: this.params };
  }

  build(state: BuildState): { sql: string; params: unknown[] } {
    this.params = [];
    const table = `public.${q(this.table)}`;
    switch (state.op) {
      case "select": {
        const list = this.selectList(this.table, "t", parseSelect(state.columns));
        let sql = `select ${list} from ${table} t${this.where(state.filters, "t")}${this.orderBy(state.orders, "t")}`;
        if (state.limit !== null) sql += ` limit ${state.limit}`;
        return { sql, params: this.params };
      }
      case "insert":
      case "upsert": {
        if (state.values.length === 0) throw new QueryError("Nothing to insert");
        const keys = [...new Set(state.values.flatMap((v) => Object.keys(v).filter((k) => v[k] !== undefined)))];
        if (keys.length === 0) throw new QueryError("Nothing to insert");
        const cols = keys.map((k) => this.col(this.table, k));
        const rows = state.values.map(
          (v) => `(${keys.map((k) => (v[k] === undefined ? "default" : this.param(this.valueFor(this.table, k, v[k])))).join(", ")})`,
        );
        let sql = `insert into ${table} as t (${cols.join(", ")}) values ${rows.join(", ")}`;
        if (state.op === "upsert") {
          const conflict = state.onConflict.map((c) => this.col(this.table, c));
          const updates = keys.filter((k) => !state.onConflict.includes(k));
          if (state.ignoreDuplicates || updates.length === 0) sql += ` on conflict (${conflict.join(", ")}) do nothing`;
          else sql += ` on conflict (${conflict.join(", ")}) do update set ${updates.map((k) => `${q(k)} = excluded.${q(k)}`).join(", ")}`;
        }
        const ret = this.returningClause(state);
        if (ret) sql += ` returning ${ret}`;
        return { sql, params: this.params };
      }
      case "update": {
        const values = state.values[0];
        const keys = Object.keys(values).filter((k) => values[k] !== undefined);
        if (keys.length === 0) throw new QueryError("Nothing to update");
        if (state.filters.length === 0) throw new QueryError("Refusing to update every row: add a filter");
        const sets = keys.map((k) => `${this.col(this.table, k)} = ${this.param(this.valueFor(this.table, k, values[k]))}`);
        let sql = `update ${table} t set ${sets.join(", ")}${this.where(state.filters, "t")}`;
        const ret = this.returningClause(state);
        if (ret) sql += ` returning ${ret}`;
        return { sql, params: this.params };
      }
      case "delete": {
        if (state.filters.length === 0) throw new QueryError("Refusing to delete every row: add a filter");
        let sql = `delete from ${table} t${this.where(state.filters, "t")}`;
        const ret = this.returningClause(state);
        if (ret) sql += ` returning ${ret}`;
        return { sql, params: this.params };
      }
    }
  }
}

export function toDbError(e: unknown): DbError {
  if (e instanceof QueryError) return { message: e.message, code: e.code };
  const err = e as { message?: string; code?: string; detail?: string };
  return { message: err?.message ?? "Database error", code: err?.code ?? "UNKNOWN", details: err?.detail };
}

export interface Db {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  from<Row = any>(table: string): QueryBuilder<Row>;
  rpc<T = unknown>(fn: string, args: Record<string, unknown>): Promise<DbResult<T>>;
}

export function createDb(exec: QueryExecutor, schema: () => Promise<SchemaInfo>): Db {
  return {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    from: <Row = any>(table: string) => new QueryBuilder<Row>(table, exec, schema),
    async rpc<T = unknown>(fn: string, args: Record<string, unknown>): Promise<DbResult<T>> {
      try {
        if (!RPC_FUNCTIONS.has(fn)) throw new QueryError(`Function ${fn} is not allowed`, "42883");
        const keys = Object.keys(args);
        const params = keys.map((k) => args[k]);
        const named = keys.map((k, i) => `${q(k)} => $${i + 1}`).join(", ");
        const res = await exec.query(`select public.${q(fn)}(${named}) as result`, params);
        return { data: (res.rows[0]?.result ?? null) as T, error: null, count: null };
      } catch (e) {
        return { data: null, error: toDbError(e), count: null };
      }
    },
  };
}
