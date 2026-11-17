import { describe, expect, it } from "vitest";
import { ALL_FILTER, compareTriage, passes, triage, triageGroup } from "./review-triage";

describe("triage", () => {
  it("takes a routine check alone as low severity and low uncertainty", () => {
    expect(triage(["6-mark question"])).toEqual({ types: ["routine"], severity: "low", uncertainty: "low", spread: 0 });
  });
  it("takes an answer that was not found as high on both", () => {
    expect(triage(["answer not found"])).toMatchObject({ types: ["reading"], severity: "high", uncertainty: "high" });
  });
  it("takes the most serious of several flags, and lists each type", () => {
    expect(triage(["graph or diagram", "AI unsure", "possible misread"])).toMatchObject({ types: ["reading", "marking", "routine"], severity: "medium", uncertainty: "medium" });
  });
  it("raises an answer the markers were two or more marks apart on to high", () => {
    expect(triage(["6-mark question"], [2, 4, 3])).toMatchObject({ severity: "high", uncertainty: "high", spread: 2 });
    expect(triage(["6-mark question"], [3, 4])).toMatchObject({ severity: "medium", uncertainty: "medium", spread: 1 });
    expect(triage(["6-mark question"], [4, 4])).toMatchObject({ severity: "low", spread: 0 });
  });
  it("counts a flag it does not know as a medium marking flag", () => {
    expect(triage(["something new"])).toMatchObject({ types: ["marking"], severity: "medium", uncertainty: "medium" });
  });
});

describe("groups, filters and sorting", () => {
  const routine = triage(["graph or diagram"]), missing = triage(["answer not found"]), unsure = triage(["AI unsure"]);
  it("makes a group as serious as its most serious answer", () => {
    expect(triageGroup([routine, missing])).toMatchObject({ types: ["reading", "routine"], severity: "high", uncertainty: "high" });
  });
  it("filters by type, severity and uncertainty", () => {
    expect(passes(routine, ALL_FILTER)).toBe(true);
    expect(passes(routine, { ...ALL_FILTER, types: ["reading", "marking"] })).toBe(false);
    expect(passes(unsure, { ...ALL_FILTER, severities: ["high"] })).toBe(false);
    expect(passes(missing, { ...ALL_FILTER, uncertainties: ["high"] })).toBe(true);
  });
  it("sorts most serious first, keeping paper order for ties", () => {
    const items = [{ t: routine, order: 0, size: 5 }, { t: unsure, order: 1, size: 1 }, { t: missing, order: 2, size: 2 }, { t: unsure, order: 3, size: 3 }];
    expect([...items].sort((a, b) => compareTriage("severity", a, b)).map((x) => x.order)).toEqual([2, 1, 3, 0]);
    expect([...items].sort((a, b) => compareTriage("students", a, b)).map((x) => x.order)).toEqual([0, 3, 2, 1]);
    expect([...items].sort((a, b) => compareTriage("paper", a, b)).map((x) => x.order)).toEqual([0, 1, 2, 3]);
  });
});
