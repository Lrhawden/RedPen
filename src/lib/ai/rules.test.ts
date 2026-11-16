import { describe, expect, it } from "vitest";
import { boardRulesText } from "./rules";

describe("marking rules", () => {
  it("tell every board's markers that a formula does not answer a word equation", () => {
    for (const board of ["AQA", "Edexcel", "OCR"]) {
      const text = boardRulesText(board);
      expect(text).toMatch(/word equation/);
      expect(text).toMatch(/formula or symbol .* does not score/);
      expect(text).toMatch(/H2O = H₂O/);
      expect(text).toMatch(/Fe3\+ = Fe³⁺/);
    }
  });
});

describe("class note", () => {
  it("tells markers when the class is below GCSE", async () => {
    const { classNote } = await import("./rules");
    expect(classNote("8")).toMatch(/Year 8 \(key stage 3\)/);
    expect(classNote("Year 7")).toMatch(/Year 7/);
    expect(classNote("8")).toMatch(/loosens formulae, symbols, equations, numbers or units/);
  });
  it("says nothing for GCSE classes or when the year is not known", async () => {
    const { classNote } = await import("./rules");
    for (const y of ["10", "11", "Year 12", "", null, undefined, "Set 3 of 20", "9X2"]) expect(classNote(y)).toBe("");
  });
});
