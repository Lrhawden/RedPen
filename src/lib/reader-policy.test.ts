import { describe, expect, it } from "vitest";
import { needsSecondReader } from "./reader-policy";

const clear = { text: "Reflection", legibility: "clear" as const };
const sum = { ...clear, text: "3 / 4.5 = 0.67" };

describe("second-reader selection", () => {
  it("re-reads a calculation that contains a digit", () => expect(needsSecondReader({ type: "calculation" }, sum)).toBe(true));
  it("does not re-read a calculation left blank or not found", () => {
    expect(needsSecondReader({ type: "calculation" }, { ...clear, text: "" })).toBe(false);
    expect(needsSecondReader({ type: "calculation" }, undefined)).toBe(false);
  });
  it("reads prose once, digits or not", () => {
    expect(needsSecondReader({ type: "short" }, clear)).toBe(false);
    expect(needsSecondReader({ type: "short" }, { ...clear, text: "x has 3 dots and K has 2 dots" })).toBe(false);
    expect(needsSecondReader({ type: "multiple_choice" }, { ...clear, text: "[ticked box: C]" })).toBe(false);
  });
  it("does not re-read what is flagged for the teacher anyway: unsure readings, extended answers and diagrams", () => {
    expect(needsSecondReader({ type: "short" }, { ...clear, text: "[reflection/refraction]" })).toBe(false);
    expect(needsSecondReader({ type: "short" }, { ...clear, legibility: "some_uncertain" })).toBe(false);
    expect(needsSecondReader({ type: "extended" }, { ...clear, text: "A long answer with 2 stages." })).toBe(false);
    expect(needsSecondReader({ type: "graph_diagram" }, clear)).toBe(false);
  });
});
