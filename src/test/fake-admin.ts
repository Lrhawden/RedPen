/**
 * A small in-memory stand-in for the Supabase service client, for tests that run a whole job.
 * It keeps tables as arrays of rows and understands only the calls the jobs make. Joins are not
 * modelled: seed a row with its nested objects already in place.
 */
type Row = Record<string, unknown>;
type Filter = (row: Row) => boolean;

class Query implements PromiseLike<{ data: unknown; error: null; count: number }> {
  private filters: Filter[] = [];
  private action: "select" | "insert" | "update" | "delete" = "select";
  private payload: Row | Row[] | null = null;
  private one = false;

  constructor(private tables: Record<string, Row[]>, private table: string) {}

  private rows() { return (this.tables[this.table] ??= []); }
  /** Filters on a joined table ("questions.paper_id") are ignored, because joins are not modelled. */
  private where(column: string, test: (value: unknown) => boolean) {
    if (!column.includes(".")) this.filters.push((row) => test(row[column]));
    return this;
  }

  select() { return this; }
  order() { return this; }
  limit() { return this; }
  eq(column: string, value: unknown) { return this.where(column, (v) => v === value); }
  neq(column: string, value: unknown) { return this.where(column, (v) => v !== value); }
  in(column: string, values: unknown[]) { return this.where(column, (v) => values.includes(v)); }
  single() { this.one = true; return this; }
  maybeSingle() { this.one = true; return this; }
  insert(rows: Row | Row[]) { this.action = "insert"; this.payload = rows; return this; }
  update(patch: Row) { this.action = "update"; this.payload = patch; return this; }
  delete() { this.action = "delete"; return this; }
  upsert(rows: Row | Row[]) { return this.insert(rows); }

  private run() {
    const matches = (row: Row) => this.filters.every((f) => f(row));
    if (this.action === "insert") {
      const added = (Array.isArray(this.payload) ? this.payload : [this.payload!]).map((r) => ({ id: `${this.table}-${this.rows().length + Math.random()}`, ...r }));
      this.rows().push(...added);
      return added;
    }
    if (this.action === "update") {
      const hit = this.rows().filter(matches);
      for (const row of hit) Object.assign(row, this.payload);
      return hit;
    }
    if (this.action === "delete") {
      const hit = this.rows().filter(matches);
      this.tables[this.table] = this.rows().filter((row) => !matches(row));
      return hit;
    }
    return this.rows().filter(matches);
  }

  then<A, B>(resolve?: ((value: { data: unknown; error: null; count: number }) => A | PromiseLike<A>) | null, reject?: ((reason: unknown) => B | PromiseLike<B>) | null): PromiseLike<A | B> {
    const rows = this.run();
    return Promise.resolve({ data: this.one ? rows[0] ?? null : rows, error: null, count: rows.length }).then(resolve, reject);
  }
}

export function fakeAdmin(tables: Record<string, Row[]>) {
  const client = {
    tables,
    from: (table: string) => new Query(tables, table),
    storage: { from: () => ({
      download: async () => ({ data: { arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer }, error: null }),
      upload: async () => ({ error: null }),
    }) },
  };
  return client;
}
