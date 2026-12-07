import { describe, expect, it } from "vitest";
import { a4Height, isOldWordFile, isWordFile, pageCuts } from "./word-pages";

describe("cutting a Word document into pages", () => {
  it("does not cut a strip that fits on one page", () => {
    expect(pageCuts(1000, 1123, () => false)).toEqual([]);
    expect(pageCuts(1140, 1123, () => false)).toEqual([]);
  });
  it("cuts at full page height when there is no blank gap", () => {
    expect(pageCuts(3000, 1000, () => false)).toEqual([1000, 2000]);
  });
  it("moves each cut up to the lowest blank gap near the bottom of the page", () => {
    // Lines of text are 40 rows tall with 10 blank rows between them.
    const blank = (y: number) => y % 50 >= 40;
    const cuts = pageCuts(3000, 1000, blank);
    for (const c of cuts) expect(blank(c)).toBe(true);
    expect(cuts[0]).toBe(999);
    expect(cuts[1]).toBe(1999);
  });
  it("never moves a cut up by more than the search part of the page", () => {
    const cuts = pageCuts(2500, 1000, (y) => y === 500);
    expect(cuts[0]).toBe(1000);
  });
  it("knows A4 and Word files", () => {
    expect(a4Height(210)).toBe(297);
    expect(isWordFile({ name: "Mark Scheme.DOCX" })).toBe(true);
    expect(isWordFile({ name: "scheme.pdf" })).toBe(false);
    expect(isOldWordFile({ name: "old.doc" })).toBe(true);
  });
});
