import { describe, expect, it } from "vitest";
import { assertAdmin, groupUsage, monthlySpendCsv, NotAdminError, qualityStats } from "./admin-stats";
import { safeEqual } from "./inbound";

describe("monthly spend CSV", () => {
  it("names each account and quotes awkward cells", () => {
    const csv = monthlySpendCsv(
      [{ user_id: "u1", email: "a@school.uk", full_name: "Smith, Jo", school_name: 'High "School"', joined_at: "", last_sign_in_at: null, sign_ins_30d: 0, sign_ins_total: 0, spend_this_month: 0, spend_last_month: 0, spend_total: 0, ai_calls_total: 0 }],
      [{ user_id: "u1", month: "2026-11-01", ai_calls: 3, spend_usd: 0.12345 }, { user_id: "gone", month: "2026-10-01", ai_calls: 1, spend_usd: 0.5 }],
    );
    expect(csv).toBe('Month,Name,School,Email,AI calls,Estimated spend (US$)\r\n2026-11,"Smith, Jo","High ""School""",a@school.uk,3,0.1235\r\n2026-10,Deleted account,,,1,0.5000\r\n');
  });
});

describe("auth checks", () => {
  it("non-admins are refused", () => {
    expect(() => assertAdmin({ is_admin: false })).toThrow(NotAdminError);
    expect(() => assertAdmin(null)).toThrow(NotAdminError);
    expect(() => assertAdmin(undefined)).toThrow(NotAdminError);
    expect(() => assertAdmin({ is_admin: "true" } as never)).toThrow(NotAdminError);
  });
  it("admins pass", () => expect(() => assertAdmin({ is_admin: true })).not.toThrow());
  it("inbound webhook token must match exactly", () => {
    expect(safeEqual("", "secret")).toBe(false);
    expect(safeEqual("secret ", "secret")).toBe(false);
    expect(safeEqual("secret", "secret")).toBe(true);
  });
});

describe("admin stats", () => {
  it("groups usage", () => {
    const g = groupUsage([
      { teacher_id: "t", model: "a", input_tokens: 10, output_tokens: 5, cache_read_tokens: 5, cost_usd: "0.01", latency_ms: 100, ok: true, assessment: null },
      { teacher_id: "t", model: "a", input_tokens: 1, output_tokens: 1, cost_usd: 0.02, latency_ms: 300, ok: false, assessment: null },
      { teacher_id: "t", model: "b", input_tokens: 1, output_tokens: 1, cost_usd: 0, latency_ms: null, ok: true, assessment: null },
    ], (r) => r.model!);
    expect(g[0]).toEqual({ key: "a", calls: 2, failed: 1, tokens: 17, cost: 0.03, credits: 0, knownUsd: 2, knownCredits: 0, avgLatencyMs: 200, cacheReadTokens: 5, cacheHitPct: 45.5 });
  });
  it("quality percentages", () => {
    const q = qualityStats([
      { agreement: "refereed", needs_review: true, teacher_marks: 1, marks: 2, transcription_edited: true },
      { agreement: "unanimous", needs_review: false, teacher_marks: null, marks: 1, transcription_edited: false },
      { agreement: "majority", needs_review: false, teacher_marks: 1, marks: 1, transcription_edited: false },
      { agreement: null, needs_review: false, teacher_marks: null, marks: 2, transcription_edited: false },
    ], [{ stats: { byType: [{ type: "short", compared: 4, exactPct: 50 }] } }, { stats: { byType: [{ type: "short", compared: 6, exactPct: 100 }] } }]);
    expect(q).toMatchObject({ answers: 4, refereedPct: 25, flaggedPct: 25, readerErrorPct: 25, markerErrorPct: 25, agreementByType: [{ type: "short", compared: 10, exactPct: 80 }] });
  });
});
