import { describe, expect, it } from "vitest";
import { acceptPlan } from "./accept-flagged";

describe("accepting every flagged answer", () => {
  it("groups answers by the AI's mark, one update per mark", () => {
    const plan = acceptPlan([{ id: "a", marks: 2 }, { id: "b", marks: 0 }, { id: "c", marks: 2 }]);
    expect(plan.accepted).toBe(3);
    expect(plan.skipped).toEqual([]);
    expect([...plan.byMark.entries()].sort()).toEqual([[0, ["b"]], [2, ["a", "c"]]]);
  });
  it("leaves answers the AI gave no mark for the teacher, never scoring them 0", () => {
    const plan = acceptPlan([{ id: "a", marks: null }, { id: "b", marks: 1 }]);
    expect(plan.accepted).toBe(1);
    expect(plan.skipped).toEqual(["a"]);
    expect(plan.byMark.has(0)).toBe(false);
  });
  it("accepts nothing from an empty list", () => {
    expect(acceptPlan([])).toEqual({ byMark: new Map(), accepted: 0, skipped: [] });
  });
});
