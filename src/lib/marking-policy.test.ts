import { describe, expect, it } from "vitest";
import { needsSceptic } from "./marking-policy";
import type { Pass } from "./resolveMarks";

const p = (marks: number, exam_marks = marks, verdict: Pass["verdict"] = "partial"): Pass => ({ marks, exam_marks, verdict, reason: "reason" });

describe("Sceptic escalation", () => {
  it("finalises exact, confident Strict and Meaning agreement", () => expect(needsSceptic([p(2), p(2)])).toBe(false));
  it("escalates different class marks", () => expect(needsSceptic([p(2), p(1)])).toBe(true));
  it("escalates different exam marks even when class marks match", () => expect(needsSceptic([p(2, 2), p(2, 1)])).toBe(true));
  it("escalates different verdicts and uncertainty", () => {
    expect(needsSceptic([p(2, 2, "correct"), p(2, 2, "partial")])).toBe(true);
    expect(needsSceptic([p(2), p(2, 2, "unsure")])).toBe(true);
  });
  it("escalates a missing marker pass", () => expect(needsSceptic([p(2)])).toBe(true));
});
