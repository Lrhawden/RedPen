import { describe, expect, it } from "vitest";
import { coverTakeaways, decisionText, MAX_TAKEAWAYS } from "./cover-sheet";
import type { Priority } from "./examiner-report";

const p = (title: string): Priority => ({ title, questions: ["1"], misconception: "They think X.", action: "Teach Y.", minutes: 10, check_question: "", check_answer: "", students: 5, marks_lost: 9 });

describe("the cover sheet's decisions", () => {
  it("puts a fixed choice in its own words and the teacher's own as typed", () => {
    expect(decisionText({ action: "reteach" })).toBe("Reteach it with a worked example");
    expect(decisionText({ action: "own", own: "  Model it under the visualiser.  " })).toBe("Model it under the visualiser.");
    expect(decisionText({ action: "own" })).toBe("");
    expect(decisionText(null)).toBe("");
  });
  it("prints the report's priorities in order, each with its decision, and no more than four", () => {
    const out = coverTakeaways([p("A"), p("B"), p("C"), p("D"), p("E")], [{ action: "practice" }, null]);
    expect(out).toHaveLength(MAX_TAKEAWAYS);
    expect(out[0]).toMatchObject({ title: "A", dontKnow: "They think X.", todo: "Teach Y.", students: 5, marksLost: 9, decision: "Set targeted practice questions on this gap" });
    expect(out[1]!.decision).toBe("");
  });
});
