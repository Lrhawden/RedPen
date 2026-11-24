/** Pure helpers for the admin area. */
export class NotAdminError extends Error { constructor() { super("Not allowed"); } }
/** Admin status comes from the caller's own profile row, read with their session (RLS applies). */
export function assertAdmin(row: { is_admin: boolean } | null | undefined): void {
  if (!row || row.is_admin !== true) throw new NotAdminError();
}

export interface CallRow { teacher_id: string; model: string | null; input_tokens: number | null; output_tokens: number | null; cache_read_tokens?: number | null; cache_write_tokens?: number | null; cost_usd: number | string | null; cost_credits?: number | string | null; latency_ms: number | null; ok: boolean | null; assessment: string | null }
export interface UsageGroup { key: string; calls: number; failed: number; tokens: number; cost: number; credits: number; knownUsd: number; knownCredits: number; avgLatencyMs: number; cacheReadTokens: number; cacheHitPct: number | null }
export function groupUsage(rows: CallRow[], by: (r: CallRow) => string): UsageGroup[] {
  const m = new Map<string, { calls: number; failed: number; tokens: number; cost: number; credits: number; knownUsd: number; knownCredits: number; lat: number; latN: number; cacheRead: number; input: number }>();
  for (const r of rows) {
    const k = by(r); const g = m.get(k) ?? { calls: 0, failed: 0, tokens: 0, cost: 0, credits: 0, knownUsd: 0, knownCredits: 0, lat: 0, latN: 0, cacheRead: 0, input: 0 };
    g.calls++; if (r.ok === false) g.failed++;
    g.tokens += (r.input_tokens ?? 0) + (r.output_tokens ?? 0);
    g.cacheRead += r.cache_read_tokens ?? 0;
    g.input += r.input_tokens ?? 0;
    g.cost += Number(r.cost_usd ?? 0);
    g.credits += Number(r.cost_credits ?? 0);
    if (r.cost_usd != null) g.knownUsd++;
    if (r.cost_credits != null) g.knownCredits++;
    if (r.latency_ms != null) { g.lat += r.latency_ms; g.latN++; }
    m.set(k, g);
  }
  return [...m].map(([key, g]) => ({ key, calls: g.calls, failed: g.failed, tokens: g.tokens, cost: Math.round(g.cost * 10000) / 10000, credits: Math.round(g.credits * 10000) / 10000, knownUsd: g.knownUsd, knownCredits: g.knownCredits, avgLatencyMs: g.latN ? Math.round(g.lat / g.latN) : 0, cacheReadTokens: g.cacheRead, cacheHitPct: g.input ? Math.round((g.cacheRead / g.input) * 1000) / 10 : null })).sort((a, b) => b.credits - a.credits || b.cost - a.cost || b.calls - a.calls);
}

export interface AccountActivity { user_id: string; email: string | null; full_name: string | null; school_name: string | null; joined_at: string; last_sign_in_at: string | null; sign_ins_30d: number; sign_ins_total: number; spend_this_month: number; spend_last_month: number; spend_total: number; ai_calls_total: number }
export interface MonthlySpend { user_id: string; month: string; ai_calls: number; spend_usd: number }

const csvCell = (v: string | number | null | undefined) => {
  const s = v == null ? "" : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};
/** CSV of estimated AI spend per account per month (US$, Anthropic list prices). */
export function monthlySpendCsv(accounts: AccountActivity[], months: MonthlySpend[]): string {
  const who = new Map(accounts.map((a) => [a.user_id, a]));
  const rows = [["Month", "Name", "School", "Email", "AI calls", "Estimated spend (US$)"]];
  for (const m of months) {
    const a = who.get(m.user_id);
    rows.push([m.month.slice(0, 7), a?.full_name ?? "Deleted account", a?.school_name ?? "", a?.email ?? "", String(m.ai_calls), Number(m.spend_usd).toFixed(4)]);
  }
  return rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

export interface QualityAnswer { agreement: string | null; needs_review: boolean; teacher_marks: number | null; marks: number | null; transcription_edited: boolean }
const pct = (n: number, d: number) => (d ? Math.round((n / d) * 1000) / 10 : null);
/** Anonymised quality: no names or ids leave this function. */
export function qualityStats(answers: QualityAnswer[], reports: { stats: unknown }[]) {
  const marked = answers.filter((a) => a.marks != null);
  const byType = new Map<string, { n: number; exact: number }>();
  for (const r of reports) {
    const s = r.stats as { byType?: { type: string; compared: number; exactPct: number | null }[] };
    for (const t of s.byType ?? []) { const c = byType.get(t.type) ?? { n: 0, exact: 0 }; c.n += t.compared; c.exact += Math.round(((t.exactPct ?? 0) / 100) * t.compared); byType.set(t.type, c); }
  }
  return {
    answers: marked.length,
    refereedPct: pct(marked.filter((a) => a.agreement === "refereed").length, marked.length),
    flaggedPct: pct(marked.filter((a) => a.needs_review).length, marked.length),
    readerErrorPct: pct(answers.filter((a) => a.transcription_edited).length, answers.length),
    markerErrorPct: pct(marked.filter((a) => a.teacher_marks != null && a.teacher_marks !== a.marks).length, marked.length),
    pilotReports: reports.length,
    agreementByType: [...byType].map(([type, v]) => ({ type, compared: v.n, exactPct: pct(v.exact, v.n) })),
  };
}
