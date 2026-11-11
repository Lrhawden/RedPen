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
