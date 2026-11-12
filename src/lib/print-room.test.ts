import { describe, expect, it } from "vitest";
import { bookletSides, paddedPages, printInstructions, printRoomFileName, sheetsPerSet } from "./print-room";

const staple2 = { finish: "staple", doubleSided: true } as const;
const staple1 = { finish: "staple", doubleSided: false } as const;
const booklet = { finish: "booklet", doubleSided: true } as const;

describe("padding each student's set", () => {
  it("starts every set on a fresh sheet when double-sided", () => {
    expect(paddedPages(7, staple2)).toBe(8);
    expect(paddedPages(8, staple2)).toBe(8);
    expect(sheetsPerSet(7, staple2)).toBe(4);
  });
  it("adds nothing single-sided", () => {
    expect(paddedPages(7, staple1)).toBe(7);
    expect(sheetsPerSet(7, staple1)).toBe(7);
  });
  it("makes a booklet a multiple of four pages, four pages to a sheet", () => {
    expect(paddedPages(9, booklet)).toBe(12);
    expect(sheetsPerSet(9, booklet)).toBe(3);
    expect(paddedPages(8, { finish: "booklet", doubleSided: false })).toBe(8);
  });
});

describe("booklet page order", () => {
  it("lays out an 8-page booklet so it reads in order once folded", () => {
    expect(bookletSides(8)).toEqual([[8, 1], [2, 7], [6, 3], [4, 5]]);
  });
  it("uses every page exactly once", () => {
    const pages = bookletSides(16).flat().sort((a, b) => a - b);
    expect(pages).toEqual(Array.from({ length: 16 }, (_, i) => i + 1));
  });
  it("refuses a page count that cannot fold", () => {
    expect(() => bookletSides(6)).toThrow();
  });
});

describe("instructions for the print room", () => {
  it("says how often to staple", () => {
    expect(printInstructions(30, 7, staple2)).toBe("30 students x 8 pages - A4 double-sided - staple top left every 4 sheets");
    expect(printInstructions(30, 9, booklet)).toBe("30 students x 12 pages - A3 double-sided flip on short edge - fold and staple every 3 sheets");
  });
  it("does not ask to staple a single sheet", () => {
    expect(printInstructions(1, 2, staple2)).toBe("1 student x 2 pages - A4 double-sided - no staples");
  });
  it("puts them in a file name with no awkward characters", () => {
    expect(printRoomFileName("10X: Rates/Reaction", 30, 7, staple2)).toBe("10X RatesReaction - 30 students x 8 pages - A4 double-sided - staple top left every 4 sheets.pdf");
  });
});
