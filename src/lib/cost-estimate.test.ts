import { describe, expect, it } from "vitest";
import { estimateClassSet, type CallAverage } from "./cost-estimate";

const history: CallAverage[] = ([
  ["read_page", "readerA"], ["read_page", "readerB"], ["mark_script", "Strict"], ["mark_script", "Strict extended"], ["mark_script", "Meaning"], ["mark_script", "Meaning extended"], ["mark_script", "Sceptic"], ["referee", "Referee"], ["feedback", "Feedback"],
] as const).map(([kind, role]) => ({ kind, role, input_tokens: 1000, output_tokens: 100 }));
const base = { scripts: 2, pagesPerScript: 4, questionsPerScript: 12, extendedQuestions: 1, history };

describe("class-set credit estimate", () => {
  it("uses real token averages for every available role", () => {
    const result = estimateClassSet(base);
    expect(result.historicalRoles).toBe(result.totalRoles);
    expect(result.credits).toBeGreaterThan(0);
  });
  it("falls back to defaults when there is no history", () => {
    const result = estimateClassSet({ ...base, history: [] });
    expect(result.historicalRoles).toBe(0);
    expect(result.credits).toBeGreaterThan(0);
  });
  it("costs more for a paper with extended answers, which a stronger model marks three times", () => {
    expect(estimateClassSet({ ...base, extendedQuestions: 0 }).credits).toBeLessThan(estimateClassSet(base).credits);
  });
  it("leaves the three extended-answer markers out when the paper has no extended answer", () => {
    expect(estimateClassSet({ ...base, extendedQuestions: 0 }).totalRoles).toBe(estimateClassSet(base).totalRoles - 3);
  });
  it("scales with the number of scripts", () => {
    expect(estimateClassSet({ ...base, scripts: 4 }).credits).toBeCloseTo(2 * estimateClassSet(base).credits, 6);
  });
});
