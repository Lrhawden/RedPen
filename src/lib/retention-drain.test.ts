import { describe, expect, it } from "vitest";
import { drainRetentionCandidates } from "./retention.server";

type Row = { id: string; created_at: string; due: boolean };
const row = (n: number, due: boolean): Row => ({ id: `r${n}`, created_at: `2026-01-${String(n).padStart(2, "0")}`, due });

/** A table that serves pages oldest first and forgets rows once they are processed. */
function table(rows: Row[], pageSize: number) {
  let remaining = [...rows];
  const cursors: (string | null)[] = [];
  const processed: string[] = [];
  return {
    cursors, processed,
    fetch: async (after: string | null) => { cursors.push(after); return remaining.filter((r) => !after || r.created_at > after).slice(0, pageSize); },
    process: async (gone: Row[]) => { processed.push(...gone.map((r) => r.id)); const ids = new Set(gone.map((r) => r.id)); remaining = remaining.filter((r) => !ids.has(r.id)); },
  };
}

describe("retention candidate draining", () => {
  it("steps over rows that are not yet due to reach the due rows behind them", async () => {
    const t = table([row(1, false), row(2, false), row(3, true), row(4, true)], 2);
    const count = await drainRetentionCandidates(t.fetch, (r) => r.due, t.process, 2);
    expect(count).toBe(2);
    expect(t.processed).toEqual(["r3", "r4"]);
    expect(t.cursors).toEqual([null, "2026-01-02", "2026-01-04"]);
  });
  it("stops after a short page without asking again", async () => {
    const t = table([row(1, true)], 2);
    expect(await drainRetentionCandidates(t.fetch, (r) => r.due, t.process, 2)).toBe(1);
    expect(t.cursors).toEqual([null]);
  });
  it("never sends a list of skipped rows, however many there are", async () => {
    const t = table(Array.from({ length: 28 }, (_, i) => row(i + 1, false)), 2);
    expect(await drainRetentionCandidates(t.fetch, (r) => r.due, t.process, 2)).toBe(0);
    expect(t.cursors.every((c) => c === null || typeof c === "string")).toBe(true);
  });
  it("is bounded: a backlog larger than one run's allowance is left for the next run", async () => {
    const t = table(Array.from({ length: 28 }, (_, i) => row(i + 1, true)), 1);
    const count = await drainRetentionCandidates(t.fetch, (r) => r.due, t.process, 1);
    expect(count).toBe(20);
  });
});
