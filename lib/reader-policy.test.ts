import { describe, expect, it } from "vitest";
import { needsSecondReader } from "./reader-policy";

const clear = { text: "Reflection", legibility: "clear" as const };

describe("Economy second-reader selection", () => {
  it("does not re-read clear prose without digits or uncertainty", () => expect(needsSecondReader({ type: "short" }, clear)).toBe(false));
  it("re-reads every answer containing a digit", () => expect(needsSecondReader({ type: "short" }, { ...clear, text: "Answer 2" })).toBe(true));
  it("re-reads explicit uncertainty markers", () => {
    expect(needsSecondReader({ type: "short" }, { ...clear, text: "[?]" })).toBe(true);
    expect(needsSecondReader({ type: "short" }, { ...clear, text: "[reflection/refraction]" })).toBe(true);
  });
  it("re-reads unclear and illegible answers", () => {
    expect(needsSecondReader({ type: "short" }, { ...clear, legibility: "some_uncertain" })).toBe(true);
    expect(needsSecondReader({ type: "short" }, { ...clear, legibility: "illegible" })).toBe(true);
    expect(needsSecondReader({ type: "short" }, undefined)).toBe(true);
  });
  it("always re-reads extended and graph/diagram answers", () => {
    expect(needsSecondReader({ type: "extended" }, clear)).toBe(true);
    expect(needsSecondReader({ type: "graph_diagram" }, clear)).toBe(true);
  });
});
