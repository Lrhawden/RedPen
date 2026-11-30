import { describe, expect, it } from "vitest";
import { SLIP_SCHEME_MAX, SNIP_BOTTOM, SNIP_PAD, SNIP_TOP, questionSnips, slipMarking, slipScheme, type SnipRegion } from "./retry-snip";

const r = (question_id: string, page_number: number, y: number, h: number, x = 0.1, w = 0.8): SnipRegion => ({ question_id, page_number, x, y, w, h });
const order = ["1", "2a", "2b", "3"];

describe("questionSnips", () => {
  it("runs from the previous question's last box on the page to the end of its own", () => {
    const regions = [r("1", 1, 0.2, 0.1), r("2a", 1, 0.5, 0.05), r("2a", 1, 0.6, 0.05), r("2b", 1, 0.8, 0.1)];
    const [s] = questionSnips("2b", order, regions);
    expect(s!.page_number).toBe(1);
    expect(s!.rect.y).toBeCloseTo(0.65 + SNIP_PAD);
    expect(s!.rect.y + s!.rect.h).toBeCloseTo(0.9 + SNIP_PAD);
    expect(s!.rect.x).toBeLessThan(0.1);
    expect(s!.rect.x + s!.rect.w).toBeGreaterThan(0.9);
  });
  it("starts below the header when it is the first question on its page", () => {
    expect(questionSnips("1", order, [r("1", 1, 0.2, 0.1)])[0]!.rect.y).toBe(SNIP_TOP);
  });
  it("ignores later questions and other pages", () => {
    const regions = [r("3", 2, 0.1, 0.1), r("1", 1, 0.3, 0.1), r("2a", 2, 0.5, 0.1)];
    expect(questionSnips("2a", order, regions)[0]!.rect.y).toBe(SNIP_TOP);
  });
  it("gives one piece per page an answer runs over", () => {
    const regions = [r("1", 1, 0.1, 0.1), r("2a", 1, 0.7, 0.2), r("2a", 2, 0.05, 0.3)];
    expect(questionSnips("2a", order, regions).map((s) => s.page_number)).toEqual([1, 2]);
  });
  it("stops above the footer", () => {
    const [s] = questionSnips("1", order, [r("1", 1, 0.8, 0.199)]);
    expect(s!.rect.y + s!.rect.h).toBeCloseTo(SNIP_BOTTOM);
  });
  it("has nothing for a question without answer boxes", () => {
    expect(questionSnips("3", order, [r("1", 1, 0.2, 0.1)])).toEqual([]);
  });
});

describe("slipScheme", () => {
  it("drops the marker's note on differing marks and blank lines", () => {
    expect(slipScheme("weight decreases (1)\n\nless g on the Moon (1)\nMark scheme note: the mark scheme gives this answer 2 marks; the question paper gives 3.")).toBe("weight decreases (1)\nless g on the Moon (1)");
  });
});

describe("slipMarking", () => {
  const levels = "Answers will be credited according to candidate's deployment of knowledge. " + "Level 3 (5-6): sequence of operations. ".repeat(20);
  it("prints the breakdown's marking points when there are some", () => {
    expect(slipMarking(["Any two of these, 1 mark each:", "  tail to swim (1)", ""], "model", levels)).toBe("Any two of these, 1 mark each:\ntail to swim (1)");
  });
  it("keeps a short mark scheme when there are none", () => {
    expect(slipMarking([], "model", "weight decreases (1)\n\nless g (1)")).toBe("weight decreases (1)\nless g (1)");
  });
  it("gives the model answer instead of a long level-marked scheme", () => {
    expect(levels.length).toBeGreaterThan(SLIP_SCHEME_MAX);
    expect(slipMarking([], "Measure 25 cm3 of acid...", levels)).toBe("Measure 25 cm3 of acid...");
    expect(slipMarking([], "", levels)).toBe(levels.trim());
  });
});
