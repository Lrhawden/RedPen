import { describe, expect, it } from "vitest";
import { doubledOutputTokens, MARKING_MAX_OUTPUT_TOKENS, markingOutputTokens, readingOutputTokens } from "./output-limits";

describe("AI output limits", () => {
  it("gives reading at least 2000 tokens", () => {
    expect(readingOutputTokens(1)).toBe(2000);
    expect(readingOutputTokens(12)).toBe(2700);
  });
  it("gives marking at least 4000 and at most 16000 tokens", () => {
    expect(markingOutputTokens(500)).toBe(4000);
    expect(markingOutputTokens(9000)).toBe(9000);
    expect(markingOutputTokens(20000)).toBe(MARKING_MAX_OUTPUT_TOKENS);
  });
  it("doubles both explicit and default budgets for one truncation retry", () => {
    expect(doubledOutputTokens(2000)).toBe(4000);
    expect(doubledOutputTokens(undefined)).toBe(8000);
  });
});
