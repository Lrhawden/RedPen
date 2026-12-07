import { describe, expect, it } from "vitest";
import { SAMPLE_SIZE, sampledQuestion } from "./review-sample";

const students = Array.from({ length: 35 }, (_, i) => `student-${i}`);
const sixMarkers = ["q6", "q9"];

describe("the random check of 6-mark answers", () => {
  it("picks one 6-mark answer for each of five students in a class", () => {
    const picks = students.map((s) => sampledQuestion("test-1", s, students, sixMarkers)).filter(Boolean);
    expect(picks).toHaveLength(SAMPLE_SIZE);
    for (const q of picks) expect(sixMarkers).toContain(q);
  });
  it("picks the same answers every time it is asked", () => {
    const once = students.map((s) => sampledQuestion("test-1", s, students, sixMarkers));
    expect(students.map((s) => sampledQuestion("test-1", s, students, sixMarkers))).toEqual(once);
  });
  it("picks different students for a different test", () => {
    const a = students.filter((s) => sampledQuestion("test-1", s, students, sixMarkers));
    const b = students.filter((s) => sampledQuestion("test-2", s, students, sixMarkers));
    expect(a).not.toEqual(b);
  });
  it("picks nothing when the paper has no 6-mark question or the script has no student", () => {
    expect(sampledQuestion("test-1", students[0]!, students, [])).toBeNull();
    expect(sampledQuestion("test-1", null, students, sixMarkers)).toBeNull();
  });
  it("checks every student of a class of five or fewer", () => {
    const small = students.slice(0, 3);
    expect(small.every((s) => sampledQuestion("test-1", s, small, sixMarkers))).toBe(true);
  });
});
