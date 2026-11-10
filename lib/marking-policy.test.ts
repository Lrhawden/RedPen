import { describe, expect, it } from "vitest";
import { standardNeedsSceptic } from "./marking-policy";
import type { Pass } from "./resolveMarks";

const p = (marks: number, exam_marks = marks, verdict: Pass["verdict"] = "partial"): Pass => ({ marks, exam_marks, verdict, reason: "reason" });

describe("Standard Sceptic escalation", () => {
  it("finalises exact, confident Strict and Meaning agreement", () => expect(standardNeedsSceptic([p(2), p(2)])).toBe(false));
  it("escalates different class marks", () => expect(standardNeedsSceptic([p(2), p(1)])).toBe(true));
  it("escalates different exam marks even when class marks match", () => expect(standardNeedsSceptic([p(2, 2), p(2, 1)])).toBe(true));
  it("escalates different verdicts and uncertainty", () => {
    expect(standardNeedsSceptic([p(2, 2, "correct"), p(2, 2, "partial")])).toBe(true);
    expect(standardNeedsSceptic([p(2), p(2, 2, "unsure")])).toBe(true);
  });
  it("escalates a missing marker pass", () => expect(standardNeedsSceptic([p(2)])).toBe(true));
});
