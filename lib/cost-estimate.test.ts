import { describe, expect, it } from "vitest";
import { estimateClassSet, type CallAverage } from "./cost-estimate";

const history: CallAverage[] = ([
  ["read_page", "readerA"], ["read_page", "readerB"], ["mark_script", "Strict"], ["mark_script", "Meaning"], ["mark_script", "Sceptic"], ["referee", "Referee"], ["feedback", "Feedback"],
] as const).map(([kind, role]) => ({ kind, role, input_tokens: 1000, output_tokens: 100 }));

describe("class-set credit estimate", () => {
  it("uses real token averages for every available role", () => {
    const result = estimateClassSet({ profile: "economy", mode: "standard", scripts: 2, pagesPerScript: 4, questionsPerScript: 12, history });
    expect(result.historicalRoles).toBe(result.totalRoles);
    expect(result.credits).toBeGreaterThan(0);
  });
  it("Economy is cheaper than Premium for identical work", () => {
    const base = { mode: "thorough" as const, scripts: 1, pagesPerScript: 4, questionsPerScript: 12, history };
    expect(estimateClassSet({ ...base, profile: "economy" }).credits).toBeLessThan(estimateClassSet({ ...base, profile: "premium" }).credits);
  });
  it("Quick excludes the second reader and additional markers", () => {
    const base = { profile: "premium" as const, scripts: 1, pagesPerScript: 4, questionsPerScript: 12, history };
    expect(estimateClassSet({ ...base, mode: "quick" }).credits).toBeLessThan(estimateClassSet({ ...base, mode: "thorough" }).credits);
  });
});
