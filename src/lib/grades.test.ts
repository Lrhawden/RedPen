import { describe, expect, it } from "vitest";
import { convertBasis, describeScale, gradeText, gradeCounts, gradeFor, GRADE_PRESETS, presetScale, readScale, scaleProblems, scaleWarnings, splitGrades, storedScale, type GradeScale } from "./grades";

const gcse: GradeScale = { basis: "percent", below: "U", grades: [
  { label: "4", min: 40 }, { label: "9", min: 80 }, { label: "5", min: 50 }, { label: "7", min: 68 }, { label: "6", min: 59 }, { label: "8", min: 74 },
  { label: "3", min: 30 }, { label: "2", min: 20 }, { label: "1", min: 10 },
] };

describe("gradeFor", () => {
  it("gives the highest boundary reached, a total on the boundary earning the grade", () => {
    expect(gradeFor(gcse, 24, 60)).toBe("4"); // exactly 40%
    expect(gradeFor(gcse, 23, 60)).toBe("3");
    expect(gradeFor(gcse, 60, 60)).toBe("9");
    expect(gradeFor(gcse, 48, 60)).toBe("9");
  });
  it("gives the grade below under the lowest boundary, or nothing when there is none", () => {
    expect(gradeFor(gcse, 5, 60)).toBe("U");
    expect(gradeFor({ ...gcse, below: "" }, 5, 60)).toBeNull();
  });
  it("works on raw marks", () => {
    const s: GradeScale = { basis: "marks", below: "", grades: [{ label: "Secure", min: 30 }, { label: "Developing", min: 15 }, { label: "Emerging", min: 0 }] };
    expect(gradeFor(s, 30, 50)).toBe("Secure");
    expect(gradeFor(s, 29.5, 50)).toBe("Developing");
    expect(gradeFor(s, 0, 50)).toBe("Emerging");
  });
  it("gives nothing without a scale", () => {
    expect(gradeFor(null, 10, 20)).toBeNull();
  });
});

describe("readScale", () => {
  it("reads the stored column and ignores rows it cannot use", () => {
    expect(readScale({ basis: "marks", below: " U ", grades: [{ label: " A ", min: "30" }, { label: "", min: 2 }, { label: "B", min: "x" }, { label: "C", min: 10 }] }))
      .toEqual({ basis: "marks", below: "U", grades: [{ label: "A", min: 30 }, { label: "C", min: 10 }] });
    expect(readScale(null)).toBeNull();
    expect(readScale({ grades: [] })).toBeNull();
    expect(readScale({ grades: [{ label: "A", min: 1 }] })?.basis).toBe("percent");
  });
});

describe("scaleProblems", () => {
  it("accepts a sound scale", () => expect(scaleProblems(gcse, 60)).toEqual([]));
  it("catches missing boundaries, repeats and boundaries out of range", () => {
    expect(scaleProblems(presetScale(GRADE_PRESETS[0]!, "percent"), 60)).toContain("Every grade needs the lowest score that earns it.");
    expect(scaleProblems({ basis: "percent", below: "", grades: [{ label: "A", min: 50 }, { label: "a", min: 40 }] }, 60)).toContain("Two grades have the same name.");
    expect(scaleProblems({ basis: "percent", below: "", grades: [{ label: "A", min: 50 }, { label: "B", min: 50 }] }, 60)).toContain("Two grades have the same boundary.");
    expect(scaleProblems({ basis: "percent", below: "", grades: [{ label: "A", min: 120 }] }, 60)).toContain("A percentage boundary cannot be above 100.");
    expect(scaleProblems({ basis: "marks", below: "", grades: [{ label: "A", min: 61 }] }, 60)[0]).toMatch(/above the paper's total of 60/);
  });
});

it("warns when a mark boundary is above a paper total that has since changed", () => {
  expect(scaleWarnings({ basis: "marks", below: "", grades: [{ label: "A", min: 55 }] }, 50)).toHaveLength(1);
  expect(scaleWarnings({ basis: "marks", below: "", grades: [{ label: "A", min: 45 }] }, 50)).toEqual([]);
  expect(scaleWarnings(gcse, 10)).toEqual([]);
});

it("converts between marks and percentages, rounding a mark boundary up so the percentage is still met", () => {
  const marks = convertBasis(gcse, "marks", 63);
  expect(marks.grades.find((g) => g.label === "4")!.min).toBe(26); // 40% of 63 is 25.2
  expect(gradeFor(marks, 26, 63)).toBe(gradeFor(gcse, 26, 63));
  expect(convertBasis({ basis: "percent", below: "", grades: [{ label: "A", min: 66.7 }] }, "marks", 60).grades[0]!.min).toBe(40); // two thirds, rounded
  expect(convertBasis({ basis: "marks", below: "", grades: [{ label: "A", min: 30 }] }, "percent", 60).grades[0]!.min).toBe(50);
});

describe("splitGrades", () => {
  it("splits each grade into three steps up to the next grade, the top one up to full marks", () => {
    const s = splitGrades({ basis: "percent", below: "U", grades: [{ label: "5", min: 50 }, { label: "4", min: 40 }] }, "plus_equal_minus", 60);
    expect(s.grades).toEqual([
      { label: "5+", min: 83.3 }, { label: "5=", min: 66.6 }, { label: "5-", min: 50 },
      { label: "4+", min: 46.6 }, { label: "4=", min: 43.3 }, { label: "4-", min: 40 },
    ]);
    expect(gradeFor(s, 27, 60)).toBe("4="); // 45%
    expect(gradeFor(s, 29, 60)).toBe("4+"); // 48.3%
    expect(gradeFor(s, 40, 60)).toBe("5="); // exactly two thirds of the way from 50% to 100%
    expect(s.below).toBe("U");
  });
  it("uses whole marks on a mark scale and leaves out steps too narrow to hold one", () => {
    const s = splitGrades({ basis: "marks", below: "", grades: [{ label: "B", min: 20 }, { label: "C", min: 19 }] }, "abc", 30);
    expect(s.grades.map((g) => `${g.label}:${g.min}`)).toEqual(["Ba:27", "Bb:24", "Bc:20", "Cc:19"]);
  });
  it("can leave the middle step plain", () => {
    expect(splitGrades({ basis: "percent", below: "", grades: [{ label: "7", min: 70 }] }, "plus_minus", 50).grades.map((g) => g.label)).toEqual(["7+", "7", "7-"]);
  });
});

it("prints letter and number grades as \"Grade …\" and word grades on their own", () => {
  expect(["9", "5+", "4-", "A*", "B", "4a", "10"].map(gradeText)).toEqual(["Grade 9", "Grade 5+", "Grade 4-", "Grade A*", "Grade B", "Grade 4a", "Grade 10"]);
  expect(["Merit", "Working towards", "Secure", "Pass"].map(gradeText)).toEqual(["Merit", "Working towards", "Secure", "Pass"]);
});

it("counts a class by grade, best first, keeping grades no one earned", () => {
  const scale: GradeScale = { basis: "marks", below: "U", grades: [{ label: "A", min: 8 }, { label: "B", min: 5 }] };
  expect(gradeCounts(scale, [{ name: "Ann", got: 9 }, { name: "Bo", got: 2 }, { name: "Cy", got: 8 }], 10)).toEqual([
    { label: "A", count: 2, names: ["Ann", "Cy"] }, { label: "B", count: 0, names: [] }, { label: "U", count: 1, names: ["Bo"] },
  ]);
});

it("stores boundaries best first with names trimmed, and describes them in a line", () => {
  expect(storedScale({ basis: "marks", below: " U", grades: [{ label: "B ", min: 5 }, { label: "A", min: 8 }] })).toEqual({ basis: "marks", below: "U", grades: [{ label: "A", min: 8 }, { label: "B", min: 5 }] });
  expect(describeScale({ basis: "percent", below: "U", grades: [{ label: "A", min: 70 }, { label: "B", min: 50 }] })).toBe("A from 70% · B from 50% · below that U");
});
