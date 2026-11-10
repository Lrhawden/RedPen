import { describe, expect, it } from "vitest";
import { assertAdmin, groupUsage, NotAdminError, qualityStats } from "./admin-stats";
import { safeEqual } from "./inbound";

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
