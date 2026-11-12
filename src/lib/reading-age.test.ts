import { describe, expect, it } from "vitest";
import { effectiveReadingAge, formatReadingAge, parseReadingAge, readingAgeGuidance } from "./reading-age";

describe("reading ages as schools write them", () => {
  it("reads years and months in several forms", () => {
    expect(parseReadingAge("9")).toBe(9);
    expect(parseReadingAge("9.5")).toBe(9.5);
    expect(parseReadingAge("9y 6m")).toBe(9.5);
    expect(parseReadingAge("9 years 6 months")).toBe(9.5);
    expect(parseReadingAge("9:06")).toBe(9.5);
    expect(parseReadingAge("11-03")).toBe(11.25);
    expect(parseReadingAge("16+")).toBe(16);
  });
  it("refuses what is not a reading age", () => {
    expect(parseReadingAge("")).toBeNull();
    expect(parseReadingAge("1234")).toBeNull();
    expect(parseReadingAge("3")).toBeNull();
    expect(parseReadingAge("25")).toBeNull();
    expect(parseReadingAge("9:14")).toBeNull();
    expect(parseReadingAge("good")).toBeNull();
  });
  it("shows a stored value as years and months", () => {
    expect(formatReadingAge(9.5)).toBe("9y 6m");
    expect(formatReadingAge(12)).toBe("12y");
    expect(formatReadingAge(11.25)).toBe("11y 3m");
    expect(formatReadingAge(null)).toBe("");
  });
});

describe("which reading age feedback is written for", () => {
  it("prefers the student's own, then the class's", () => {
    expect(effectiveReadingAge(8.5, 12)).toBe(8.5);
    expect(effectiveReadingAge(null, "12.00")).toBe(12);
    expect(effectiveReadingAge(null, null)).toBeNull();
  });
  it("writes simpler for younger readers and says nothing without one", () => {
    expect(readingAgeGuidance(null)).toBe("");
    expect(readingAgeGuidance(7)).toContain("no more than 8 words");
    expect(readingAgeGuidance(9.5)).toContain("READING AGE OF 9y 6m");
    expect(readingAgeGuidance(15)).toContain("Exam-style wording");
  });
});
